//! Full LiteSVM BPF integration & adversarial security test suite for BidSeal.
#![allow(clippy::result_large_err)]

mod common;

use {common::*, std::path::PathBuf};

#[test]
fn pollar_google_managed_bids_and_per_bidder_bond_box_security() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let relayer = env.new_user(0);
    let wrong_relayer = env.new_user(0);
    let phantom_vendor = env.new_user(100 * USDC);

    // Google/Pollar vendor has ZERO SOL (0 lamports!) — Pollar + relayer sponsor all fees!
    let google_vendor = Keypair::new();
    assert_eq!(env.svm.get_account(&google_vendor.pubkey()), None);

    let bond = 50 * USDC;
    let mut args = sample_args(env.auditor.pubkey(), 99, BidMode::LowestBidWins);
    args.relayer = relayer.pubkey();
    let (tender, _vault, res) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(res);

    let (pg, sg) = ([0x71; 32], [0x81; 32]);
    let (pp, sp) = ([0x72; 32], [0x82; 32]);
    let cg = compute_bid_commitment(&tender, &google_vendor.pubkey(), 1_400_000, &pg, &sg);
    let cp = compute_bid_commitment(&tender, &phantom_vendor.pubkey(), 1_650_000, &pp, &sp);

    // 1. Create the Google vendor's personal deposit box ATA (paid by relayer, just like /api/pollar/deposit-box)
    let bond_box = bond_box_pda(&tender, &google_vendor.pubkey());
    let create_box_ix =
        spl_associated_token_account::instruction::create_associated_token_account_idempotent(
            &relayer.pubkey(),
            &bond_box,
            &env.mint,
            &spl_token::ID,
        );
    assert_ok(send(&mut env.svm, &[create_box_ix], &relayer, &[&relayer]));

    // 2. Relayer CANNOT sweep before real USDC arrives in the bidder's deposit box!
    assert_err(
        env.sweep_bonded_bid(&relayer, google_vendor.pubkey(), tender, cg, [0x11; 32])
            .1,
        BidSealError::BondBoxInsufficient,
    );

    // 3. Pollar `sendPayment()` sends 50 USDC into `ATA(bond_box, mint)` (gas sponsored)
    env.mint_usdc(&bond_box, bond);
    assert_eq!(env.token_balance(&bond_box), bond);

    // 4. Unauthorized relayer is rejected
    assert_err(
        env.sweep_bonded_bid(&wrong_relayer, google_vendor.pubkey(), tender, cg, [0x11; 32])
            .1,
        BidSealError::UnauthorizedRelayer,
    );

    // 5. Authorized relayer sweeps 50 USDC into tender vault and records `managed = true`
    let (google_bid, sres) =
        env.sweep_bonded_bid(&relayer, google_vendor.pubkey(), tender, cg, [0x11; 32]);
    assert_ok(sres);
    assert_eq!(env.token_balance(&bond_box), 0);
    assert_eq!(env.token_balance(&tender), bond);
    assert!(env.fetch_bid(&google_bid).managed);

    // 6. Self-custody Phantom vendor commits directly (`managed = false`)
    let (phantom_bid, pres) = env.commit_bonded_bid(&phantom_vendor, tender, cp, [0x22; 32]);
    assert_ok(pres);
    assert!(!env.fetch_bid(&phantom_bid).managed);

    // Advance to Reveal phase
    env.set_clock(START_SLOT + 100, START_TS + 7_200);

    // 7. Reveal is permissionless, but nobody can open a seal without the bidder's receipt:
    //    the relayer (or anyone) guessing the Phantom vendor's salt is rejected.
    assert_err(
        env.reveal_bid_with_signer(
            &relayer,
            phantom_vendor.pubkey(),
            tender,
            1_650_000,
            pp,
            [0x00; 32],
        ),
        BidSealError::CommitmentMismatch,
    );

    // 8. Relayer CANNOT tamper with the Google vendor's revealed price ($1_399_999 vs $1_400_000)
    assert_err(
        env.reveal_bid_with_signer(
            &relayer,
            google_vendor.pubkey(),
            tender,
            1_399_999,
            pg,
            sg,
        ),
        BidSealError::CommitmentMismatch,
    );

    // 9. Relayer reveals Google vendor's exact client-sealed bid; Phantom vendor reveals directly
    assert_ok(env.reveal_bid_with_signer(
        &relayer,
        google_vendor.pubkey(),
        tender,
        1_400_000,
        pg,
        sg,
    ));
    assert_ok(env.reveal_bid(&phantom_vendor, tender, 1_650_000, pp, sp));

    // 10. Finalize & verify zero-SOL Google vendor won AND receives 100% USDC bond refund in their Pollar wallet!
    env.set_clock(START_SLOT + 200, START_TS + 10_800);
    assert_ok(env.finalize_tender(&relayer, tender));

    let t = env.fetch_tender(&tender);
    assert_eq!(t.winner, google_vendor.pubkey());
    assert_eq!(t.winning_amount, 1_400_000);

    // Permissionless refund paid by relayer sends 50 USDC strictly to ATA(google_vendor, usdc_mint)!
    assert_ok(env.claim_bond(&relayer, google_vendor.pubkey(), tender));
    assert_ok(env.claim_bond(&phantom_vendor, phantom_vendor.pubkey(), tender));
    assert_eq!(env.token_balance(&google_vendor.pubkey()), bond);
    assert_eq!(env.token_balance(&phantom_vendor.pubkey()), 100 * USDC);

    // Also verify records-only `commit_managed_bid` for a zero-SOL Pollar Google vendor
    env.set_clock(START_SLOT, START_TS);
    let mut rec_args = sample_args(env.auditor.pubkey(), 100, BidMode::LowestBidWins);
    rec_args.relayer = relayer.pubkey();
    let (rec_tender, rres) = env.create_tender(&issuer, rec_args);
    assert_ok(rres);
    let cr = compute_bid_commitment(&rec_tender, &google_vendor.pubkey(), 900_000, &pg, &sg);
    let (rec_bid, cm_res) =
        env.commit_managed_bid(&relayer, google_vendor.pubkey(), rec_tender, cr, [0x33; 32]);
    assert_ok(cm_res);
    assert!(env.fetch_bid(&rec_bid).managed);
}

