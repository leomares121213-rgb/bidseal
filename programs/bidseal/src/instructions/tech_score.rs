//! Two-envelope blind technical scoring (0..=100):
//! - Allowed only BEFORE `reveal_start`, while every price is still sealed.
//! - A score counts only when BOTH the issuer (`propose_technical_score`) and the auditor
//!   (`confirm_technical_score`) sign the exact same `(score, evidence_hash)`.
//! - A co-signed score is final: the issuer cannot re-propose it, so neither official can
//!   cancel the other's signature (fix S1). Before confirmation the issuer may revise freely.
//! - With a minimum score, only a co-signed score below the floor excludes a bid; an unscored
//!   or one-signature bid stays eligible (enforced in `reveal_bid`).
//! - Permanently locked once `now >= reveal_start`.

use anchor_lang::prelude::*;

use crate::{
    constants::{BID_SEED, MAX_TECHNICAL_SCORE, TENDER_SEED},
    error::BidSealError,
    events::{TechnicalScoreConfirmed, TechnicalScoreProposed},
    state::{Bid, BidStatus, Tender, TenderStatus},
};

#[derive(Accounts)]
pub struct ProposeTechnicalScore<'info> {
    pub issuer: Signer<'info>,

    #[account(
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
        has_one = issuer @ BidSealError::UnauthorizedIssuer,
    )]
    pub tender: Box<Account<'info, Tender>>,

    #[account(
        mut,
        seeds = [BID_SEED, tender.key().as_ref(), bid.bidder.as_ref()],
        bump = bid.bump,
        has_one = tender,
    )]
    pub bid: Box<Account<'info, Bid>>,
}

#[derive(Accounts)]
pub struct ConfirmTechnicalScore<'info> {
    pub auditor: Signer<'info>,

    #[account(
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
        has_one = auditor @ BidSealError::UnauthorizedAuditor,
    )]
    pub tender: Box<Account<'info, Tender>>,

    #[account(
        mut,
        seeds = [BID_SEED, tender.key().as_ref(), bid.bidder.as_ref()],
        bump = bid.bump,
        has_one = tender,
    )]
    pub bid: Box<Account<'info, Bid>>,
}

pub fn handle_propose_technical_score(
    ctx: Context<ProposeTechnicalScore>,
    score: u8,
    evidence_hash: [u8; 32],
) -> Result<()> {
    let tender = &ctx.accounts.tender;
    let bid = &mut ctx.accounts.bid;
    let now = Clock::get()?.unix_timestamp;

    require!(tender.status == TenderStatus::Active, BidSealError::TenderNotActive);
    require!(now < tender.reveal_start, BidSealError::CannotScoreAfterRevealStart);
    require!(bid.status == BidStatus::Committed, BidSealError::BidNotCommitted);
    // S1: once the auditor has co-signed, the score is final. Re-proposing used to reset
    // `tech_scored`, letting the issuer alone void the auditor's confirmation.
    require!(!bid.tech_scored, BidSealError::TechnicalScoreAlreadyConfirmed);
    require!(score <= MAX_TECHNICAL_SCORE, BidSealError::InvalidTechnicalScore);
    require!(evidence_hash != [0u8; 32], BidSealError::EmptyEvidenceHash);

    bid.proposed_tech_score = score;
    bid.tech_score_proposed = true;
    bid.tech_score_evidence_hash = evidence_hash;

    emit!(TechnicalScoreProposed {
        tender: tender.key(),
        bidder: bid.bidder,
        issuer: ctx.accounts.issuer.key(),
        score,
        evidence_hash,
    });

    Ok(())
}

pub fn handle_confirm_technical_score(
    ctx: Context<ConfirmTechnicalScore>,
    score: u8,
    evidence_hash: [u8; 32],
) -> Result<()> {
    let tender = &ctx.accounts.tender;
    let bid = &mut ctx.accounts.bid;
    let now = Clock::get()?.unix_timestamp;

    require!(tender.status == TenderStatus::Active, BidSealError::TenderNotActive);
    require!(now < tender.reveal_start, BidSealError::CannotScoreAfterRevealStart);
    require!(bid.status == BidStatus::Committed, BidSealError::BidNotCommitted);
    require!(bid.tech_score_proposed, BidSealError::TechnicalScoreNotProposed);
    require!(
        bid.proposed_tech_score == score && bid.tech_score_evidence_hash == evidence_hash,
        BidSealError::TechnicalScoreMismatch
    );

    bid.tech_score = score;
    bid.tech_scored = true;

    emit!(TechnicalScoreConfirmed {
        tender: tender.key(),
        bidder: bid.bidder,
        auditor: ctx.accounts.auditor.key(),
        score,
        evidence_hash,
    });

    Ok(())
}
