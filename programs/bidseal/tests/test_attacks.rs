//! Regression tests for the attacks found by the pre-deploy security review of 28 Nov 2026
//! (IDs S1-S7; see docs/SPEC.md, "Security model and limits").
//!
//! Each test began as a proof of concept that SUCCEEDED against the unfixed program. It now
//! asserts that the attack is refused. Two problems are disclosed limits rather than fixes
//! (S3 bond-box exit, S4 last-look reveals); their tests pin today's behaviour so that any
//! future change is deliberate. See `docs/SPEC.md`, "Security model and limits".
#![allow(clippy::result_large_err)]

mod common;

use common::*;

/// Reveal-phase and post-deadline clock positions for `sample_args` tenders.
const REVEAL_TS: i64 = START_TS + 7_200;
const FINAL_TS: i64 = START_TS + 10_800;

fn commit_for(env: &mut Env, who: &Keypair, tender: Pubkey, amount: u64, p: [u8; 32], s: [u8; 32], th: [u8; 32]) -> Pubkey {
    let c = compute_bid_commitment(&tender, &who.pubkey(), amount, &p, &s);
    let (bid, r) = env.commit_bid(who, tender, c, th);
    assert_ok(r);
    bid
}

// ---------------------------------------------------------------------------------------------
// S1 (PoC D). Before: with a minimum technical score, ONE official could exclude any bidder.
// The issuer alone voided an auditor-confirmed score 1 s before reveal_start by re-proposing
// it, and either official could exclude a bidder simply by never scoring it.
// Now: a co-signed score is final, and only a score co-signed BELOW the floor excludes a bid.
// Unscored and proposed-but-unconfirmed bids stay eligible.
// ---------------------------------------------------------------------------------------------
#[test]
fn s1_single_official_can_no_longer_exclude_a_bidder() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let auditor = env.auditor.insecure_clone();
    let mut args = sample_args(auditor.pubkey(), 204, BidMode::LowestBidWins);
    args.min_technical_score = 70;
    let (tender, res) = env.create_tender(&issuer, args);
    assert_ok(res);

    let rival = env.new_user(0); // co-signed 95; the issuer later tries to void it
    let friend = env.new_user(0); // co-signed 80; the issuer's favourite
    let unscored = env.new_user(0); // nobody ever scores it
    let half_scored = env.new_user(0); // issuer proposes 10, auditor never confirms
    let below_floor = env.new_user(0); // BOTH officials sign 50 < 70: a legitimate exclusion

    let bid_r = commit_for(&mut env, &rival, tender, 900_000, [1; 32], [2; 32], [0xA1; 32]);
    let bid_f = commit_for(&mut env, &friend, tender, 1_500_000, [3; 32], [4; 32], [0xA2; 32]);
    let bid_u = commit_for(&mut env, &unscored, tender, 800_000, [5; 32], [6; 32], [0xA3; 32]);
    let bid_h = commit_for(&mut env, &half_scored, tender, 850_000, [7; 32], [8; 32], [0xA4; 32]);
    let bid_b = commit_for(&mut env, &below_floor, tender, 700_000, [9; 32], [10; 32], [0xA5; 32]);

    // Blind review window (prices still sealed).
    env.set_clock(START_SLOT + 50, START_TS + 4_000);
    assert_ok(env.propose_technical_score(&issuer, tender, bid_r, 95, [0xE1; 32]));
    assert_ok(env.confirm_technical_score(&auditor, tender, bid_r, 95, [0xE1; 32]));
    assert_ok(env.propose_technical_score(&issuer, tender, bid_f, 80, [0xE2; 32]));
    assert_ok(env.confirm_technical_score(&auditor, tender, bid_f, 80, [0xE2; 32]));
    assert_ok(env.propose_technical_score(&issuer, tender, bid_h, 10, [0xE4; 32]));
    assert_ok(env.propose_technical_score(&issuer, tender, bid_b, 50, [0xE5; 32]));
    assert_ok(env.confirm_technical_score(&auditor, tender, bid_b, 50, [0xE5; 32]));

    // ATTACK: 1 s before reveal_start the issuer ALONE re-proposes the rival. Refused now.
    env.set_clock(START_SLOT + 99, START_TS + 7_199);
    assert_err(
        env.propose_technical_score(&issuer, tender, bid_r, 95, [0xE3; 32]),
        BidSealError::TechnicalScoreAlreadyConfirmed,
    );
    assert_err(
        env.propose_technical_score(&issuer, tender, bid_r, 0, [0xE3; 32]),
        BidSealError::TechnicalScoreAlreadyConfirmed,
    );
    let r = env.fetch_bid(&bid_r);
    assert!(r.tech_scored);
    assert_eq!(r.tech_score, 95);
    assert_eq!(r.tech_score_evidence_hash, [0xE1; 32]);

    env.set_clock(START_SLOT + 100, REVEAL_TS);
    assert_ok(env.reveal_bid(&rival, tender, 900_000, [1; 32], [2; 32]));
    assert_ok(env.reveal_bid(&friend, tender, 1_500_000, [3; 32], [4; 32]));
    assert_ok(env.reveal_bid(&unscored, tender, 800_000, [5; 32], [6; 32]));
    assert_ok(env.reveal_bid(&half_scored, tender, 850_000, [7; 32], [8; 32]));
    assert_ok(env.reveal_bid(&below_floor, tender, 700_000, [9; 32], [10; 32]));

    assert!(env.fetch_bid(&bid_r).meets_tech_score);
    assert!(env.fetch_bid(&bid_f).meets_tech_score);
    assert!(env.fetch_bid(&bid_u).meets_tech_score, "never scored = not excluded");
    assert!(env.fetch_bid(&bid_h).meets_tech_score, "one signature does not count");
    assert!(!env.fetch_bid(&bid_b).meets_tech_score, "two signatures below the floor exclude");

    env.set_clock(START_SLOT + 200, FINAL_TS);
    assert_ok(env.finalize_tender(&friend, tender));
    let t = env.fetch_tender(&tender);
    assert_eq!(t.winner, unscored.pubkey());
    assert_eq!(t.winning_amount, 800_000);
    assert_eq!(t.runner_up_amount, 850_000);
    assert_eq!(t.eligible_revealed_count, 4);
    assert_eq!(t.disqualified_count, 0);
}