#[test]
fn records_only_lowest_bid_procurement_full_lifecycle() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let args = sample_args(env.auditor.pubkey(), 1, BidMode::LowestBidWins);
    let (tender, res) = env.create_tender(&issuer, args);
    assert_ok(res);

    let b1 = env.new_user(0);
    let b2 = env.new_user(0);
    let b3 = env.new_user(0);
    let ghost = env.new_user(0);

    let p1 = [1u8; 32];
    let p2 = [2u8; 32];
    let p3 = [3u8; 32];
    let s1 = [11u8; 32];
    let s2 = [22u8; 32];
    let s3 = [33u8; 32];

    let c1 = compute_bid_commitment(&tender, &b1.pubkey(), 2_500_000, &p1, &s1);
    let c2 = compute_bid_commitment(&tender, &b2.pubkey(), 1_950_000, &p2, &s2);
    let c3 = compute_bid_commitment(&tender, &b3.pubkey(), 2_200_000, &p3, &s3);
    let cg = compute_bid_commitment(&tender, &ghost.pubkey(), 1_500_000, &[4u8; 32], &[44u8; 32]);

    assert_ok(env.commit_bid(&b1, tender, c1, [0xA1; 32]).1);
    assert_ok(env.commit_bid(&b2, tender, c2, [0xA2; 32]).1);
    assert_ok(env.commit_bid(&b3, tender, c3, [0xA3; 32]).1);
    let (ghost_bid, gres) = env.commit_bid(&ghost, tender, cg, [0xA4; 32]);
    assert_ok(gres);

    // Move into Reveal window
    env.set_clock(START_SLOT + 100, START_TS + 7_200);
    assert_ok(env.reveal_bid(&b1, tender, 2_500_000, p1, s1));
    assert_ok(env.reveal_bid(&b2, tender, 1_950_000, p2, s2));
    assert_ok(env.reveal_bid(&b3, tender, 2_200_000, p3, s3));
    // ghost refuses to reveal!

    // Anyone (permissionless) can finalize after reveal_deadline
    env.set_clock(START_SLOT + 200, START_TS + 10_800);
    assert_ok(env.finalize_tender(&b3, tender));

    let t = env.fetch_tender(&tender);
    assert_eq!(t.status, TenderStatus::Finalized);
    assert!(t.has_winner);
    assert_eq!(t.winner, b2.pubkey());
    assert_eq!(t.winning_amount, 1_950_000);
    assert_eq!(t.runner_up_amount, 2_200_000);
    assert_eq!(t.clearing_amount, 1_950_000);
    assert_eq!(t.winning_proposal_hash, p2);
    assert_eq!(t.commit_count, 4);
    assert_eq!(t.revealed_count, 3);
    assert_eq!(t.eligible_revealed_count, 3);

    // Mark ghost bidder publicly as Forfeited
    assert_ok(env.mark_unrevealed(&b1, tender, ghost_bid));
    assert_eq!(env.fetch_bid(&ghost_bid).status, BidStatus::Forfeited);
}

