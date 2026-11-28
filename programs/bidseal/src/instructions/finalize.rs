//! Permissionless finalization once the reveal deadline passes.

use anchor_lang::prelude::*;

use crate::{
    constants::TENDER_SEED,
    error::BidSealError,
    events::TenderFinalized,
    state::{Tender, TenderStatus},
};

#[derive(Accounts)]
pub struct FinalizeTender<'info> {
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
    )]
    pub tender: Box<Account<'info, Tender>>,
}

pub fn handle_finalize_tender(ctx: Context<FinalizeTender>) -> Result<()> {
    let tender = &mut ctx.accounts.tender;
    let now = Clock::get()?.unix_timestamp;

    require!(tender.status == TenderStatus::Active, BidSealError::TenderNotActive);
    require!(now >= tender.reveal_deadline, BidSealError::RevealStillOpen);

    tender.status = TenderStatus::Finalized;

    emit!(TenderFinalized {
        tender: tender.key(),
        finalized_by: ctx.accounts.caller.key(),
        has_winner: tender.has_winner,
        winner: tender.winner,
        winning_amount: tender.winning_amount,
        runner_up_amount: tender.runner_up_amount,
        clearing_amount: tender.clearing_amount,
        eligible_revealed_count: tender.eligible_revealed_count,
        revealed_count: tender.revealed_count,
        commit_count: tender.commit_count,
    });

    Ok(())
}
