//! Pure cryptographic seal verification, deterministic winner selection,
//! and order-invariant Vickrey second-price clearing calculation.
//!
//! Kept free of Anchor account contexts so both on-chain instructions and
//! standalone unit tests / off-chain TypeScript verifiers share exact byte parity.

use anchor_lang::prelude::Pubkey;
use solana_sha256_hasher::hashv;

use crate::{constants::BID_COMMIT_DOMAIN, state::BidMode};

/// Computes the canonical 32-byte sealed-bid commitment over the 150-byte preimage:
/// `SHA-256("BIDSEAL_BID_V1" || tender || bidder || amount_u64_le || proposal_hash || salt)`.
pub fn compute_bid_commitment(
    tender: &Pubkey,
    bidder: &Pubkey,
    amount: u64,
    proposal_hash: &[u8; 32],
    salt: &[u8; 32],
) -> [u8; 32] {
    let amount_le = amount.to_le_bytes();
    hashv(&[
        BID_COMMIT_DOMAIN,
        tender.as_ref(),
        bidder.as_ref(),
        &amount_le,
        proposal_hash,
        salt,
    ])
    .to_bytes()
}

/// Checks whether a revealed amount satisfies optional `[min_amount, max_amount]` bounds
/// (0 on either bound means unbounded on that side).
pub fn amount_meets_bounds(amount: u64, min_amount: u64, max_amount: u64) -> bool {
    if min_amount > 0 && amount < min_amount {
        return false;
    }
    if max_amount > 0 && amount > max_amount {
        return false;
    }
    true
}

/// Checks whether `candidate_amount` strictly improves on `current_amount` for the given `BidMode`.
pub fn is_better_amount(mode: BidMode, candidate_amount: u64, current_amount: u64) -> bool {
    match mode {
        BidMode::LowestBidWins => candidate_amount < current_amount,
        BidMode::HighestBidWins | BidMode::VickreySecondPrice => candidate_amount > current_amount,
    }
}

/// Deterministic comparison between a newly revealed eligible bid and the current leader.
///
/// Order:
/// 1. Better price according to `mode` (`LowestBidWins`, `HighestBidWins`, or `VickreySecondPrice`)
/// 2. Tie-breaker 1: earlier on-chain `committed_slot` wins (rewards honest early commitment)
/// 3. Tie-breaker 2: lexicographically smaller `bidder` pubkey (total deterministic order)
#[allow(clippy::too_many_arguments)]
pub fn is_better_bid(
    mode: BidMode,
    candidate_amount: u64,
    candidate_slot: u64,
    candidate_bidder: &Pubkey,
    has_current: bool,
    current_amount: u64,
    current_slot: u64,
    current_bidder: &Pubkey,
) -> bool {
    if !has_current {
        return true;
    }

    if candidate_amount != current_amount {
        return is_better_amount(mode, candidate_amount, current_amount);
    }

    if candidate_slot != current_slot {
        return candidate_slot < current_slot;
    }

    candidate_bidder.to_bytes() < current_bidder.to_bytes()
}