#[test]
fn forward_highest_bid_auction_and_deterministic_slot_tie_breaker() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let args = sample_args(env.auditor.pubkey(), 2, BidMode::HighestBidWins);
    let (tender, res) = env.create_tender(&issuer, args);
    assert_ok(res);

    let early = env.new_user(0);
    let late = env.new_user(0);
    let lower = env.new_user(0);

    let pe = [0x11; 32];
    let pl = [0x22; 32];
    let plo = [0x33; 32];
    let se = [0x51; 32];
    let sl = [0x52; 32];
    let slo = [0x53; 32];

    // Early commits at slot START_SLOT
    let ce = compute_bid_commitment(&tender, &early.pubkey(), 4_000_000, &pe, &se);
    assert_ok(env.commit_bid(&early, tender, ce, [0xE1; 32]).1);

    // Late commits identical amount at a later slot
    env.advance_time(60, 15);
    let cl = compute_bid_commitment(&tender, &late.pubkey(), 4_000_000, &pl, &sl);
    assert_ok(env.commit_bid(&late, tender, cl, [0xE2; 32]).1);

    let clo = compute_bid_commitment(&tender, &lower.pubkey(), 3_500_000, &plo, &slo);
    assert_ok(env.commit_bid(&lower, tender, clo, [0xE3; 32]).1);

    // Reveal late FIRST, then early -> early STILL wins tie because committed_slot is smaller!
    env.set_clock(START_SLOT + 100, START_TS + 7_200);
    assert_ok(env.reveal_bid(&late, tender, 4_000_000, pl, sl));
    assert_ok(env.reveal_bid(&early, tender, 4_000_000, pe, se));
    assert_ok(env.reveal_bid(&lower, tender, 3_500_000, plo, slo));

    env.set_clock(START_SLOT + 200, START_TS + 10_800);
    assert_ok(env.finalize_tender(&lower, tender));

    let t = env.fetch_tender(&tender);
    assert_eq!(t.winner, early.pubkey());
    assert_eq!(t.winning_amount, 4_000_000);
    assert_eq!(t.runner_up_amount, 4_000_000);
    assert_eq!(t.clearing_amount, 4_000_000);
    assert_eq!(t.winning_slot, START_SLOT);
}

#[test]
fn vickrey_second_price_auction_clears_at_runner_up_and_single_bidder_pays_reserve() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();

    // Case 1: 3 bidders reveal in unsorted order ($150k, $95k, $120k) -> $150k wins, pays $120k!
    let mut args = sample_args(env.auditor.pubkey(), 5, BidMode::VickreySecondPrice);
    args.title = "5G Regional Spectrum Block Auction".to_string();
    args.min_amount = 80_000;
    args.max_amount = 0;
    let (tender, res) = env.create_tender(&issuer, args);
    assert_ok(res);

    let high = env.new_user(0);
    let mid = env.new_user(0);
    let low = env.new_user(0);

    let (ph, pm, pl) = ([0x11; 32], [0x22; 32], [0x33; 32]);
    let (sh, sm, sl) = ([0xA1; 32], [0xA2; 32], [0xA3; 32]);

    assert_ok(
        env.commit_bid(
            &high,
            tender,
            compute_bid_commitment(&tender, &high.pubkey(), 150_000, &ph, &sh),
            [0xD1; 32],
        )
        .1,
    );
    assert_ok(
        env.commit_bid(
            &mid,
            tender,
            compute_bid_commitment(&tender, &mid.pubkey(), 120_000, &pm, &sm),
            [0xD2; 32],
        )
        .1,
    );
    assert_ok(
        env.commit_bid(
            &low,
            tender,
            compute_bid_commitment(&tender, &low.pubkey(), 95_000, &pl, &sl),
            [0xD3; 32],
        )
        .1,
    );

    // Reveal high first, then low, then mid (verifying runner_up updates properly!)
    env.set_clock(START_SLOT + 100, START_TS + 7_200);
    assert_ok(env.reveal_bid(&high, tender, 150_000, ph, sh));
    assert_eq!(env.fetch_tender(&tender).clearing_amount, 80_000); // 1 valid bid -> reserve!
    assert_ok(env.reveal_bid(&low, tender, 95_000, pl, sl));
    assert_eq!(env.fetch_tender(&tender).clearing_amount, 95_000);
    assert_ok(env.reveal_bid(&mid, tender, 120_000, pm, sm));

    env.set_clock(START_SLOT + 200, START_TS + 10_800);
    assert_ok(env.finalize_tender(&mid, tender));

    let t = env.fetch_tender(&tender);
    assert_eq!(t.winner, high.pubkey());
    assert_eq!(t.winning_amount, 150_000);
    assert_eq!(t.runner_up_amount, 120_000);
    assert_eq!(t.clearing_amount, 120_000);
    assert_eq!(t.eligible_revealed_count, 3);

    // Case 2: Single eligible bidder in Vickrey with explicit reserve pays reserve ($80k)
    env.set_clock(START_SLOT, START_TS);
    let mut solo_args = sample_args(env.auditor.pubkey(), 6, BidMode::VickreySecondPrice);
    solo_args.min_amount = 80_000;
    solo_args.max_amount = 0;
    let (solo_tender, sres) = env.create_tender(&issuer, solo_args);
    assert_ok(sres);

    let solo = env.new_user(0);
    assert_ok(
        env.commit_bid(
            &solo,
            solo_tender,
            compute_bid_commitment(&solo_tender, &solo.pubkey(), 140_000, &ph, &sh),
            [0xD4; 32],
        )
        .1,
    );
    env.set_clock(START_SLOT + 100, START_TS + 7_200);
    assert_ok(env.reveal_bid(&solo, solo_tender, 140_000, ph, sh));
    env.set_clock(START_SLOT + 200, START_TS + 10_800);
    assert_ok(env.finalize_tender(&solo, solo_tender));

    let st = env.fetch_tender(&solo_tender);
    assert_eq!(st.winner, solo.pubkey());
    assert_eq!(st.winning_amount, 140_000);
    assert!(!st.has_runner_up);
    assert_eq!(st.clearing_amount, 80_000);
}