// ---------------------------------------------------------------------------------------------
// S2a (PoC A2). Before: only the bidder or the tender's relayer could reveal. A Google
// (managed) bidder cannot sign program calls, so a silent relayer stranded the bid and the
// bond was slashed to the issuer.
// Now: reveal_bid is permissionless. The sealed preimage binds tender + bidder + amount +
// proposal + salt, so anyone holding the receipt opens the bid exactly as committed, and an
// unrevealed bond is burned, never paid to the issuer.
// ---------------------------------------------------------------------------------------------
#[test]
fn s2a_anyone_with_the_receipt_can_reveal_so_a_silent_relayer_cannot_strand_a_bid() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let relayer = env.new_user(0);
    let bond = 500 * USDC;
    let mut args = sample_args(env.auditor.pubkey(), 209, BidMode::LowestBidWins);
    args.relayer = relayer.pubkey();
    let (tender, _vault, res) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(res);

    // Two Google vendors (0 SOL, cannot sign program calls); the relayer sweeps both honestly.
    let vendor = Keypair::new();
    let silent = Keypair::new();
    let (p, s) = ([0x31; 32], [0x32; 32]);
    let c = compute_bid_commitment(&tender, &vendor.pubkey(), 900_000, &p, &s);
    let c_silent = compute_bid_commitment(&tender, &silent.pubkey(), 950_000, &[0x33; 32], &[0x34; 32]);
    for (who, commitment) in [(&vendor, c), (&silent, c_silent)] {
        let bond_box = bond_box_pda(&tender, &who.pubkey());
        env.create_ata(&relayer, &bond_box);
        env.mint_usdc(&bond_box, bond);
        assert_ok(env.sweep_bonded_bid(&relayer, who.pubkey(), tender, commitment, [0x11; 32]).1);
    }
    let supply_before = env.mint_supply();

    // The relayer goes silent. A helper holding the vendor's receipt reveals for it.
    env.set_clock(START_SLOT + 100, REVEAL_TS);
    let helper = env.new_user(0);
    assert_err(
        env.reveal_bid_with_signer(&helper, vendor.pubkey(), tender, 899_999, p, s),
        BidSealError::CommitmentMismatch,
    );
    assert_ok(env.reveal_bid_with_signer(&helper, vendor.pubkey(), tender, 900_000, p, s));
    let b = env.fetch_bid(&bid_pda(&tender, &vendor.pubkey()));
    assert_eq!(b.status, BidStatus::Revealed);
    assert_eq!(b.revealed_amount, 900_000);
    assert_eq!(b.bidder, vendor.pubkey());

    env.set_clock(START_SLOT + 200, FINAL_TS);
    assert_ok(env.finalize_tender(&helper, tender));
    assert_eq!(env.fetch_tender(&tender).winner, vendor.pubkey());

    // The revealed vendor's bond goes back to the vendor only.
    assert_ok(env.claim_bond(&helper, vendor.pubkey(), tender));
    assert_eq!(env.token_balance(&vendor.pubkey()), bond);

    // Nobody revealed the other vendor: its bond is burned, not paid to the issuer.
    let silent_bid = bid_pda(&tender, &silent.pubkey());
    assert_ok(env.slash_unrevealed_bond(&helper, tender, silent_bid));
    assert_eq!(env.token_balance(&issuer.pubkey()), 0);
    assert_eq!(env.token_balance(&relayer.pubkey()), 0);
    assert_eq!(env.token_balance(&tender), 0);
    assert_eq!(env.mint_supply(), supply_before - bond);
}

