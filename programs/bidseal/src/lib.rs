//! BidSeal: Cryptographically Sealed Two-Envelope Procurement & Vickrey Auction Protocol on Solana.
//!
//! Zero-leak two-envelope sealed tenders & auctions:
//! - Public immutable requirements & minimum technical floor frozen on-chain before any bid
//! - Client-side 150-byte SHA-256 commitments (nobody can peek or bribe to see prices)
//! - Native Pollar Google Sign-In onboarding (`commit_managed_bid` + trustless `sweep_bonded_bid` deposit boxes)
//! - Blind pre-reveal Envelope-1 technical scoring (0..=100) & disqualification requiring BOTH issuer + independent auditor
//! - Mandatory verifiable reveal, order-invariant Vickrey second-price clearing & deterministic tie-breaking
//! - Dual mode: zero-crypto Records-Only tenders OR refundable SPL Bid Bond escrow with ghost-bidder slashing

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
    pub fn create_tender(ctx: Context<CreateTender>, args: CreateTenderArgs) -> Result<()> {
        instructions::create_tender::handle_create_tender(ctx, args)
    }

    /// Creates a bonded sealed tender (`bond_amount > 0`) with a PDA-owned SPL bond vault.
    pub fn create_bonded_tender(
        ctx: Context<CreateBondedTender>,
        args: CreateTenderArgs,
        bond_amount: u64,
    ) -> Result<()> {
        instructions::create_tender::handle_create_bonded_tender(ctx, args, bond_amount)
    }

    /// Self-custody wallet submits a blinded financial commitment + technical proposal hash (records-only).
    pub fn commit_bid(
        ctx: Context<CommitBid>,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
    ) -> Result<()> {
        instructions::commit_bid::handle_commit_bid(ctx, commitment, technical_hash)
    }

    /// Self-custody wallet submits a blinded commitment + locks the refundable SPL bid bond in escrow.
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
    pub fn sweep_bonded_bid(
        ctx: Context<SweepBondedBid>,
        commitment: [u8; 32],
        technical_hash: [u8; 32],
    ) -> Result<()> {
        instructions::managed_pollar::handle_sweep_bonded_bid(ctx, commitment, technical_hash)
    }

    /// Issuer proposes a blind Envelope-1 technical score (0..=100) BEFORE `reveal_start`.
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

    /// Unseals a financial bid during `[reveal_start, reveal_deadline)` (by bidder, or relayer for `managed` Pollar accounts).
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

    /// Permissionless slashing of unrevealed ghost bidders' SPL bonds after finalization.
    pub fn slash_unrevealed_bond(ctx: Context<SlashUnrevealedBond>) -> Result<()> {
        instructions::bonds::handle_slash_unrevealed_bond(ctx)
    }

    /// Issuer-only cancellation, strictly rejected once any sealed bid has been submitted.
    pub fn cancel_tender(ctx: Context<CancelTender>) -> Result<()> {
        instructions::cancel::handle_cancel_tender(ctx)
    }
}