#[test]
fn blind_envelope1_technical_scoring_locks_at_reveal_and_blocks_score_inflation() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let auditor = env.auditor.insecure_clone();
    let bond = 30 * USDC;

    let mut args = sample_args(auditor.pubkey(), 7, BidMode::LowestBidWins);
    args.min_technical_score = 75; // Mandatory blind quality floor!
    let (tender, _vault, res) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(res);

    let qualified_vendor = env.new_user(50 * USDC);
    let low_quality_cheap = env.new_user(50 * USDC);
    let unscored_unilateral = env.new_user(50 * USDC);

    let (pq, pl, pu) = ([0x11; 32], [0x22; 32], [0x33; 32]);
    let (sq, sl, su) = ([0x91; 32], [0x92; 32], [0x93; 32]);

    let (bid_q, r1) = env.commit_bonded_bid(
        &qualified_vendor,
        tender,
        compute_bid_commitment(&tender, &qualified_vendor.pubkey(), 1_500_000, &pq, &sq),
        [0xE1; 32],
    );
    let (bid_l, r2) = env.commit_bonded_bid(
        &low_quality_cheap,
        tender,
        compute_bid_commitment(&tender, &low_quality_cheap.pubkey(), 1_100_000, &pl, &sl),
        [0xE2; 32],
    );
    let (bid_u, r3) = env.commit_bonded_bid(
        &unscored_unilateral,
        tender,
        compute_bid_commitment(&tender, &unscored_unilateral.pubkey(), 900_000, &pu, &su),
        [0xE3; 32],
    );
    assert_ok(r1);
    assert_ok(r2);
    assert_ok(r3);

    // Enter Blind Envelope-1 Technical Review window (prices are 100% hidden!)
    env.set_clock(START_SLOT + 50, START_TS + 4_000);
    let ev_q = [0xAA; 32];
    let ev_l = [0xBB; 32];
    let ev_u = [0xCC; 32];

    // Out-of-range score (> 100) rejected
    assert_err(
        env.propose_technical_score(&issuer, tender, bid_q, 101, ev_q),
        BidSealError::InvalidTechnicalScore,
    );

    // Auditor cannot confirm before issuer proposes
    assert_err(
        env.confirm_technical_score(&auditor, tender, bid_q, 88, ev_q),
        BidSealError::TechnicalScoreNotProposed,
    );

    // Issuer proposes blind scores for all 3
    assert_ok(env.propose_technical_score(&issuer, tender, bid_q, 88, ev_q));
    assert_ok(env.propose_technical_score(&issuer, tender, bid_l, 62, ev_l));
    assert_ok(env.propose_technical_score(&issuer, tender, bid_u, 91, ev_u));

    // Auditor mismatch rejected (wrong score or wrong evidence hash)
    assert_err(
        env.confirm_technical_score(&auditor, tender, bid_q, 85, ev_q),
        BidSealError::TechnicalScoreMismatch,
    );
    assert_err(
        env.confirm_technical_score(&auditor, tender, bid_q, 88, ev_l),
        BidSealError::TechnicalScoreMismatch,
    );

    // Issuer cannot confirm its own proposed score without the auditor
    assert_err(
        env.confirm_technical_score(&issuer, tender, bid_u, 91, ev_u),
        BidSealError::UnauthorizedAuditor,
    );

    // Auditor confirms qualified_vendor (88 >= 75) and low_quality_cheap (62 < 75),
    // but does not co-sign the issuer's 91 for unscored_unilateral: one signature never counts.
    assert_ok(env.confirm_technical_score(&auditor, tender, bid_q, 88, ev_q));
    assert_ok(env.confirm_technical_score(&auditor, tender, bid_l, 62, ev_l));

    // A co-signed score is final: the issuer alone cannot reopen it, even before reveal.
    assert_err(
        env.propose_technical_score(&issuer, tender, bid_l, 95, ev_l),
        BidSealError::TechnicalScoreAlreadyConfirmed,
    );

    // Enter Envelope-2 Reveal phase -> technical scoring is now PERMANENTLY LOCKED!
    env.set_clock(START_SLOT + 100, START_TS + 7_200);

    // CRITICAL ANTI-RIGGING CHECK: Issuer sees low_quality_cheap bid $1.1M (friend!) and tries
    // to retroactively inflate score from 62 -> 95, OR auditor tries to confirm unscored_unilateral!
    assert_err(
        env.propose_technical_score(&issuer, tender, bid_l, 95, ev_l),
        BidSealError::CannotScoreAfterRevealStart,
    );
    assert_err(
        env.confirm_technical_score(&auditor, tender, bid_u, 91, ev_u),
        BidSealError::CannotScoreAfterRevealStart,
    );

    // All 3 reveal honestly
    assert_ok(env.reveal_bid(&low_quality_cheap, tender, 1_100_000, pl, sl));
    assert_ok(env.reveal_bid(&unscored_unilateral, tender, 900_000, pu, su));
    assert_ok(env.reveal_bid(&qualified_vendor, tender, 1_500_000, pq, sq));

    // Only a score co-signed BELOW the floor excludes a bid. The issuer's unconfirmed 91 does
    // not count either way, so unscored_unilateral stays eligible (exclusion needs both officials).
    assert!(!env.fetch_bid(&bid_l).meets_tech_score);
    assert!(env.fetch_bid(&bid_u).meets_tech_score);
    assert!(!env.fetch_bid(&bid_u).tech_scored);
    assert!(env.fetch_bid(&bid_q).meets_tech_score);

    env.set_clock(START_SLOT + 200, START_TS + 10_800);
    assert_ok(env.finalize_tender(&qualified_vendor, tender));

    let t = env.fetch_tender(&tender);
    assert!(t.has_winner);
    assert_eq!(t.winner, unscored_unilateral.pubkey());
    assert_eq!(t.winning_amount, 900_000);
    assert_eq!(t.runner_up_amount, 1_500_000);
    assert_eq!(t.revealed_count, 3);
    assert_eq!(t.eligible_revealed_count, 2);

    // All 3 honest revealers reclaim 100% of their bonds (even non-qualifying technical scores!)
    assert_ok(env.claim_bond(&low_quality_cheap, low_quality_cheap.pubkey(), tender));
    assert_ok(env.claim_bond(&unscored_unilateral, unscored_unilateral.pubkey(), tender));
    assert_ok(env.claim_bond(&qualified_vendor, qualified_vendor.pubkey(), tender));
    assert_eq!(env.token_balance(&low_quality_cheap.pubkey()), 50 * USDC);
    assert_eq!(env.token_balance(&unscored_unilateral.pubkey()), 50 * USDC);
    assert_eq!(env.token_balance(&qualified_vendor.pubkey()), 50 * USDC);
}