// ---------------------------------------------------------------------------------------------
// S2 + slash (PoC A). Before: the relayer (here the issuer itself, which nothing forbids) swept
// a Google vendor's real bond under a FORGED commitment; the vendor's genuine preimage could
// never open it, and the permissionless slash paid the bond to the issuer.
// Now: the slashed bond is burned, so the issuer (and everyone else) gains nothing.
// DISCLOSED LIMIT (S2b, not fixed): the relayer still chooses the commitment it records for a
// managed bid, so it can still spoil a Google bid. Binding the bond box to the vendor's own
// commitment is future work; live mode uses self-custody wallets only.
// ---------------------------------------------------------------------------------------------
#[test]
fn s2_forged_managed_commitment_no_longer_pays_the_issuer() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let bond = 500 * USDC;
    let mut args = sample_args(env.auditor.pubkey(), 200, BidMode::LowestBidWins);
    args.relayer = issuer.pubkey();
    let (tender, _vault, res) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(res);

    let vendor = Keypair::new();
    let (p, s) = ([0x71; 32], [0x81; 32]);
    let genuine = compute_bid_commitment(&tender, &vendor.pubkey(), 1_400_000, &p, &s);
    let bond_box = bond_box_pda(&tender, &vendor.pubkey());
    env.create_ata(&issuer, &bond_box);
    env.mint_usdc(&bond_box, bond);
    let supply_before = env.mint_supply();

    // Still possible (disclosed): the relayer records a forged commitment.
    let (bid, r) = env.sweep_bonded_bid(&issuer, vendor.pubkey(), tender, [0xEE; 32], [0x11; 32]);
    assert_ok(r);
    assert_ne!(env.fetch_bid(&bid).commitment, genuine);

    env.set_clock(START_SLOT + 100, REVEAL_TS);
    let anyone = env.new_user(0);
    assert_err(
        env.reveal_bid_with_signer(&anyone, vendor.pubkey(), tender, 1_400_000, p, s),
        BidSealError::CommitmentMismatch,
    );

    // Fixed: the slash burns the bond instead of paying the issuer.
    env.set_clock(START_SLOT + 200, FINAL_TS);
    assert_ok(env.finalize_tender(&anyone, tender));
    assert_ok(env.slash_unrevealed_bond(&anyone, tender, bid));
    assert_eq!(env.token_balance(&issuer.pubkey()), 0);
    assert_eq!(env.token_balance(&anyone.pubkey()), 0);
    assert_eq!(env.token_balance(&tender), 0);
    assert_eq!(env.mint_supply(), supply_before - bond);
    let b = env.fetch_bid(&bid);
    assert_eq!(b.status, BidStatus::Forfeited);
    assert!(b.bond_settled);
    assert_err(
        env.slash_unrevealed_bond(&anyone, tender, bid),
        BidSealError::BidNotUnrevealed,
    );
}

// ---------------------------------------------------------------------------------------------
// Slash + S4 (PoC F). Before: the issuer funded throwaway-key shills in a bonded Vickrey
// auction, opened only the shill just below the winner, and the unopened shills' bonds were
// slashed back to the issuer: the price rose from 100,000 to 149,000 at zero net cost.
// Now: slashed bonds are burned, so each unopened shill costs its whole bond.
// DISCLOSED LIMIT (S4, not fixed): because reveals are optional and one by one, opening a
// shill after seeing other prices still moves the Vickrey price.
// ---------------------------------------------------------------------------------------------
#[test]
fn s4_shill_bids_still_move_a_vickrey_price_but_are_no_longer_free() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let bond = 500 * USDC;
    let mut args = sample_args(env.auditor.pubkey(), 206, BidMode::VickreySecondPrice);
    args.min_amount = 50_000;
    args.max_amount = 0;
    let (tender, _vault, res) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(res);

    let a = env.new_user(bond);
    let b = env.new_user(bond);
    let (pa, sa, pb, sb) = ([1; 32], [2; 32], [3; 32], [4; 32]);
    assert_ok(env.commit_bonded_bid(&a, tender, compute_bid_commitment(&tender, &a.pubkey(), 150_000, &pa, &sa), [0xA1; 32]).1);
    assert_ok(env.commit_bonded_bid(&b, tender, compute_bid_commitment(&tender, &b.pubkey(), 100_000, &pb, &sb), [0xA2; 32]).1);

    let ladder = [120_000u64, 140_000, 149_000];
    let mut shills = Vec::new();
    for (i, amt) in ladder.iter().enumerate() {
        let s = env.new_user(bond); // issuer-funded sock puppet
        let (p, salt) = ([0x50 + i as u8; 32], [0x60 + i as u8; 32]);
        let c = compute_bid_commitment(&tender, &s.pubkey(), *amt, &p, &salt);
        let (bid, r) = env.commit_bonded_bid(&s, tender, c, [0xD0 + i as u8; 32]);
        assert_ok(r);
        shills.push((s, *amt, p, salt, bid));
    }
    let group_before = 3 * bond; // what the issuer gave its shills
    let supply_before = env.mint_supply();

    env.set_clock(START_SLOT + 100, REVEAL_TS);
    assert_ok(env.reveal_bid(&a, tender, 150_000, pa, sa));
    assert_ok(env.reveal_bid(&b, tender, 100_000, pb, sb));
    let (s3, amt3, p3, salt3, _) = &shills[2];
    assert_ok(env.reveal_bid(s3, tender, *amt3, *p3, *salt3));

    env.set_clock(START_SLOT + 200, FINAL_TS);
    assert_ok(env.finalize_tender(&a, tender));
    let t = env.fetch_tender(&tender);
    assert_eq!(t.winner, a.pubkey());
    assert_eq!(t.clearing_amount, 149_000); // disclosed limit: still moved from 100,000

    assert_ok(env.claim_bond(s3, s3.pubkey(), tender));
    for (_, _, _, _, bid) in &shills[..2] {
        assert_ok(env.slash_unrevealed_bond(&a, tender, *bid));
    }
    let group_after = env.token_balance(&issuer.pubkey())
        + shills.iter().map(|(s, ..)| env.token_balance(&s.pubkey())).sum::<u64>();
    assert_eq!(env.token_balance(&issuer.pubkey()), 0);
    assert_eq!(group_before - group_after, 2 * bond, "two unopened shills burn two bonds");
    assert_eq!(env.mint_supply(), supply_before - 2 * bond);
}

