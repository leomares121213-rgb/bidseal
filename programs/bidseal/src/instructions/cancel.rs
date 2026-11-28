//! Issuer-only cancellation, strictly blocked once ANY sealed bid has been submitted.

use anchor_lang::prelude::*;

use crate::{
    constants::TENDER_SEED,
    error::BidSealError,
    events::TenderCancelled,
    state::{Tender, TenderStatus},
};

#[derive(Accounts)]
pub struct CancelTender<'info> {
    pub issuer: Signer<'info>,

    #[account(
        mut,
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
        has_one = issuer @ BidSealError::UnauthorizedIssuer,
    )]
    pub tender: Box<Account<'info, Tender>>,
}

pub fn handle_cancel_tender(ctx: Context<CancelTender>) -> Result<()> {
    let tender = &mut ctx.accounts.tender;

    require!(tender.status == TenderStatus::Active, BidSealError::TenderNotActive);
    require!(tender.commit_count == 0, BidSealError::CannotCancelWithBids);

    tender.status = TenderStatus::Cancelled;

    emit!(TenderCancelled {
        tender: tender.key(),
        issuer: ctx.accounts.issuer.key(),
    });

    Ok(())
}