/// Computes the deterministic settlement/clearing price:
/// - `LowestBidWins` / `HighestBidWins`: winner clears at `winning_amount`.
/// - `VickreySecondPrice`: winner clears at `runner_up_amount` when >= 2 eligible bids exist;
///   when only 1 eligible bid exists, clears at reserve `min_amount` (if set > 0) or `winning_amount`.
pub fn compute_clearing_amount(
    mode: BidMode,
    winning_amount: u64,
    has_runner_up: bool,
    runner_up_amount: u64,
    min_amount: u64,
) -> u64 {
    match mode {
        BidMode::LowestBidWins | BidMode::HighestBidWins => winning_amount,
        BidMode::VickreySecondPrice => {
            if has_runner_up {
                runner_up_amount
            } else if min_amount > 0 {
                min_amount
            } else {
                winning_amount
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};

    #[test]
    fn commitment_matches_reference_sha256_and_150_byte_layout() {
        let tender = Pubkey::new_from_array([0x11; 32]);
        let bidder = Pubkey::new_from_array([0x22; 32]);
        let amount: u64 = 4_250_000;
        let proposal_hash = [0x33; 32];
        let salt = [0x44; 32];

        let got = compute_bid_commitment(&tender, &bidder, amount, &proposal_hash, &salt);

        let mut preimage = Vec::with_capacity(150);
        preimage.extend_from_slice(b"BIDSEAL_BID_V1");
        preimage.extend_from_slice(tender.as_ref());
        preimage.extend_from_slice(bidder.as_ref());
        preimage.extend_from_slice(&amount.to_le_bytes());
        preimage.extend_from_slice(&proposal_hash);
        preimage.extend_from_slice(&salt);
        assert_eq!(preimage.len(), 150);

        let expected: [u8; 32] = Sha256::digest(&preimage).into();
        assert_eq!(got, expected);

        // Changing amount by 1 must completely change commitment
        let tampered = compute_bid_commitment(&tender, &bidder, amount + 1, &proposal_hash, &salt);
        assert_ne!(got, tampered);

        // Copying another bidder's seal under a different bidder pubkey must fail
        let other_bidder = Pubkey::new_from_array([0x99; 32]);
        let stolen = compute_bid_commitment(&tender, &other_bidder, amount, &proposal_hash, &salt);
        assert_ne!(got, stolen);
    }

    #[test]
    fn deterministic_winner_selection_and_tie_breakers() {
        let a = Pubkey::new_from_array([1; 32]);
        let b = Pubkey::new_from_array([2; 32]);

        // First valid bid always wins
        assert!(is_better_bid(
            BidMode::LowestBidWins,
            500,
            100,
            &b,
            false,
            0,
            0,
            &Pubkey::default()
        ));

        // LowestBidWins prefers smaller price
        assert!(is_better_bid(BidMode::LowestBidWins, 499, 200, &b, true, 500, 100, &a));
        assert!(!is_better_bid(BidMode::LowestBidWins, 501, 50, &a, true, 500, 100, &b));

        // HighestBidWins and VickreySecondPrice prefer larger price
        for mode in [BidMode::HighestBidWins, BidMode::VickreySecondPrice] {
            assert!(is_better_bid(mode, 501, 200, &b, true, 500, 100, &a));
            assert!(!is_better_bid(mode, 499, 50, &a, true, 500, 100, &b));
        }

        // Price tie -> earlier committed_slot wins
        assert!(is_better_bid(BidMode::LowestBidWins, 500, 99, &b, true, 500, 100, &a));
        assert!(!is_better_bid(BidMode::LowestBidWins, 500, 101, &a, true, 500, 100, &b));

        // Price + slot tie -> smaller pubkey bytes wins
        assert!(is_better_bid(BidMode::LowestBidWins, 500, 100, &a, true, 500, 100, &b));
        assert!(!is_better_bid(BidMode::LowestBidWins, 500, 100, &b, true, 500, 100, &a));
    }

    #[test]
    fn vickrey_second_price_is_order_invariant_across_all_permutations() {
        let b1 = (Pubkey::new_from_array([1; 32]), 150_000u64, 10u64);
        let b2 = (Pubkey::new_from_array([2; 32]), 120_000u64, 11u64);
        let b3 = (Pubkey::new_from_array([3; 32]), 95_000u64, 12u64);

        let permutations = [
            [b1, b2, b3],
            [b1, b3, b2],
            [b2, b1, b3],
            [b2, b3, b1],
            [b3, b1, b2],
            [b3, b2, b1],
        ];

        for order in permutations {
            let mut has_winner = false;
            let mut winner = Pubkey::default();
            let mut winning_amount = 0u64;
            let mut winning_slot = 0u64;
            let mut has_runner_up = false;
            let mut runner_up_amount = 0u64;

            for (bidder, amount, slot) in order {
                if is_better_bid(
                    BidMode::VickreySecondPrice,
                    amount,
                    slot,
                    &bidder,
                    has_winner,
                    winning_amount,
                    winning_slot,
                    &winner,
                ) {
                    if has_winner {
                        has_runner_up = true;
                        runner_up_amount = winning_amount;
                    }
                    has_winner = true;
                    winner = bidder;
                    winning_amount = amount;
                    winning_slot = slot;
                } else if !has_runner_up
                    || is_better_amount(BidMode::VickreySecondPrice, amount, runner_up_amount)
                {
                    has_runner_up = true;
                    runner_up_amount = amount;
                }
            }

            let clearing = compute_clearing_amount(
                BidMode::VickreySecondPrice,
                winning_amount,
                has_runner_up,
                runner_up_amount,
                50_000,
            );
            assert_eq!(winner, b1.0);
            assert_eq!(winning_amount, 150_000);
            assert_eq!(runner_up_amount, 120_000);
            assert_eq!(clearing, 120_000);
        }

        // Single-bidder Vickrey with reserve pays reserve; without reserve pays own bid
        assert_eq!(
            compute_clearing_amount(BidMode::VickreySecondPrice, 150_000, false, 0, 80_000),
            80_000
        );
        assert_eq!(
            compute_clearing_amount(BidMode::VickreySecondPrice, 150_000, false, 0, 0),
            150_000
        );
    }

    #[test]
    fn bounds_check_handles_optional_zero_limits() {
        assert!(amount_meets_bounds(100, 0, 0));
        assert!(amount_meets_bounds(100, 100, 200));
        assert!(amount_meets_bounds(200, 100, 200));
        assert!(!amount_meets_bounds(99, 100, 200));
        assert!(!amount_meets_bounds(201, 100, 200));
        assert!(amount_meets_bounds(500, 100, 0));
        assert!(!amount_meets_bounds(500, 0, 499));
    }
}
