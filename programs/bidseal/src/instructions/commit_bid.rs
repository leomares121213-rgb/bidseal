//! Self-custody wallet sealed bid commitment (Phantom / Wallet Standard):
//! stores only the blinded SHA-256 financial hash (Envelope 2) plus technical dossier hash (Envelope 1).

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

use crate::{
    constants::{BID_SEED, TENDER_SEED},
    error::BidSealError,
    events::BidCommitted,
    state::{Bid, BidStatus, Tender, TenderStatus},
};

#[derive(Accounts)]
pub struct CommitBid<'info> {
    #[account(mut)]
    pub bidder: Signer<'info>,

    #[account(
        mut,
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
    )]
    pub tender: Box<Account<'info, Tender>>,

    #[account(
        init,
        payer = bidder,
        space = 8 + Bid::INIT_SPACE,
        seeds = [BID_SEED, tender.key().as_ref(), bidder.key().as_ref()],
        bump,
    )]
    pub bid: Box<Account<'info, Bid>>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CommitBondedBid<'info> {
    #[account(mut)]
    pub bidder: Signer<'info>,

    #[account(
        mut,
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
        has_one = bond_mint,
    )]
    pub tender: Box<Account<'info, Tender>>,

    #[account(
        init,
        payer = bidder,
        space = 8 + Bid::INIT_SPACE,
        seeds = [BID_SEED, tender.key().as_ref(), bidder.key().as_ref()],
        bump,
    )]
    pub bid: Box<Account<'info, Bid>>,

    pub bond_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        token::mint = bond_mint,
        token::authority = bidder,
    )]
    pub bidder_token_account: Box<Account<'info, TokenAccount>>,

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

#[allow(clippy::too_many_arguments)]
pub(crate) fn write_bid(
    tender: &mut Account<Tender>,
    bid: &mut Account<Bid>,
    bidder: Pubkey,
    managed: bool,
    bump: u8,
    commitment: [u8; 32],
    technical_hash: [u8; 32],
    bond_locked: u64,
) -> Result<()> {
    let clock = Clock::get()?;
    let now = clock.unix_timestamp;

    require!(tender.status == TenderStatus::Active, BidSealError::TenderNotActive);
    require!(now < tender.commit_deadline, BidSealError::CommitWindowClosed);
    require!(
        bidder != tender.issuer && bidder != tender.auditor,
        BidSealError::InsiderCannotBid
    );
    require!(commitment != [0u8; 32], BidSealError::InvalidCommitment);
    require!(
        technical_hash != [0u8; 32],
        BidSealError::InvalidTechnicalHash
    );

    bid.tender = tender.key();
    bid.bidder = bidder;
    bid.managed = managed;
    bid.commitment = commitment;
    bid.technical_hash = technical_hash;
    bid.committed_at = now;
    bid.committed_slot = clock.slot;
    bid.status = BidStatus::Committed;
    bid.disqualification_proposed = false;
    bid.disqualification_reason_hash = [0u8; 32];
    bid.proposed_tech_score = 0;
    bid.tech_score_proposed = false;
    bid.tech_score_evidence_hash = [0u8; 32];
    bid.tech_score = 0;
    bid.tech_scored = false;
    bid.revealed_amount = 0;
    bid.revealed_proposal_hash = [0u8; 32];
    bid.revealed_at = 0;
    bid.meets_bounds = false;
    bid.meets_tech_score = false;
    bid.bond_locked = bond_locked;
    bid.bond_settled = bond_locked == 0;
    bid.bump = bump;

    tender.commit_count = tender
        .commit_count
        .checked_add(1)
        .ok_or(BidSealError::MathOverflow)?;

    emit!(BidCommitted {
        tender: tender.key(),
        bidder,
        managed,
        commitment,
        technical_hash,
        committed_slot: clock.slot,
        bond_locked,
    });

    Ok(())
}

pub fn handle_commit_bid(
    ctx: Context<CommitBid>,
    commitment: [u8; 32],
    technical_hash: [u8; 32],
) -> Result<()> {
    require!(ctx.accounts.tender.bond_amount == 0, BidSealError::BondRequired);
    write_bid(
        &mut ctx.accounts.tender,
        &mut ctx.accounts.bid,
        ctx.accounts.bidder.key(),
        false,
        ctx.bumps.bid,
        commitment,
        technical_hash,
        0,
    )
}

pub fn handle_commit_bonded_bid(
    ctx: Context<CommitBondedBid>,
    commitment: [u8; 32],
    technical_hash: [u8; 32],
) -> Result<()> {
    let bond_amount = ctx.accounts.tender.bond_amount;
    require!(bond_amount > 0, BidSealError::NotBondedTender);

    write_bid(
        &mut ctx.accounts.tender,
        &mut ctx.accounts.bid,
        ctx.accounts.bidder.key(),
        false,
        ctx.bumps.bid,
        commitment,
        technical_hash,
        bond_amount,
    )?;

    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.bidder_token_account.to_account_info(),
                mint: ctx.accounts.bond_mint.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.bidder.to_account_info(),
            },
        ),
        bond_amount,
        ctx.accounts.bond_mint.decimals,
    )?;

    Ok(())
}
