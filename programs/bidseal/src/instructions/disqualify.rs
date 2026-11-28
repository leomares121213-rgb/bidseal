//! Two-Envelope blind disqualification:
//! - Only allowed BEFORE `reveal_start` (while every financial bid is still sealed!).
//! - Requires BOTH the issuer (proposes `reason_hash`) AND the independent auditor
//!   (confirms the exact same `reason_hash`).

use anchor_lang::prelude::*;

use crate::{
    constants::{BID_SEED, TENDER_SEED},
    error::BidSealError,
    events::{BidderDisqualified, DisqualificationProposed},
    state::{Bid, BidStatus, Tender, TenderStatus},
};

#[derive(Accounts)]
pub struct ProposeDisqualification<'info> {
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
pub struct ConfirmDisqualification<'info> {
    pub auditor: Signer<'info>,

    #[account(
        mut,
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

pub fn handle_propose_disqualification(
    ctx: Context<ProposeDisqualification>,
    reason_hash: [u8; 32],
) -> Result<()> {
    let tender = &ctx.accounts.tender;
    let bid = &mut ctx.accounts.bid;
    let now = Clock::get()?.unix_timestamp;

    require!(tender.status == TenderStatus::Active, BidSealError::TenderNotActive);
    require!(now < tender.reveal_start, BidSealError::CannotDisqualifyAfterRevealStart);
    require!(bid.status == BidStatus::Committed, BidSealError::BidNotCommitted);
    require!(reason_hash != [0u8; 32], BidSealError::EmptyReasonHash);

    bid.disqualification_proposed = true;
    bid.disqualification_reason_hash = reason_hash;

    emit!(DisqualificationProposed {
        tender: tender.key(),
        bidder: bid.bidder,
        issuer: ctx.accounts.issuer.key(),
        reason_hash,
    });

    Ok(())
}

pub fn handle_confirm_disqualification(
    ctx: Context<ConfirmDisqualification>,
    reason_hash: [u8; 32],
) -> Result<()> {
    let tender = &mut ctx.accounts.tender;
    let bid = &mut ctx.accounts.bid;
    let now = Clock::get()?.unix_timestamp;

    require!(tender.status == TenderStatus::Active, BidSealError::TenderNotActive);
    require!(now < tender.reveal_start, BidSealError::CannotDisqualifyAfterRevealStart);
    require!(bid.status == BidStatus::Committed, BidSealError::BidNotCommitted);
    require!(bid.disqualification_proposed, BidSealError::DisqualificationNotProposed);
    require!(
        bid.disqualification_reason_hash == reason_hash,
        BidSealError::ReasonHashMismatch
    );

    bid.status = BidStatus::Disqualified;
    tender.disqualified_count = tender
        .disqualified_count
        .checked_add(1)
        .ok_or(BidSealError::MathOverflow)?;

    emit!(BidderDisqualified {
        tender: tender.key(),
        bidder: bid.bidder,
        auditor: ctx.accounts.auditor.key(),
        reason_hash,
    });

    Ok(())
}
