//! Bond refunds (honest revealers + pre-reveal disqualified bidders) and
//! ghost-bidder forfeiture / slashing after finalization.
//!
//! Slashed bonds are BURNED from the vault (fix for S2/PoC A and PoC F). They used to be paid
//! to the issuer, which gave the issuer (who also chooses the relayer) a reason to make bids
//! fail to open, and made issuer shill bids free. Burning sends the money to nobody: no key,
//! not even the program, can ever spend it, and the drop in the mint's supply is publicly
//! verifiable.

use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Burn, Mint, Token, TokenAccount, TransferChecked},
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
    /// Any account (fee payer). Slashing is permissionless and pays nobody.
    pub payer: Signer<'info>,

    #[account(
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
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

    /// Writable because burning lowers the mint's supply.
    #[account(mut)]
    pub bond_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = tender,
        associated_token::token_program = token_program,
    )]
    pub vault: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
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

    // Burn, never transfer: the tender PDA owns the vault, so it may burn from it.
    token::burn(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Burn {
                mint: ctx.accounts.bond_mint.to_account_info(),
                from: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.tender.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
    )?;

    emit!(UnrevealedForfeited {
        tender: tender.key(),
        bidder: bid.bidder,
        slashed_amount: amount,
    });

    Ok(())
}
