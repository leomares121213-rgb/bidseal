//! Relayer path for Google-account (Pollar) vendors, whose embedded wallets cannot sign custom
//! program instructions. The tender's `relayer` key signs and pays rent on their behalf.
//!
//! What the program guarantees:
//! 1. Only `tender.relayer` can call these instructions, and only before the commit deadline.
//! 2. `sweep_bonded_bid` moves exactly `bond_amount` from the vendor's deposit box
//!    `ATA(["bond_box", tender, bidder], bond_mint)` into the vault, credited to `bidder` only;
//!    refunds (`claim_bond`) go only to `ATA(bidder, bond_mint)`.
//! 3. Anyone holding the vendor's receipt can reveal the bid (`reveal_bid` is permissionless),
//!    so a silent relayer cannot strand it; an unrevealed bond is burned, never paid to the issuer.
//!
//! What it does NOT guarantee (disclosed limits, see `docs/SPEC.md`):
//! - The relayer chooses the commitment it records. The vendor's browser computes it, but the
//!   program cannot check that the relayer passed it through unchanged (S2b).
//! - Money in a bond box that is never swept (censorship, overpayment, cancelled tender) has no
//!   exit instruction yet (S3).
//! - A relayer-created bid at a self-custody key's address is replaceable by that key's owner
//!   until the commit deadline (`commit_bid` / `commit_bonded_bid`, fix S5).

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