#[test]
fn bonded_escrow_refunds_honest_bidders_and_slashes_ghost_bidder() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let bond = 50 * USDC;
    let args = sample_args(env.auditor.pubkey(), 3, BidMode::LowestBidWins);
    let (tender, _vault, res) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(res);

    let honest1 = env.new_user(100 * USDC);
    let honest2 = env.new_user(100 * USDC);
    let ghost = env.new_user(100 * USDC);

    let p1 = [1u8; 32];
    let p2 = [2u8; 32];
    let s1 = [10u8; 32];
    let s2 = [20u8; 32];

    let c1 = compute_bid_commitment(&tender, &honest1.pubkey(), 800_000, &p1, &s1);
    let c2 = compute_bid_commitment(&tender, &honest2.pubkey(), 950_000, &p2, &s2);
    let cg = compute_bid_commitment(&tender, &ghost.pubkey(), 500_000, &[3u8; 32], &[30u8; 32]);

    assert_ok(env.commit_bonded_bid(&honest1, tender, c1, [0xB1; 32]).1);
    assert_ok(env.commit_bonded_bid(&honest2, tender, c2, [0xB2; 32]).1);
    let (ghost_bid, gres) = env.commit_bonded_bid(&ghost, tender, cg, [0xB3; 32]);
    assert_ok(gres);

    // Bonds locked in vault
    assert_eq!(env.token_balance(&honest1.pubkey()), 50 * USDC);
    assert_eq!(env.token_balance(&tender), 150 * USDC);

    // Reveal honest1 & honest2; ghost refuses to reveal
    env.set_clock(START_SLOT + 100, START_TS + 7_200);
    assert_ok(env.reveal_bid(&honest1, tender, 800_000, p1, s1));
    assert_ok(env.reveal_bid(&honest2, tender, 950_000, p2, s2));

    // Cannot claim bond before finalization
    assert_err(
        env.claim_bond(&honest1, honest1.pubkey(), tender),
        BidSealError::BondNotClaimable,
    );

    env.set_clock(START_SLOT + 200, START_TS + 10_800);
    assert_ok(env.finalize_tender(&honest2, tender));

    // Honest bidders reclaim 100% of their bonds
    assert_ok(env.claim_bond(&honest1, honest1.pubkey(), tender));
    assert_ok(env.claim_bond(&honest2, honest2.pubkey(), tender));
    assert_eq!(env.token_balance(&honest1.pubkey()), 100 * USDC);
    assert_eq!(env.token_balance(&honest2.pubkey()), 100 * USDC);

    // Double claim rejected
    assert_err(
        env.claim_bond(&honest1, honest1.pubkey(), tender),
        BidSealError::BondAlreadySettled,
    );

    // Ghost bidder CANNOT reclaim their bond
    assert_err(
        env.claim_bond(&ghost, ghost.pubkey(), tender),
        BidSealError::BondNotClaimable,
    );

    // Cannot slash honest revealer
    let h1_bid = bid_pda(&tender, &honest1.pubkey());
    assert_err(
        env.slash_unrevealed_bond(&honest2, tender, h1_bid),
        BidSealError::BidNotUnrevealed,
    );

    // Permissionless slash BURNS the ghost bidder's 50 USDC bond: it is never paid to the
    // issuer (or anyone), so nobody profits from a bid that stays sealed.
    let supply_before = env.mint_supply();
    assert_ok(env.slash_unrevealed_bond(&honest2, tender, ghost_bid));
    assert_eq!(env.token_balance(&issuer.pubkey()), 0);
    assert_eq!(env.token_balance(&honest2.pubkey()), 100 * USDC);
    assert_eq!(env.mint_supply(), supply_before - 50 * USDC);
    assert_eq!(env.token_balance(&tender), 0);
    assert_eq!(env.fetch_bid(&ghost_bid).status, BidStatus::Forfeited);
}