// ---------------------------------------------------------------------------------------------
// S7 (PoC H). Before: a 1-second commit window and a 1-second reveal window were accepted for
// a bonded tender: a honeypot where honest bidders could not reveal in time and were slashed.
// Now: each phase (commit, blind review, reveal) must last from 60 s to 30 days.
// ---------------------------------------------------------------------------------------------
#[test]
fn s7_phase_windows_must_last_between_60_seconds_and_30_days() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let auditor = env.auditor.pubkey();
    let bond = 500 * USDC;

    // The original honeypot: 60 s commit, 0 s review, 1 s reveal.
    let mut honeypot = sample_args(auditor, 208, BidMode::LowestBidWins);
    honeypot.commit_deadline = START_TS + 60;
    honeypot.reveal_start = START_TS + 60;
    honeypot.reveal_deadline = START_TS + 61;
    assert_err(env.create_bonded_tender(&issuer, honeypot, bond).2, BidSealError::InvalidWindowLength);

    // (commit, review, reveal) lengths in seconds, measured from "now".
    let windows = |id: u64, commit: i64, review: i64, reveal: i64| {
        let mut a = sample_args(auditor, id, BidMode::LowestBidWins);
        a.commit_deadline = START_TS + commit;
        a.reveal_start = a.commit_deadline + review;
        a.reveal_deadline = a.reveal_start + reveal;
        a
    };
    let min = MIN_PHASE_SECS;
    let max = MAX_PHASE_SECS;
    for (id, (c, r, v)) in [
        (min - 1, min, min),
        (min, min - 1, min),
        (min, min, min - 1),
        (max + 1, min, min),
        (min, max + 1, min),
        (min, min, max + 1),
        (min, 0, min),
    ]
    .into_iter()
    .enumerate()
    {
        assert_err(
            env.create_tender(&issuer, windows(300 + id as u64, c, r, v)).1,
            BidSealError::InvalidWindowLength,
        );
    }

    // Ordering mistakes keep their original error; extreme values do not overflow.
    let mut past = sample_args(auditor, 320, BidMode::LowestBidWins);
    past.commit_deadline = START_TS;
    assert_err(env.create_tender(&issuer, past).1, BidSealError::InvalidSchedule);
    let mut backwards = sample_args(auditor, 321, BidMode::LowestBidWins);
    backwards.reveal_start = backwards.commit_deadline - 1;
    assert_err(env.create_tender(&issuer, backwards).1, BidSealError::InvalidSchedule);
    let mut huge = sample_args(auditor, 322, BidMode::LowestBidWins);
    huge.reveal_deadline = i64::MAX;
    assert_err(env.create_tender(&issuer, huge).1, BidSealError::InvalidWindowLength);
    let mut far = sample_args(auditor, 323, BidMode::LowestBidWins);
    far.commit_deadline = i64::MAX - 10;
    far.reveal_start = i64::MAX - 5;
    far.reveal_deadline = i64::MAX;
    assert_err(env.create_tender(&issuer, far).1, BidSealError::InvalidWindowLength);

    // The exact bounds are accepted.
    assert_ok(env.create_tender(&issuer, windows(330, min, min, min)).1);
    assert_ok(env.create_tender(&issuer, windows(331, max, max, max)).1);
    assert_ok(env.create_bonded_tender(&issuer, windows(332, min, min, min), bond).2);
}

