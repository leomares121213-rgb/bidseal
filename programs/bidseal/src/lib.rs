//! BidSeal: sealed-bid (two-envelope) procurement and auctions on Solana.
//!
//! - Requirements hash, minimum technical score and schedule are fixed when the tender is created.
//! - Bidders publish only a 150-byte SHA-256 commitment of their price; the price stays hidden
//!   until it is revealed (as with any hash commitment, a weak salt or a leaked receipt breaks this).
//! - Before any price opens, a technical score or a disqualification counts only when BOTH the
//!   issuer and the auditor sign it; a co-signed score is final.
//! - Reveals are permissionless and checked against the commitment; the winner and the
//!   (Vickrey) clearing price do not depend on reveal order.
//! - Records-only tenders move no tokens. Bonded tenders escrow a USDC bond per bidder:
//!   refunded to revealers and disqualified bidders, burned for bids that never open.
//! - Optional relayer for Google (Pollar) accounts. The relayer is trusted to record the
//!   commitment the bidder's browser computed; see `docs/SPEC.md`, "Security model and limits".

pub mod constants;
pub mod crypto;
pub mod error;
pub mod events;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use crypto::*;
pub use events::*;
pub use instructions::*;
pub use state::*;

declare_id!("756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb");

#[program]
pub mod bidseal {
    use super::*;

    /// Creates a records-only sealed tender (`bond_amount = 0`, zero SPL token transfers).
    /// Each phase (commit, blind review, reveal) must last 60 s to 30 days.
    pub fn create_tender(ctx: Context<CreateTender>, args: CreateTenderArgs) -> Result<()> {
        instructions::create_tender::handle_create_tender(ctx, args)
    }

    /// Creates a bonded sealed tender (`bond_amount > 0`) with a PDA-owned vault in `BOND_MINT`
    /// (devnet USDC). The vault is the canonical ATA and may already exist.
    pub fn create_bonded_tender(
        ctx: Context<CreateBondedTender>,
        args: CreateTenderArgs,
        bond_amount: u64,
    ) -> Result<()> {
        instructions::create_tender::handle_create_bonded_tender(ctx, args, bond_amount)
    }

    /// Self-custody wallet submits a blinded financial commitment + technical proposal hash (records-only).
    /// Replaces a relayer-created bid for the same key before the commit deadline; a second
    /// self-signed commit fails with `BidAlreadyCommitted`.
    pub fn commit_bid(
        ctx: Context<CommitBid>,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
    ) -> Result<()> {
        instructions::commit_bid::handle_commit_bid(ctx, commitment, technical_hash)
    }

    /// Self-custody wallet submits a blinded commitment + locks the refundable SPL bid bond in escrow.
    /// Replacing a relayer-created bid keeps the bond already swept for this key (no second bond).
    pub fn commit_bonded_bid(
        ctx: Context<CommitBondedBid>,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
    ) -> Result<()> {
        instructions::commit_bid::handle_commit_bonded_bid(ctx, commitment, technical_hash)
    }

    /// Pollar Google-account vendor gasless records-only commitment (relayer pays rent; price stays client-sealed).
    pub fn commit_managed_bid(
        ctx: Context<CommitManagedBid>,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
    ) -> Result<()> {
        instructions::managed_pollar::handle_commit_managed_bid(ctx, commitment, technical_hash)
    }

    /// Pollar Google-account vendor bonded commitment: sweeps USDC sent via Pollar `sendPayment()`
    /// from the bidder's personal `["bond_box", tender, bidder]` PDA into the tender vault.
    /// Limits: the relayer chooses the recorded commitment, and an unswept box has no exit yet.
    pub fn sweep_bonded_bid(
        ctx: Context<SweepBondedBid>,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
    ) -> Result<()> {
        instructions::managed_pollar::handle_sweep_bonded_bid(ctx, commitment, technical_hash)
    }

    /// Issuer proposes a blind Envelope-1 technical score (0..=100) BEFORE `reveal_start`.
    /// Rejected with `TechnicalScoreAlreadyConfirmed` once the auditor has co-signed.
    pub fn propose_technical_score(
        ctx: Context<ProposeTechnicalScore>,
        score: u8,
        evidence_hash: [u8; 32],
    ) -> Result<()> {
        instructions::tech_score::handle_propose_technical_score(ctx, score, evidence_hash)
    }

    /// Independent auditor co-signs the exact blind technical score & evidence hash BEFORE `reveal_start`.
    pub fn confirm_technical_score(
        ctx: Context<ConfirmTechnicalScore>,
        score: u8,
        evidence_hash: [u8; 32],
    ) -> Result<()> {
        instructions::tech_score::handle_confirm_technical_score(ctx, score, evidence_hash)
    }

    /// Issuer proposes technical disqualification BEFORE `reveal_start` (while prices are sealed).
    pub fn propose_disqualification(
        ctx: Context<ProposeDisqualification>,
        reason_hash: [u8; 32],
    ) -> Result<()> {
        instructions::disqualify::handle_propose_disqualification(ctx, reason_hash)
    }

    /// Independent auditor co-signs the exact disqualification `reason_hash` BEFORE `reveal_start`.
    pub fn confirm_disqualification(
        ctx: Context<ConfirmDisqualification>,
        reason_hash: [u8; 32],
    ) -> Result<()> {
        instructions::disqualify::handle_confirm_disqualification(ctx, reason_hash)
    }

    /// Unseals a financial bid during `[reveal_start, reveal_deadline)`. Permissionless: anyone
    /// holding the bidder's (amount, proposal_hash, salt) can submit it; the commitment binds the bidder.
    pub fn reveal_bid(
        ctx: Context<RevealBid>,
        amount: u64,
        proposal_hash: [u8; 32],
        salt: [u8; 32],
    ) -> Result<()> {
        instructions::reveal_bid::handle_reveal_bid(ctx, amount, proposal_hash, salt)
    }

    /// Permissionless finalization once `reveal_deadline` passes; locks the deterministic winner & clearing price.
    pub fn finalize_tender(ctx: Context<FinalizeTender>) -> Result<()> {
        instructions::finalize::handle_finalize_tender(ctx)
    }

    /// Permissionless refund strictly to `ATA(bidder, bond_mint)` for honest revealers or pre-reveal disqualified bidders.
    pub fn claim_bond(ctx: Context<ClaimBond>) -> Result<()> {
        instructions::bonds::handle_claim_bond(ctx)
    }

    /// Permissionless marking of unrevealed ghost bidders in records-only tenders.
    pub fn mark_unrevealed(ctx: Context<MarkUnrevealed>) -> Result<()> {
        instructions::bonds::handle_mark_unrevealed(ctx)
    }

    /// Permissionless slashing of unrevealed bids' SPL bonds after finalization. The bond is
    /// burned from the vault; it is never paid to the issuer or anyone else.
    pub fn slash_unrevealed_bond(ctx: Context<SlashUnrevealedBond>) -> Result<()> {
        instructions::bonds::handle_slash_unrevealed_bond(ctx)
    }

    /// Issuer-only cancellation, strictly rejected once any sealed bid has been submitted.
    pub fn cancel_tender(ctx: Context<CancelTender>) -> Result<()> {
        instructions::cancel::handle_cancel_tender(ctx)
    }
}
