//! Bond refunds (honest revealers + pre-reveal disqualified bidders) and
//! ghost-bidder forfeiture / slashing after finalization.

use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Mint, Token, TokenAccount, TransferChecked},
};

use crate::{
    constants::{BID_SEED, TENDER_SEED},
    error::BidSealError,
    events::{BondClaimed, UnrevealedForfeited},
    state::{Bid, BidStatus, Tender, TenderStatus},
};

#[derive(Accounts)]
pub struct ClaimBond<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    /// CHECK: Verified via `bid.bidder` (`has_one = bidder`); funds can ONLY go to `ATA(bidder, bond_mint)`.
    pub bidder: UncheckedAccount<'info>,

    #[account(
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
        has_one = bond_mint,
    )]
    pub tender: Box<Account<'info, Tender>>,

    #[account(
        mut,
        seeds = [BID_SEED, tender.key().as_ref(), bidder.key().as_ref()],
        bump = bid.bump,
        has_one = tender,
        has_one = bidder,
    )]
    pub bid: Box<Account<'info, Bid>>,

    pub bond_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = tender,
        associated_token::token_program = token_program,
    )]
    pub vault: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = bond_mint,
        associated_token::authority = bidder,
        associated_token::token_program = token_program,
    )]
    pub bidder_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct MarkUnrevealed<'info> {
    pub caller: Signer<'info>,

    #[account(
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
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
pub struct SlashUnrevealedBond<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    /// CHECK: Verified via `tender.issuer` (`has_one = issuer`); slashed bonds go only to `ATA(issuer, bond_mint)`.
    pub issuer: UncheckedAccount<'info>,

    #[account(
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
        has_one = issuer,
        has_one = bond_mint,
    )]
    pub tender: Box<Account<'info, Tender>>,

    #[account(
        mut,
        seeds = [BID_SEED, tender.key().as_ref(), bid.bidder.as_ref()],
        bump = bid.bump,
        has_one = tender,
    )]
    pub bid: Box<Account<'info, Bid>>,

    pub bond_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = tender,
        associated_token::token_program = token_program,
    )]
    pub vault: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = payer,
        associated_token::mint = bond_mint,
        associated_token::authority = issuer,
        associated_token::token_program = token_program,
    )]
    pub issuer_token_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handle_claim_bond(ctx: Context<ClaimBond>) -> Result<()> {
    let tender = &ctx.accounts.tender;
    let bid = &mut ctx.accounts.bid;

    require!(tender.bond_amount > 0, BidSealError::NotBondedTender);
    require!(bid.bond_locked > 0 && !bid.bond_settled, BidSealError::BondAlreadySettled);

    let eligible = bid.status == BidStatus::Disqualified
        || (tender.status == TenderStatus::Finalized && bid.status == BidStatus::Revealed);
    require!(eligible, BidSealError::BondNotClaimable);

    let amount = bid.bond_locked;
    bid.bond_settled = true;

    let tender_id_bytes = tender.tender_id.to_le_bytes();
    let bump = [tender.bump];
    let signer_seeds: &[&[&[u8]]] = &[&[
        TENDER_SEED,
        tender.issuer.as_ref(),
        &tender_id_bytes,
        &bump,
    ]];

    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault.to_account_info(),
                mint: ctx.accounts.bond_mint.to_account_info(),
                to: ctx.accounts.bidder_token_account.to_account_info(),
                authority: ctx.accounts.tender.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
        ctx.accounts.bond_mint.decimals,
    )?;

    emit!(BondClaimed {
        tender: tender.key(),
        bidder: bid.bidder,
        amount,
    });

    Ok(())
}

pub fn handle_mark_unrevealed(ctx: Context<MarkUnrevealed>) -> Result<()> {
    let tender = &ctx.accounts.tender;
    let bid = &mut ctx.accounts.bid;

    require!(tender.bond_amount == 0, BidSealError::BondRequired);
    require!(tender.status == TenderStatus::Finalized, BidSealError::TenderNotFinalized);
    require!(bid.status == BidStatus::Committed, BidSealError::BidNotUnrevealed);

    bid.status = BidStatus::Forfeited;

    emit!(UnrevealedForfeited {
        tender: tender.key(),
        bidder: bid.bidder,
        slashed_amount: 0,
    });

    Ok(())
}

pub fn handle_slash_unrevealed_bond(ctx: Context<SlashUnrevealedBond>) -> Result<()> {
    let tender = &ctx.accounts.tender;
    let bid = &mut ctx.accounts.bid;

    require!(tender.bond_amount > 0, BidSealError::NotBondedTender);
    require!(tender.status == TenderStatus::Finalized, BidSealError::TenderNotFinalized);
    require!(bid.status == BidStatus::Committed, BidSealError::BidNotUnrevealed);
    require!(bid.bond_locked > 0 && !bid.bond_settled, BidSealError::BondAlreadySettled);

    let amount = bid.bond_locked;
    bid.status = BidStatus::Forfeited;
    bid.bond_settled = true;

    let tender_id_bytes = tender.tender_id.to_le_bytes();
    let bump = [tender.bump];
    let signer_seeds: &[&[&[u8]]] = &[&[
        TENDER_SEED,
        tender.issuer.as_ref(),
        &tender_id_bytes,
        &bump,
    ]];

    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault.to_account_info(),
                mint: ctx.accounts.bond_mint.to_account_info(),
                to: ctx.accounts.issuer_token_account.to_account_info(),
                authority: ctx.accounts.tender.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
        ctx.accounts.bond_mint.decimals,
    )?;

    emit!(UnrevealedForfeited {
        tender: tender.key(),
        bidder: bid.bidder,
        slashed_amount: amount,
    });

    Ok(())
}