#[test]
fn two_envelope_disqualification_requires_auditor_and_locks_at_reveal() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let auditor = env.auditor.insecure_clone();
    let bond = 25 * USDC;
    let args = sample_args(auditor.pubkey(), 4, BidMode::LowestBidWins);
    let (tender, _vault, res) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(res);

    let bad_tech = env.new_user(50 * USDC);
    let single_targeted = env.new_user(50 * USDC);
    let honest = env.new_user(50 * USDC);

    let c_bad = compute_bid_commitment(&tender, &bad_tech.pubkey(), 200_000, &[1u8; 32], &[11u8; 32]);
    let c_tgt = compute_bid_commitment(&tender, &single_targeted.pubkey(), 300_000, &[2u8; 32], &[22u8; 32]);
    let c_hon = compute_bid_commitment(&tender, &honest.pubkey(), 400_000, &[3u8; 32], &[33u8; 32]);

    let (bid_bad, r1) = env.commit_bonded_bid(&bad_tech, tender, c_bad, [0xC1; 32]);
    let (bid_tgt, r2) = env.commit_bonded_bid(&single_targeted, tender, c_tgt, [0xC2; 32]);
    let (bid_hon, r3) = env.commit_bonded_bid(&honest, tender, c_hon, [0xC3; 32]);
    assert_ok(r1);
    assert_ok(r2);
    assert_ok(r3);

    // Enter Envelope 1 Technical Review window (commit closed, prices still 100% blind!)
    env.set_clock(START_SLOT + 50, START_TS + 4_000);

    let reason = [0xDE; 32];
    let wrong_reason = [0xDF; 32];

    // Auditor cannot confirm before issuer proposes
    assert_err(
        env.confirm_disqualification(&auditor, tender, bid_bad, reason),
        BidSealError::DisqualificationNotProposed,
    );

    // Random user cannot propose
    assert_err(
        env.propose_disqualification(&honest, tender, bid_bad, reason),
        BidSealError::UnauthorizedIssuer,
    );

    // Issuer proposes disqualification for bad_tech AND single_targeted
    assert_ok(env.propose_disqualification(&issuer, tender, bid_bad, reason));
    assert_ok(env.propose_disqualification(&issuer, tender, bid_tgt, reason));

    // Wrong reason hash rejected by auditor check
    assert_err(
        env.confirm_disqualification(&auditor, tender, bid_bad, wrong_reason),
        BidSealError::ReasonHashMismatch,
    );

    // Issuer cannot self-confirm as auditor
    assert_err(
        env.confirm_disqualification(&issuer, tender, bid_bad, reason),
        BidSealError::UnauthorizedAuditor,
    );

    // Auditor confirms ONLY bad_tech (refuses to confirm single_targeted!)
    assert_ok(env.confirm_disqualification(&auditor, tender, bid_bad, reason));
    assert_eq!(env.fetch_bid(&bid_bad).status, BidStatus::Disqualified);
    // bad_tech immediately reclaims bond fairly without waiting for finalization
    assert_ok(env.claim_bond(&bad_tech, bad_tech.pubkey(), tender));
    assert_eq!(env.token_balance(&bad_tech.pubkey()), 50 * USDC);

    // Enter Envelope 2 Reveal phase
    env.set_clock(START_SLOT + 100, START_TS + 7_200);

    // CRITICAL ANTI-RIGGING CHECK: Officer/Auditor CANNOT disqualify once prices can be revealed!
    assert_err(
        env.propose_disqualification(&issuer, tender, bid_hon, reason),
        BidSealError::CannotDisqualifyAfterRevealStart,
    );
    assert_err(
        env.confirm_disqualification(&auditor, tender, bid_tgt, reason),
        BidSealError::CannotDisqualifyAfterRevealStart,
    );

    // bad_tech is blocked from revealing
    assert_err(
        env.reveal_bid(&bad_tech, tender, 200_000, [1u8; 32], [11u8; 32]),
        BidSealError::BidderDisqualified,
    );

    // single_targeted was NEVER confirmed by auditor, so they CAN reveal and WIN fairly!
    assert_ok(env.reveal_bid(&single_targeted, tender, 300_000, [2u8; 32], [22u8; 32]));
    assert_ok(env.reveal_bid(&honest, tender, 400_000, [3u8; 32], [33u8; 32]));

    env.set_clock(START_SLOT + 200, START_TS + 10_800);
    assert_ok(env.finalize_tender(&honest, tender));

    let t = env.fetch_tender(&tender);
    assert_eq!(t.winner, single_targeted.pubkey());
    assert_eq!(t.winning_amount, 300_000);
    assert_eq!(t.disqualified_count, 1);
}

