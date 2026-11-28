//! On-chain account state for BidSeal tenders and sealed bids.

use anchor_lang::prelude::*;

use crate::constants::{MAX_CURRENCY_LEN, MAX_TITLE_LEN};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum BidMode {
    /// Reverse procurement / RFP: lowest compliant bid wins and clears at own bid.
    LowestBidWins,
    /// Forward first-price sealed auction: highest compliant bid wins and pays own bid.
    HighestBidWins,
    /// Vickrey (second-price) sealed auction: highest compliant bid wins,
    /// clearing price equals the second-highest compliant bid (or reserve `min_amount`
    /// if only 1 eligible bidder exists).
    VickreySecondPrice,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum TenderStatus {
    Active,
    Finalized,
    Cancelled,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum BidStatus {
    /// Sealed commitment submitted on-chain; financial amount still hidden.
    Committed,
    /// Technically disqualified by BOTH issuer + auditor BEFORE reveal opened.
    Disqualified,
    /// Successfully unsealed and verified against commitment hash.
    Revealed,
    /// Failed to reveal before reveal_deadline (forfeited / bond slashed).
    Forfeited,
}

/// A single sealed-bid tender or auction.
/// PDA seeds: `["tender", issuer, tender_id.to_le_bytes()]`
#[account]
#[derive(InitSpace)]
pub struct Tender {
    pub tender_id: u64,
    pub issuer: Pubkey,
    pub auditor: Pubkey,
    /// Optional relayer authorized to submit gasless commitments/sweeps for Pollar Google-login vendors
    /// (`Pubkey::default()` disables relayer submissions).
    pub relayer: Pubkey,
    pub mode: BidMode,
    pub requirements_hash: [u8; 32],
    /// Minimum acceptable bid / Vickrey reserve price (0 = no lower bound).
    pub min_amount: u64,
    /// Maximum acceptable bid / budget ceiling (0 = no upper bound).
    pub max_amount: u64,
    /// Mandatory minimum Envelope-1 blind technical score (0 = disabled, 1..=100 = required floor).
    pub min_technical_score: u8,
    /// SPL token mint for bid bonds; `Pubkey::default()` for records-only tenders.
    pub bond_mint: Pubkey,
    /// Required refundable bond per bidder; 0 = records-only mode (no crypto transfers).
    pub bond_amount: u64,
    pub commit_deadline: i64,
    /// Start of Envelope 2 reveal. Any gap between `commit_deadline` and `reveal_start`
    /// is the blind Envelope 1 technical evaluation & scoring window.
    pub reveal_start: i64,
    pub reveal_deadline: i64,
    pub status: TenderStatus,
    pub commit_count: u32,
    pub disqualified_count: u32,
    pub revealed_count: u32,
    /// Count of revealed bids satisfying BOTH price bounds AND `min_technical_score`.
    pub eligible_revealed_count: u32,
    pub has_winner: bool,
    pub winner: Pubkey,
    pub winning_amount: u64,
    pub winning_slot: u64,
    pub winning_proposal_hash: [u8; 32],
    pub has_runner_up: bool,
    /// Second-best eligible revealed bid (tracks #1 vs #2 spread & Vickrey clearing price).
    pub runner_up_amount: u64,
    /// Deterministic settlement price: `winning_amount` for First-Price/Reverse,
    /// `runner_up_amount` (or reserve `min_amount`) for `VickreySecondPrice`.
    pub clearing_amount: u64,
    pub bump: u8,
    #[max_len(MAX_TITLE_LEN)]
    pub title: String,
    #[max_len(MAX_CURRENCY_LEN)]
    pub currency: String,
}

/// A single bidder's sealed commitment, blind technical score, and reveal state.
/// PDA seeds: `["bid", tender, bidder]`
#[account]
#[derive(InitSpace)]
pub struct Bid {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    /// True if created via Pollar Google sign-in relayer/deposit-box; false for self-custody wallets (Phantom).
    pub managed: bool,
    /// Envelope 2: SHA-256("BIDSEAL_BID_V1" || tender || bidder || amount_le || proposal_hash || salt)
    pub commitment: [u8; 32],
    /// Envelope 1: SHA-256 of public/technical eligibility dossier submitted at commit time.
    pub technical_hash: [u8; 32],
    pub committed_at: i64,
    pub committed_slot: u64,
    pub status: BidStatus,
    pub disqualification_proposed: bool,
    pub disqualification_reason_hash: [u8; 32],
    /// Blind Envelope-1 technical score proposed by issuer (0..=100).
    pub proposed_tech_score: u8,
    pub tech_score_proposed: bool,
    /// SHA-256 hash of the technical evaluation rubric backing the blind score.
    pub tech_score_evidence_hash: [u8; 32],
    /// Final dual-signed blind technical score confirmed by auditor before `reveal_start`.
    pub tech_score: u8,
    pub tech_scored: bool,
    pub revealed_amount: u64,
    pub revealed_proposal_hash: [u8; 32],
    pub revealed_at: i64,
    /// True if the revealed amount satisfied `[min_amount, max_amount]` bounds.
    pub meets_bounds: bool,
    /// False only if `min_technical_score > 0` AND a co-signed `tech_score < min_technical_score`
    /// (unscored or one-signature bids stay eligible: exclusion needs both officials).
    pub meets_tech_score: bool,
    pub bond_locked: u64,
    pub bond_settled: bool,
    pub bump: u8,
}