// ---------------------------------------------------------------------------------------------
// S7 (PoC G). Before: anyone could pre-create ATA(tender PDA, mint) for a predictable
// (issuer, tender_id), after which create_bonded_tender (plain `init`) always failed.
// Now: the vault is `init_if_needed` on the canonical ATA, so a pre-created vault is reused
// (Anchor still checks its mint, owner, token program and address).
// ---------------------------------------------------------------------------------------------
#[test]
fn s7_precreated_vault_no_longer_blocks_a_bonded_tender() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let griefer = env.new_user(0);
    let bond = 10 * USDC;
    let predicted = tender_pda(&issuer.pubkey(), 207);
    env.create_ata(&griefer, &predicted);
    env.mint_usdc(&predicted, 7); // the griefer even leaves a few units inside

    let (tender, vault, res) = env.create_bonded_tender(&issuer, sample_args(env.auditor.pubkey(), 207, BidMode::LowestBidWins), bond);
    assert_ok(res);
    assert_eq!(tender, predicted);
    assert_eq!(vault, get_associated_token_address(&tender, &env.mint));

    // The tender works end to end on the reused vault.
    let bidder = env.new_user(bond);
    let (p, s) = ([1; 32], [2; 32]);
    let c = compute_bid_commitment(&tender, &bidder.pubkey(), 900_000, &p, &s);
    assert_ok(env.commit_bonded_bid(&bidder, tender, c, [0xA1; 32]).1);
    env.set_clock(START_SLOT + 100, REVEAL_TS);
    assert_ok(env.reveal_bid(&bidder, tender, 900_000, p, s));
    env.set_clock(START_SLOT + 200, FINAL_TS);
    assert_ok(env.finalize_tender(&bidder, tender));
    assert_ok(env.claim_bond(&bidder, bidder.pubkey(), tender));
    assert_eq!(env.token_balance(&bidder.pubkey()), bond);
    assert_eq!(env.token_balance(&tender), 7);
}

// ---------------------------------------------------------------------------------------------
// S7 (PoC I). Before: create_bonded_tender accepted ANY mint, so an issuer could use its own
// mint with a freeze authority, freeze the vault and hold every bond hostage.
// Now: bonds must use `BOND_MINT` (devnet USDC), and every bonded instruction rejects a mint
// other than the tender's. Residual trust (disclosed): USDC's issuer holds its freeze authority.
// ---------------------------------------------------------------------------------------------
#[test]
fn s7_only_the_supported_bond_mint_is_accepted() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let relayer = env.new_user(0);
    let bond = 500 * USDC;

    // An issuer-made "USDC" with the issuer as mint and freeze authority is refused...
    let issuer_mint = create_mint(&mut env.svm, &issuer, Some(&issuer.pubkey()));
    let (_t, _v, r) = env.create_bonded_tender_with_mint(&issuer, sample_args(env.auditor.pubkey(), 210, BidMode::LowestBidWins), bond, issuer_mint);
    assert_err(r, BidSealError::UnsupportedBondMint);
    // ...and so is any other mint, even one without a freeze authority.
    let foreign = create_mint(&mut env.svm, &env.mint_authority.insecure_clone(), None);
    let (_t, _v, r) = env.create_bonded_tender_with_mint(&issuer, sample_args(env.auditor.pubkey(), 211, BidMode::LowestBidWins), bond, foreign);
    assert_err(r, BidSealError::UnsupportedBondMint);

    // A real tender on BOND_MINT; then try to use the foreign mint in every bonded instruction.
    let mut args = sample_args(env.auditor.pubkey(), 212, BidMode::LowestBidWins);
    args.relayer = relayer.pubkey();
    let (tender, _vault, r) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(r);
    let honest = env.new_user(bond);
    let ghost = env.new_user(bond);
    let (p, s) = ([1; 32], [2; 32]);
    let c_honest = compute_bid_commitment(&tender, &honest.pubkey(), 900_000, &p, &s);
    assert_ok(env.commit_bonded_bid(&honest, tender, c_honest, [0xA1; 32]).1);
    let (ghost_bid, r) = env.commit_bonded_bid(&ghost, tender, [0x77; 32], [0xA2; 32]);
    assert_ok(r);

    let real = env.mint;
    let other = env.new_user(0);
    let google = Keypair::new();
    env.mint = foreign; // helpers now build every account for the foreign mint
    env.mint_usdc(&other.pubkey(), bond);
    env.create_ata(&issuer, &tender);
    let google_box = bond_box_pda(&tender, &google.pubkey());
    env.mint_usdc(&google_box, bond);
    let c_other = compute_bid_commitment(&tender, &other.pubkey(), 800_000, &p, &s);
    let commit_res = env.commit_bonded_bid(&other, tender, c_other, [0xA3; 32]).1;
    let sweep_res = env.sweep_bonded_bid(&relayer, google.pubkey(), tender, [0x55; 32], [0xA4; 32]).1;
    env.mint = real;
    assert_anchor_err(commit_res, anchor_lang::error::ErrorCode::ConstraintHasOne);
    assert_anchor_err(sweep_res, anchor_lang::error::ErrorCode::ConstraintHasOne);

    env.set_clock(START_SLOT + 100, REVEAL_TS);
    assert_ok(env.reveal_bid(&honest, tender, 900_000, p, s));
    env.set_clock(START_SLOT + 200, FINAL_TS);
    assert_ok(env.finalize_tender(&honest, tender));

    env.mint = foreign;
    let claim_res = env.claim_bond(&honest, honest.pubkey(), tender);
    let slash_res = env.slash_unrevealed_bond(&honest, tender, ghost_bid);
    env.mint = real;
    assert_anchor_err(claim_res, anchor_lang::error::ErrorCode::ConstraintHasOne);
    assert_anchor_err(slash_res, anchor_lang::error::ErrorCode::ConstraintHasOne);

    // With the tender's own mint both still work.
    assert_ok(env.claim_bond(&honest, honest.pubkey(), tender));
    assert_ok(env.slash_unrevealed_bond(&honest, tender, ghost_bid));
    assert_eq!(env.token_balance(&honest.pubkey()), bond);
    assert_eq!(env.token_balance(&tender), 0);
}