#[test]
fn adversarial_attacks_are_all_rejected_on_chain() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let auditor = env.auditor.insecure_clone();

    // Attack 1: Issuer appoints themselves as auditor
    let mut bad_args = sample_args(issuer.pubkey(), 10, BidMode::LowestBidWins);
    assert_err(
        env.create_tender(&issuer, bad_args.clone()).1,
        BidSealError::AuditorCannotBeIssuer,
    );

    // Attack 1b: Invalid min_technical_score (> 100)
    bad_args.auditor = auditor.pubkey();
    bad_args.min_technical_score = 105;
    assert_err(
        env.create_tender(&issuer, bad_args.clone()).1,
        BidSealError::InvalidTechnicalScore,
    );

    // Create valid tender
    bad_args.min_technical_score = 0;
    let (tender, res) = env.create_tender(&issuer, bad_args);
    assert_ok(res);

    // Attack 2: Insiders (issuer & auditor) try to bid
    let ci = compute_bid_commitment(&tender, &issuer.pubkey(), 500_000, &[1u8; 32], &[1u8; 32]);
    let ca = compute_bid_commitment(&tender, &auditor.pubkey(), 500_000, &[1u8; 32], &[1u8; 32]);
    assert_err(
        env.commit_bid(&issuer, tender, ci, [0x11; 32]).1,
        BidSealError::InsiderCannotBid,
    );
    assert_err(
        env.commit_bid(&auditor, tender, ca, [0x11; 32]).1,
        BidSealError::InsiderCannotBid,
    );

    // Legit bidder commits
    let alice = env.new_user(0);
    let attacker = env.new_user(0);
    let proposal_a = [0xAA; 32];
    let salt_a = [0x55; 32];
    let commit_a = compute_bid_commitment(&tender, &alice.pubkey(), 1_000_000, &proposal_a, &salt_a);
    assert_ok(env.commit_bid(&alice, tender, commit_a, [0xF1; 32]).1);

    // Attack 3: Attacker copies Alice's exact commitment bytes (seal theft)
    assert_ok(env.commit_bid(&attacker, tender, commit_a, [0xF2; 32]).1);

    // Attack 4: Issuer tries to cancel tender after bids arrived
    assert_err(
        env.cancel_tender(&issuer, tender),
        BidSealError::CannotCancelWithBids,
    );

    // Attack 5: Early reveal before reveal_start
    assert_err(
        env.reveal_bid(&alice, tender, 1_000_000, proposal_a, salt_a),
        BidSealError::RevealNotOpen,
    );

    // Attack 6: Late bid right at commit_deadline
    env.set_clock(START_SLOT + 50, START_TS + 3_600);
    let late_user = env.new_user(0);
    let cl = compute_bid_commitment(&tender, &late_user.pubkey(), 500_000, &[9u8; 32], &[9u8; 32]);
    assert_err(
        env.commit_bid(&late_user, tender, cl, [0xF3; 32]).1,
        BidSealError::CommitWindowClosed,
    );

    // Enter Reveal phase
    env.set_clock(START_SLOT + 100, START_TS + 7_200);

    // Attack 7: Alice tries to tamper price by 1 unit (999,999 instead of 1,000,000)
    assert_err(
        env.reveal_bid(&alice, tender, 999_999, proposal_a, salt_a),
        BidSealError::CommitmentMismatch,
    );

    // Attack 8: Alice tries to swap proposal document hash
    assert_err(
        env.reveal_bid(&alice, tender, 1_000_000, [0xBB; 32], salt_a),
        BidSealError::CommitmentMismatch,
    );

    // Attack 9: Attacker who copied Alice's commitment tries to reveal Alice's secrets -> FAILS!
    assert_err(
        env.reveal_bid(&attacker, tender, 1_000_000, proposal_a, salt_a),
        BidSealError::CommitmentMismatch,
    );

    // Alice reveals honestly
    assert_ok(env.reveal_bid(&alice, tender, 1_000_000, proposal_a, salt_a));

    // Attack 10: Double reveal
    assert_err(
        env.reveal_bid(&alice, tender, 1_000_000, proposal_a, salt_a),
        BidSealError::AlreadyRevealed,
    );

    // Attack 11: Finalize early before reveal_deadline
    assert_err(
        env.finalize_tender(&alice, tender),
        BidSealError::RevealStillOpen,
    );

    // Attack 12: Late reveal after reveal_deadline
    env.set_clock(START_SLOT + 200, START_TS + 10_800);
    assert_err(
        env.reveal_bid(&attacker, tender, 1_000_000, proposal_a, salt_a),
        BidSealError::RevealWindowClosed,
    );
}

