//! Envelope 2 public reveal: verifies the bidder's 150-byte SHA-256 commitment,
//! enforces price bounds + locked blind technical threshold, and updates the
//! order-invariant leader, runner-up, and Vickrey clearing price.
//!
//! Permissionless (fix S2a): `signer` is only the fee payer. The preimage
//! `("BIDSEAL_BID_V1", tender, bidder, amount, proposal_hash, salt)` already binds the
//! bid to its tender and bidder, so whoever holds the bidder's receipt can open the bid,
//! and only exactly as it was committed. A relayer that goes silent can therefore no
//! longer strand a managed (Google) bid: the bidder or any helper can reveal it.

use anchor_lang::prelude::*;

use crate::{
    constants::{BID_SEED, TENDER_SEED},
    crypto::{
        amount_meets_bounds, compute_bid_commitment, compute_clearing_amount, is_better_amount,
        is_better_bid,
    },
    error::BidSealError,
    events::BidRevealed,
    state::{Bid, BidStatus, Tender, TenderStatus},
};

#[derive(Accounts)]
pub struct RevealBid<'info> {
    /// Any account (fee payer). Not checked against the bidder: the sealed preimage is the authorization.
    pub signer: Signer<'info>,

    /// CHECK: Validated via `bid.bidder` (`has_one = bidder`).
    pub bidder: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [TENDER_SEED, tender.issuer.as_ref(), &tender.tender_id.to_le_bytes()],
        bump = tender.bump,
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
}

pub fn handle_reveal_bid(
    ctx: Context<RevealBid>,
    amount: u64,
    proposal_hash: [u8; 32],
    salt: [u8; 32],
) -> Result<()> {
    let tender = &mut ctx.accounts.tender;
    let bid = &mut ctx.accounts.bid;
    let now = Clock::get()?.unix_timestamp;

    require!(tender.status == TenderStatus::Active, BidSealError::TenderNotActive);
    require!(now >= tender.reveal_start, BidSealError::RevealNotOpen);
    require!(now < tender.reveal_deadline, BidSealError::RevealWindowClosed);
    require!(bid.status != BidStatus::Disqualified, BidSealError::BidderDisqualified);
    require!(bid.status == BidStatus::Committed, BidSealError::AlreadyRevealed);
    require!(amount > 0, BidSealError::InvalidBidAmount);

    let expected = compute_bid_commitment(
        &tender.key(),
        &bid.bidder,
        amount,
        &proposal_hash,
        &salt,
    );
    require!(expected == bid.commitment, BidSealError::CommitmentMismatch);

    let meets_bounds = amount_meets_bounds(amount, tender.min_amount, tender.max_amount);
    // S1: exclusion needs both officials. Only a score co-signed by the issuer AND the auditor
    // below the floor excludes a bid; an unscored or one-signature bid stays eligible, so
    // neither official can exclude a bidder alone by withholding a signature.
    let meets_tech_score = tender.min_technical_score == 0
        || !bid.tech_scored
        || bid.tech_score >= tender.min_technical_score;

    bid.status = BidStatus::Revealed;
    bid.revealed_amount = amount;
    bid.revealed_proposal_hash = proposal_hash;
    bid.revealed_at = now;
    bid.meets_bounds = meets_bounds;
    bid.meets_tech_score = meets_tech_score;

    tender.revealed_count = tender
        .revealed_count
        .checked_add(1)
        .ok_or(BidSealError::MathOverflow)?;

    let mut is_current_leader = false;
    if meets_bounds && meets_tech_score {
        tender.eligible_revealed_count = tender
            .eligible_revealed_count
            .checked_add(1)
            .ok_or(BidSealError::MathOverflow)?;

        if is_better_bid(
            tender.mode,
            amount,
            bid.committed_slot,
            &bid.bidder,
            tender.has_winner,
            tender.winning_amount,
            tender.winning_slot,
            &tender.winner,
        ) {
            if tender.has_winner {
                tender.has_runner_up = true;
                tender.runner_up_amount = tender.winning_amount;
            }
            tender.has_winner = true;
            tender.winner = bid.bidder;
            tender.winning_amount = amount;
            tender.winning_slot = bid.committed_slot;
            tender.winning_proposal_hash = proposal_hash;
            is_current_leader = true;
        } else if !tender.has_runner_up
            || is_better_amount(tender.mode, amount, tender.runner_up_amount)
        {
            tender.has_runner_up = true;
            tender.runner_up_amount = amount;
        }

        tender.clearing_amount = compute_clearing_amount(
            tender.mode,
            tender.winning_amount,
            tender.has_runner_up,
            tender.runner_up_amount,
            tender.min_amount,
        );
    }

    emit!(BidRevealed {
        tender: tender.key(),
        bidder: bid.bidder,
        amount,
        proposal_hash,
        meets_bounds,
        meets_tech_score,
        is_current_leader,
        clearing_amount: tender.clearing_amount,
    });

    Ok(())
}
