//! Pollar Google-Account Managed Onboarding & Gasless Bid Bond Deposit Boxes (`@pollar/react` 0.12.0):
//!
//! Pollar-managed embedded Solana wallets allow corporate & government vendors to sign in with Google
//! (no seed phrase, zero gas) and send SPL USDC via `sendPayment()`, without signing custom program instructions.
//!
//! Security & Zero-Leak Guarantees:
//! 1. The vendor still computes `commitment = SHA-256("BIDSEAL_BID_V1" || ... || salt)` locally in their browser.
//!    Neither Pollar nor the BidSeal relayer ever sees the vendor's bid amount or secret salt!
//! 2. For bonded tenders, `sendPayment()` sends `bond_amount` USDC into the vendor's personal PDA deposit box
//!    `["bond_box", tender, bidder]`. `sweep_bonded_bid` verifies those real tokens arrived and moves them
//!    into the tender `vault`, crediting ONLY `bidder`.
//! 3. Upon finalization or blind disqualification, permissionless `claim_bond` refunds 100% strictly to
//!    `ATA(bidder, bond_mint)` — the vendor's own Pollar USDC wallet!

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::{BID_SEED, BOND_BOX_SEED, TENDER_SEED},
    error::BidSealError,
    instructions::commit_bid::write_bid,
    state::{Bid, Tender},
};

#[derive(Accounts)]
pub struct CommitManagedBid<'info> {
    #[account(mut)]
    pub relayer: Signer<'info>,

    /// CHECK: Verified Pollar-managed Solana address of the Google-authenticated vendor.
    pub bidder: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
        has_one = relayer @ BidSealError::UnauthorizedRelayer,
    )]
    pub tender: Box<Account<'info, Tender>>,

    #[account(
        init,
        payer = relayer,
        space = 8 + Bid::INIT_SPACE,
        seeds = [BID_SEED, tender.key().as_ref(), bidder.key().as_ref()],
        bump,
    )]
    pub bid: Box<Account<'info, Bid>>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SweepBondedBid<'info> {
    #[account(mut)]
    pub relayer: Signer<'info>,

    /// CHECK: Verified Pollar-managed Solana address of the Google-authenticated vendor.
    pub bidder: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
        has_one = relayer @ BidSealError::UnauthorizedRelayer,
        has_one = bond_mint,
    )]
    pub tender: Box<Account<'info, Tender>>,

    #[account(
        init,
        payer = relayer,
        space = 8 + Bid::INIT_SPACE,
        seeds = [BID_SEED, tender.key().as_ref(), bidder.key().as_ref()],
        bump,
    )]
    pub bid: Box<Account<'info, Bid>>,

    /// CHECK: Program-derived per-bidder deposit box PDA `["bond_box", tender, bidder]`.
    #[account(
        seeds = [BOND_BOX_SEED, tender.key().as_ref(), bidder.key().as_ref()],
        bump,
    )]
    pub bond_box: UncheckedAccount<'info>,

    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = bond_box,
        associated_token::token_program = token_program,
    )]
    pub bond_box_ata: Box<Account<'info, TokenAccount>>,

    pub bond_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        associated_token::mint = bond_mint,
        associated_token::authority = tender,
        associated_token::token_program = token_program,
    )]
    pub vault: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_commit_managed_bid(
    ctx: Context<CommitManagedBid>,
    commitment: [u8; 32],
    technical_hash: [u8; 32],
) -> Result<()> {
    let relayer_key = ctx.accounts.relayer.key();
    require!(relayer_key != Pubkey::default(), BidSealError::UnauthorizedRelayer);
    require!(ctx.accounts.tender.bond_amount == 0, BidSealError::BondRequired);

    write_bid(
        &mut ctx.accounts.tender,
        &mut ctx.accounts.bid,
        ctx.accounts.bidder.key(),
        true,
        ctx.bumps.bid,
        commitment,
        technical_hash,
        0,
    )
}

pub fn handle_sweep_bonded_bid(
    ctx: Context<SweepBondedBid>,
    commitment: [u8; 32],
    technical_hash: [u8; 32],
) -> Result<()> {
    let relayer_key = ctx.accounts.relayer.key();
    require!(relayer_key != Pubkey::default(), BidSealError::UnauthorizedRelayer);

    let bond_amount = ctx.accounts.tender.bond_amount;
    require!(bond_amount > 0, BidSealError::NotBondedTender);
    require!(
        ctx.accounts.bond_box_ata.amount >= bond_amount,
        BidSealError::BondBoxInsufficient
    );

    let tender_key = ctx.accounts.tender.key();
    let bidder_key = ctx.accounts.bidder.key();

    write_bid(
        &mut ctx.accounts.tender,
        &mut ctx.accounts.bid,
        bidder_key,
        true,
        ctx.bumps.bid,
        commitment,
        technical_hash,
        bond_amount,
    )?;

    let box_bump = [ctx.bumps.bond_box];
    let signer_seeds: &[&[&[u8]]] = &[&[
        BOND_BOX_SEED,
        tender_key.as_ref(),
        bidder_key.as_ref(),
        &box_bump,
    ]];

    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.bond_box_ata.to_account_info(),
                mint: ctx.accounts.bond_mint.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.bond_box.to_account_info(),
            },
            signer_seeds,
        ),
        bond_amount,
        ctx.accounts.bond_mint.decimals,
    )?;

    Ok(())
}