#[test]
fn out_of_bounds_bid_reveals_honestly_keeps_bond_but_cannot_win() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let bond = 10 * USDC;
    let args = sample_args(env.auditor.pubkey(), 20, BidMode::LowestBidWins); // max_amount = 5_000_000
    let (tender, _vault, res) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(res);

    let over_budget = env.new_user(20 * USDC);
    let p = [7u8; 32];
    let s = [77u8; 32];
    let c = compute_bid_commitment(&tender, &over_budget.pubkey(), 9_000_000, &p, &s);
    let (bid_pda_addr, cres) = env.commit_bonded_bid(&over_budget, tender, c, [0x71; 32]);
    assert_ok(cres);

    env.set_clock(START_SLOT + 100, START_TS + 7_200);
    assert_ok(env.reveal_bid(&over_budget, tender, 9_000_000, p, s));

    let b = env.fetch_bid(&bid_pda_addr);
    assert_eq!(b.status, BidStatus::Revealed);
    assert!(!b.meets_bounds);

    env.set_clock(START_SLOT + 200, START_TS + 10_800);
    assert_ok(env.finalize_tender(&over_budget, tender));

    let t = env.fetch_tender(&tender);
    assert!(!t.has_winner);

    // Honest over-budget bidder still gets 100% of their bond back!
    assert_ok(env.claim_bond(&over_budget, over_budget.pubkey(), tender));
    assert_eq!(env.token_balance(&over_budget.pubkey()), 20 * USDC);
}

#[test]
fn cancel_succeeds_only_when_zero_bids_exist() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let args = sample_args(env.auditor.pubkey(), 30, BidMode::LowestBidWins);
    let (tender, res) = env.create_tender(&issuer, args);
    assert_ok(res);

    assert_ok(env.cancel_tender(&issuer, tender));
    assert_eq!(env.fetch_tender(&tender).status, TenderStatus::Cancelled);

    let bidder = env.new_user(0);
    let c = compute_bid_commitment(&tender, &bidder.pubkey(), 500_000, &[1u8; 32], &[2u8; 32]);
    assert_err(
        env.commit_bid(&bidder, tender, c, [0x99; 32]).1,
        BidSealError::TenderNotActive,
    );
}

#[test]
fn write_deterministic_seal_test_vector_for_typescript_parity() {
    let tender = Pubkey::new_from_array([0x11; 32]);
    let bidder = Pubkey::new_from_array([0x22; 32]);
    let amount: u64 = 4_250_000;
    let proposal_hash = [0x33; 32];
    let salt = [0x44; 32];
    let commitment = compute_bid_commitment(&tender, &bidder, amount, &proposal_hash, &salt);

    let to_hex = |bytes: &[u8]| bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let json = format!(
        "{{\n  \"domain\": \"BIDSEAL_BID_V1\",\n  \"tender\": \"{}\",\n  \"bidder\": \"{}\",\n  \"amount\": \"{}\",\n  \"proposal_hash\": \"{}\",\n  \"salt\": \"{}\",\n  \"commitment\": \"{}\"\n}}\n",
        tender,
        bidder,
        amount,
        to_hex(&proposal_hash),
        to_hex(&salt),
        to_hex(&commitment),
    );

    let vector_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../docs/seal-test-vector.json");
    std::fs::write(&vector_path, json).expect("write seal-test-vector.json");
}
