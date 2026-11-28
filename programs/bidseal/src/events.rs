//! On-chain audit events emitted by BidSeal instructions.

use anchor_lang::prelude::*;

use crate::state::BidMode;

#[event]
pub struct TenderCreated {
    pub tender: Pubkey,
    pub issuer: Pubkey,
    pub auditor: Pubkey,
    pub relayer: Pubkey,
    pub tender_id: u64,
    pub mode: BidMode,
    pub requirements_hash: [u8; 32],
    pub min_technical_score: u8,
    pub bond_amount: u64,
    pub commit_deadline: i64,
    pub reveal_start: i64,
    pub reveal_deadline: i64,
}

#[event]
pub struct BidCommitted {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    pub managed: bool,
    pub commitment: [u8; 32],
    pub technical_hash: [u8; 32],
    pub committed_slot: u64,
    pub bond_locked: u64,
}

#[event]
pub struct TechnicalScoreProposed {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    pub issuer: Pubkey,
    pub score: u8,
    pub evidence_hash: [u8; 32],
}

#[event]
pub struct TechnicalScoreConfirmed {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    pub auditor: Pubkey,
    pub score: u8,
    pub evidence_hash: [u8; 32],
}

#[event]
pub struct DisqualificationProposed {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    pub issuer: Pubkey,
    pub reason_hash: [u8; 32],
}

#[event]
pub struct BidderDisqualified {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    pub auditor: Pubkey,
    pub reason_hash: [u8; 32],
}

#[event]
pub struct BidRevealed {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    pub amount: u64,
    pub proposal_hash: [u8; 32],
    pub meets_bounds: bool,
    pub meets_tech_score: bool,
    pub is_current_leader: bool,
    pub clearing_amount: u64,
}

#[event]
pub struct TenderFinalized {
    pub tender: Pubkey,
    pub finalized_by: Pubkey,
    pub has_winner: bool,
    pub winner: Pubkey,
    pub winning_amount: u64,
    pub runner_up_amount: u64,
    pub clearing_amount: u64,
    pub eligible_revealed_count: u32,
    pub revealed_count: u32,
    pub commit_count: u32,
}

#[event]
pub struct BondClaimed {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    pub amount: u64,
}

#[event]
pub struct UnrevealedForfeited {
    pub tender: Pubkey,
    pub bidder: Pubkey,
    pub slashed_amount: u64,
}

#[event]
pub struct TenderCancelled {
    pub tender: Pubkey,
    pub issuer: Pubkey,
}
