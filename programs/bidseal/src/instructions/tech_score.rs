//! Two-Envelope blind technical scoring (0..=100, World Bank / Bonfire QCBS standard):
//! - Strictly allowed ONLY BEFORE `reveal_start` (while every financial bid is still sealed!).
//! - Requires BOTH the issuer (`propose_technical_score`) AND the independent auditor
//!   (`confirm_technical_score`) agreeing on the exact `(score, evidence_hash)` tuple.
//! - Permanently locked once `now >= reveal_start`, eliminating post-reveal score manipulation.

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
    require!(score <= MAX_TECHNICAL_SCORE, BidSealError::InvalidTechnicalScore);
    require!(evidence_hash != [0u8; 32], BidSealError::EmptyEvidenceHash);

    bid.proposed_tech_score = score;
    bid.tech_score_proposed = true;
    bid.tech_score_evidence_hash = evidence_hash;
    // Any revised proposal requires fresh auditor co-signature before reveal_start.
    bid.tech_scored = false;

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