// ---------------------------------------------------------------------------------------------
// S5 (PoC C). Before: the relayer could create a managed bid at a self-custody (Phantom)
// bidder's bid address first, without that bidder's signature. The bidder could never bid and
// was later marked as a forfeited ghost.
// Now: until the commit deadline, the key's owner replaces a relayer-created (managed) bid with
// its own signed commitment. A bid its owner signed can never be replaced, by anyone.
// ---------------------------------------------------------------------------------------------
#[test]
fn s5_a_squatted_bid_address_is_reclaimed_by_its_owner() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let relayer = env.new_user(0);
    let mut args = sample_args(env.auditor.pubkey(), 203, BidMode::LowestBidWins);
    args.relayer = relayer.pubkey();
    let (tender, res) = env.create_tender(&issuer, args);
    assert_ok(res);

    // The relayer squats the Phantom rival's bid address with junk; the issuer even starts
    // a disqualification against the junk bid.
    let rival = env.new_user(0);
    let (bid, r) = env.commit_managed_bid(&relayer, rival.pubkey(), tender, [0xEE; 32], [0xEE; 32]);
    assert_ok(r);
    assert!(env.fetch_bid(&bid).managed);
    assert_ok(env.propose_disqualification(&issuer, tender, bid, [0xDE; 32]));
    assert_eq!(env.fetch_tender(&tender).commit_count, 1);

    // The rival's own signed commitment replaces the squat.
    env.advance_time(60, 10);
    let (p, s) = ([1; 32], [2; 32]);
    let c = compute_bid_commitment(&tender, &rival.pubkey(), 1_000_000, &p, &s);
    assert_ok(env.commit_bid(&rival, tender, c, [0x22; 32]).1);
    let b = env.fetch_bid(&bid);
    assert!(!b.managed);
    assert_eq!(b.commitment, c);
    assert_eq!(b.technical_hash, [0x22; 32]);
    assert_eq!(b.committed_slot, START_SLOT + 10);
    assert_eq!(b.status, BidStatus::Committed);
    assert!(!b.disqualification_proposed, "proposals about the junk bid are void");
    assert_eq!(env.fetch_tender(&tender).commit_count, 1, "a replacement is not a new bid");

    // Nobody can replace a bid its owner signed: not the relayer, not the owner again.
    assert_code(
        env.commit_managed_bid(&relayer, rival.pubkey(), tender, [0xEF; 32], [0xEF; 32]).1,
        0, // System program: account already in use
        "account already in use",
    );
    assert_err(
        env.commit_bid(&rival, tender, [0x44; 32], [0x44; 32]).1,
        BidSealError::BidAlreadyCommitted,
    );

    env.set_clock(START_SLOT + 100, REVEAL_TS);
    assert_ok(env.reveal_bid(&rival, tender, 1_000_000, p, s));
    env.set_clock(START_SLOT + 200, FINAL_TS);
    assert_ok(env.finalize_tender(&rival, tender));
    assert_eq!(env.fetch_tender(&tender).winner, rival.pubkey());
}

