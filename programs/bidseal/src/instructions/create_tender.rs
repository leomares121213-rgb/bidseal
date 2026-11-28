//! Tender creation: supports both Records-Only (`bond_amount = 0`, zero crypto transfers)
//! and Bonded Escrow (`bond_amount > 0`, PDA-owned SPL token vault), with optional Pollar relayer.
//!
//! Schedule rules (fix S7): the phases must be in order (`InvalidSchedule`) and each of the
//! commit, blind-review and reveal phases must last `MIN_PHASE_SECS..=MAX_PHASE_SECS`
//! (60 s to 30 days, `InvalidWindowLength`). Bonds must use `BOND_MINT`, and the vault is
//! `init_if_needed` on the canonical ATA so pre-creating it cannot block a tender id.

use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{Mint, Token, TokenAccount},
};

use crate::{
    constants::{
        BOND_MINT, MAX_CURRENCY_LEN, MAX_PHASE_SECS, MAX_TECHNICAL_SCORE, MAX_TITLE_LEN,
        MIN_PHASE_SECS, TENDER_SEED,
    },
    error::BidSealError,
    events::TenderCreated,
    state::{BidMode, Tender, TenderStatus},
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreateTenderArgs {
    pub tender_id: u64,
    pub auditor: Pubkey,
    /// Optional Pollar relayer pubkey (`Pubkey::default()` disables managed Google submissions).
    pub relayer: Pubkey,
    pub title: String,
    pub currency: String,
    pub requirements_hash: [u8; 32],
    pub mode: BidMode,
    pub min_amount: u64,
    pub max_amount: u64,
    /// Mandatory blind Envelope-1 technical score floor (`0` = disabled, `1..=100` = required).
    pub min_technical_score: u8,
    pub commit_deadline: i64,
    pub reveal_start: i64,
    pub reveal_deadline: i64,
}

#[derive(Accounts)]
#[instruction(args: CreateTenderArgs)]
pub struct CreateTender<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,

    #[account(
        init,
        payer = issuer,
        space = 8 + Tender::INIT_SPACE,
        seeds = [TENDER_SEED, issuer.key().as_ref(), &args.tender_id.to_le_bytes()],
        bump,
    )]
    pub tender: Box<Account<'info, Tender>>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(args: CreateTenderArgs, bond_amount: u64)]
pub struct CreateBondedTender<'info> {
    #[account(mut)]
    pub issuer: Signer<'info>,

    #[account(
        init,
        payer = issuer,
        space = 8 + Tender::INIT_SPACE,
        seeds = [TENDER_SEED, issuer.key().as_ref(), &args.tender_id.to_le_bytes()],
        bump,
    )]
    pub tender: Box<Account<'info, Tender>>,

    /// Must be `BOND_MINT` (devnet USDC): an issuer cannot pick a mint whose freeze authority it controls.
    #[account(address = BOND_MINT @ BidSealError::UnsupportedBondMint)]
    pub bond_mint: Box<Account<'info, Mint>>,

    /// The canonical `ATA(tender, bond_mint)`. `init_if_needed` so that anyone pre-creating this
    /// predictable address cannot block the tender id; Anchor still checks mint, owner and address.
    #[account(
        init_if_needed,
        payer = issuer,
        associated_token::mint = bond_mint,
        associated_token::authority = tender,
        associated_token::token_program = token_program,
    )]
    pub vault: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

fn populate_tender(
    tender: &mut Account<Tender>,
    issuer: Pubkey,
    bump: u8,
    args: CreateTenderArgs,
    bond_mint: Pubkey,
    bond_amount: u64,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let title = args.title.trim().to_string();
    let currency = args.currency.trim().to_string();

    require!(
        !title.is_empty() && title.len() <= MAX_TITLE_LEN,
        BidSealError::InvalidTitle
    );
    require!(
        !currency.is_empty() && currency.len() <= MAX_CURRENCY_LEN,
        BidSealError::InvalidCurrency
    );
    require!(args.auditor != issuer, BidSealError::AuditorCannotBeIssuer);
    require!(
        args.requirements_hash != [0u8; 32],
        BidSealError::EmptyRequirementsHash
    );
    require!(
        args.min_technical_score <= MAX_TECHNICAL_SCORE,
        BidSealError::InvalidTechnicalScore
    );
    require!(
        args.commit_deadline > now
            && args.reveal_start >= args.commit_deadline
            && args.reveal_deadline > args.reveal_start,
        BidSealError::InvalidSchedule
    );
    // S7: no 1-second honeypot windows, and no bond locked for more than 3 x 30 days.
    for (phase_start, phase_end) in [
        (now, args.commit_deadline),
        (args.commit_deadline, args.reveal_start),
        (args.reveal_start, args.reveal_deadline),
    ] {
        let length = phase_end
            .checked_sub(phase_start)
            .ok_or(BidSealError::InvalidWindowLength)?;
        require!(
            (MIN_PHASE_SECS..=MAX_PHASE_SECS).contains(&length),
            BidSealError::InvalidWindowLength
        );
    }
    if args.min_amount > 0 && args.max_amount > 0 {
        require!(
            args.min_amount <= args.max_amount,
            BidSealError::InvalidAmountBounds
        );
    }

    tender.tender_id = args.tender_id;
    tender.issuer = issuer;
    tender.auditor = args.auditor;
    tender.relayer = args.relayer;
    tender.mode = args.mode;
    tender.requirements_hash = args.requirements_hash;
    tender.min_amount = args.min_amount;
    tender.max_amount = args.max_amount;
    tender.min_technical_score = args.min_technical_score;
    tender.bond_mint = bond_mint;
    tender.bond_amount = bond_amount;
    tender.commit_deadline = args.commit_deadline;
    tender.reveal_start = args.reveal_start;
    tender.reveal_deadline = args.reveal_deadline;
    tender.status = TenderStatus::Active;
    tender.commit_count = 0;
    tender.disqualified_count = 0;
    tender.revealed_count = 0;
    tender.eligible_revealed_count = 0;
    tender.has_winner = false;
    tender.winner = Pubkey::default();
    tender.winning_amount = 0;
    tender.winning_slot = 0;
    tender.winning_proposal_hash = [0u8; 32];
    tender.has_runner_up = false;
    tender.runner_up_amount = 0;
    tender.clearing_amount = 0;
    tender.bump = bump;
    tender.title = title;
    tender.currency = currency;

    emit!(TenderCreated {
        tender: tender.key(),
        issuer,
        auditor: args.auditor,
        relayer: args.relayer,
        tender_id: args.tender_id,
        mode: args.mode,
        requirements_hash: args.requirements_hash,
        min_technical_score: args.min_technical_score,
        bond_amount,
        commit_deadline: args.commit_deadline,
        reveal_start: args.reveal_start,
        reveal_deadline: args.reveal_deadline,
    });

    Ok(())
}

pub fn handle_create_tender(ctx: Context<CreateTender>, args: CreateTenderArgs) -> Result<()> {
    populate_tender(
        &mut ctx.accounts.tender,
        ctx.accounts.issuer.key(),
        ctx.bumps.tender,
        args,
        Pubkey::default(),
        0,
    )
}

pub fn handle_create_bonded_tender(
    ctx: Context<CreateBondedTender>,
    args: CreateTenderArgs,
    bond_amount: u64,
) -> Result<()> {
    require!(bond_amount > 0, BidSealError::InvalidBondAmount);
    populate_tender(
        &mut ctx.accounts.tender,
        ctx.accounts.issuer.key(),
        ctx.bumps.tender,
        args,
        ctx.accounts.bond_mint.key(),
        bond_amount,
    )
}