// Bonded variant of S5: the relayer funds the rival's bond box with its own money and sweeps a
// junk bid. The rival replaces it without paying a second bond; after the deadline the
// replacement is closed.
#[test]
fn s5_bonded_squat_is_reclaimed_without_a_second_bond_and_only_before_the_deadline() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let relayer = env.new_user(0);
    let bond = 50 * USDC;
    let mut args = sample_args(env.auditor.pubkey(), 213, BidMode::LowestBidWins);
    args.relayer = relayer.pubkey();
    let (tender, _vault, res) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(res);

    let rival = env.new_user(bond);
    let late = env.new_user(bond);
    for who in [&rival, &late] {
        let bond_box = bond_box_pda(&tender, &who.pubkey());
        env.create_ata(&relayer, &bond_box);
        env.mint_usdc(&bond_box, bond);
        assert_ok(env.sweep_bonded_bid(&relayer, who.pubkey(), tender, [0xEE; 32], [0xEE; 32]).1);
    }
    assert_eq!(env.token_balance(&tender), 2 * bond);

    let (p, s) = ([1; 32], [2; 32]);
    let c = compute_bid_commitment(&tender, &rival.pubkey(), 700_000, &p, &s);
    let (bid, r) = env.commit_bonded_bid(&rival, tender, c, [0x22; 32]);
    assert_ok(r);
    let b = env.fetch_bid(&bid);
    assert!(!b.managed);
    assert_eq!(b.commitment, c);
    assert_eq!(b.bond_locked, bond);
    assert_eq!(env.token_balance(&rival.pubkey()), bond, "no second bond taken");
    assert_eq!(env.token_balance(&tender), 2 * bond);

    // After the commit deadline the squat on `late` can no longer be replaced.
    env.set_clock(START_SLOT + 50, START_TS + 3_600);
    let c_late = compute_bid_commitment(&tender, &late.pubkey(), 650_000, &p, &s);
    assert_err(
        env.commit_bonded_bid(&late, tender, c_late, [0x23; 32]).1,
        BidSealError::CommitWindowClosed,
    );

    env.set_clock(START_SLOT + 100, REVEAL_TS);
    assert_ok(env.reveal_bid(&rival, tender, 700_000, p, s));
    env.set_clock(START_SLOT + 200, FINAL_TS);
    assert_ok(env.finalize_tender(&rival, tender));
    assert_ok(env.claim_bond(&rival, rival.pubkey(), tender));
    assert_eq!(env.token_balance(&rival.pubkey()), 2 * bond);
}

// ---------------------------------------------------------------------------------------------
// S3 (PoC B). DISCLOSED LIMIT, not fixed. Money sent to a bond box that is never swept
// (relayer censorship, overpayment, a cancelled tender, or a box derived from an address that
// is not a real tender) has no exit instruction. A permissionless `reclaim_bond_box` is future
// work; until then nobody should send real USDC to bond boxes (live mode is records-only).
// ---------------------------------------------------------------------------------------------
#[test]
fn s3_unswept_bond_box_funds_have_no_exit_disclosed_limit() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let relayer = env.new_user(0);
    let bond = 500 * USDC;
    let mut args = sample_args(env.auditor.pubkey(), 201, BidMode::LowestBidWins);
    args.relayer = relayer.pubkey();
    let (tender, _vault, res) = env.create_bonded_tender(&issuer, args, bond);
    assert_ok(res);

    // (1) Censored: the vendor pays, the relayer never sweeps.
    let censored = Keypair::new();
    let box_c = bond_box_pda(&tender, &censored.pubkey());
    env.create_ata(&relayer, &box_c);
    env.mint_usdc(&box_c, bond);

    // (2) Overpaid: a retried payment leaves 2x the bond; the sweep takes exactly 1x.
    let overpaid = Keypair::new();
    let box_o = bond_box_pda(&tender, &overpaid.pubkey());
    env.create_ata(&relayer, &box_o);
    env.mint_usdc(&box_o, 2 * bond);
    let c_o = compute_bid_commitment(&tender, &overpaid.pubkey(), 1_000_000, &[1; 32], &[2; 32]);
    assert_ok(env.sweep_bonded_bid(&relayer, overpaid.pubkey(), tender, c_o, [0x11; 32]).1);
    assert_eq!(env.token_balance(&box_o), bond);

    env.set_clock(START_SLOT + 50, START_TS + 3_600);
    let c_c = compute_bid_commitment(&tender, &censored.pubkey(), 900_000, &[3; 32], &[4; 32]);
    assert_err(
        env.sweep_bonded_bid(&relayer, censored.pubkey(), tender, c_c, [0x12; 32]).1,
        BidSealError::CommitWindowClosed,
    );
    env.set_clock(START_SLOT + 100, REVEAL_TS);
    assert_ok(env.reveal_bid_with_signer(&relayer, overpaid.pubkey(), tender, 1_000_000, [1; 32], [2; 32]));
    env.set_clock(START_SLOT + 200, FINAL_TS);
    assert_ok(env.finalize_tender(&relayer, tender));
    assert_ok(env.claim_bond(&relayer, overpaid.pubkey(), tender));
    assert_eq!(env.token_balance(&overpaid.pubkey()), bond); // only 1x comes back
    assert_anchor_err(
        env.claim_bond(&relayer, censored.pubkey(), tender),
        anchor_lang::error::ErrorCode::AccountNotInitialized, // no bid exists
    );
    assert_eq!(env.token_balance(&box_c), bond); // stranded
    assert_eq!(env.token_balance(&box_o), bond); // stranded excess

    // (3) Cancelled tender: the vendor paid before any sweep; the issuer cancels.
    env.set_clock(START_SLOT, START_TS);
    let mut args2 = sample_args(env.auditor.pubkey(), 202, BidMode::LowestBidWins);
    args2.relayer = relayer.pubkey();
    let (tender2, _v2, res2) = env.create_bonded_tender(&issuer, args2, bond);
    assert_ok(res2);
    let early = Keypair::new();
    let box_e = bond_box_pda(&tender2, &early.pubkey());
    env.create_ata(&relayer, &box_e);
    env.mint_usdc(&box_e, bond);
    assert_ok(env.cancel_tender(&issuer, tender2));
    let c_e = compute_bid_commitment(&tender2, &early.pubkey(), 900_000, &[5; 32], &[6; 32]);
    assert_err(
        env.sweep_bonded_bid(&relayer, early.pubkey(), tender2, c_e, [0x13; 32]).1,
        BidSealError::TenderNotActive,
    );
    assert_eq!(env.token_balance(&box_e), bond);

    // (4) A box derived from an address that is not a Tender PDA can never be swept.
    let fake_tender = Keypair::new().pubkey();
    let user = Keypair::new();
    let box_f = bond_box_pda(&fake_tender, &user.pubkey());
    env.create_ata(&relayer, &box_f);
    env.mint_usdc(&box_f, bond);
    assert_anchor_err(
        env.sweep_bonded_bid(&relayer, user.pubkey(), fake_tender, [9; 32], [9; 32]).1,
        anchor_lang::error::ErrorCode::AccountNotInitialized,
    );
    assert_eq!(env.token_balance(&box_f), bond);
}

// ---------------------------------------------------------------------------------------------
// S4 (PoC E). DISCLOSED LIMIT, not fixed. Reveals are optional and one by one, so a company
// that commits several prices from throwaway keys can open only the one that just beats a
// rival's opened price (a "last look"). In a records-only tender this costs nothing; in a
// bonded tender every unopened bid burns its bond. Timelock or MPC reveals are future work.
// ---------------------------------------------------------------------------------------------
#[test]
fn s4_last_look_selective_reveal_disclosed_limit() {
    let mut env = Env::new();
    let issuer = env.issuer.insecure_clone();
    let args = sample_args(env.auditor.pubkey(), 205, BidMode::LowestBidWins);
    let (tender, res) = env.create_tender(&issuer, args);
    assert_ok(res);

    let honest = env.new_user(0);
    let (ph, sh) = ([0x10; 32], [0x20; 32]);
    commit_for(&mut env, &honest, tender, 1_500_000, ph, sh, [0xB0; 32]);

    let ladder = [1_200_000u64, 1_400_000, 1_490_000];
    let mut keys = Vec::new();
    for (i, amt) in ladder.iter().enumerate() {
        let k = env.new_user(0);
        let (p, s) = ([0x30 + i as u8; 32], [0x40 + i as u8; 32]);
        let bid = commit_for(&mut env, &k, tender, *amt, p, s, [0xC0 + i as u8; 32]);
        keys.push((k, *amt, p, s, bid));
    }

    env.set_clock(START_SLOT + 100, REVEAL_TS);
    assert_ok(env.reveal_bid(&honest, tender, 1_500_000, ph, sh));
    let seen = env.fetch_bid(&bid_pda(&tender, &honest.pubkey())).revealed_amount; // public
    let (k, amt, p, s, _) = keys
        .iter()
        .filter(|(_, a, ..)| *a < seen)
        .max_by_key(|(_, a, ..)| *a)
        .unwrap();
    assert_ok(env.reveal_bid(k, tender, *amt, *p, *s));

    env.set_clock(START_SLOT + 200, FINAL_TS);
    assert_ok(env.finalize_tender(&honest, tender));
    let t = env.fetch_tender(&tender);
    assert_eq!(t.winner, k.pubkey());
    assert_eq!(t.winning_amount, 1_490_000); // its lowest sealed price was 1,200,000
    for (_, a, _, _, bid) in &keys {
        if *a != 1_490_000 {
            assert_ok(env.mark_unrevealed(&honest, tender, *bid)); // a status flag, no penalty
            assert_eq!(env.fetch_bid(bid).status, BidStatus::Forfeited);
        }
    }
}
