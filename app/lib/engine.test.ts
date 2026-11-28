import { describe, expect, it } from "vitest";
import {
  claimBondAction,
  commitBidAction,
  confirmTechnicalScoreAction,
  createInitialStore,
  createTenderAction,
  finalizeTenderAction,
  forfeitOrSlashAction,
  jumpToPhase,
  proposeTechnicalScoreAction,
  revealBidAction,
  runAdversarialCheatSuite,
} from "./engine";
import { computeBidCommitmentHex, sha256Hex } from "./crypto";

describe("BidSeal simulator engine (in-browser model of programs/bidseal)", () => {
  it("refuses all 12 simulated rigging attempts with the program's custom error codes", () => {
    const results = runAdversarialCheatSuite();
    expect(results).toHaveLength(12);
    for (const r of results) {
      expect(r.blocked).toBe(true);
      expect(r.errorCode).toMatch(/^Error 60\d\d:/);
    }
  });

  it("a co-signed score below the 75 floor excludes the lowball bid; scores lock at reveal", () => {
    let store = createInitialStore();
    const auditor = store.actors.find((a) => a.id === "auditor")!;
    const va = store.actors.find((a) => a.id === "vendor_a")!;
    const vb = store.actors.find((a) => a.id === "vendor_b")!;
    const vg = store.actors.find((a) => a.id === "vendor_ghost")!;

    // Tender #1 has minTechnicalScore = 75.
    // Helios (va) is already dual-signed 88/100; Apex Shell (vg) is dual-signed 54/100 (< 75);
    // Nordic (vb) is proposed 91/100 -> Auditor confirms Nordic BEFORE Reveal opens!
    const t1Init = store.tenders.find((t) => t.id === "1")!;
    const vbBid = t1Init.bids.find((b) => b.bidder === vb.pubkey)!;
    store = confirmTechnicalScoreAction(store, {
      tenderId: "1",
      callerPubkey: auditor.pubkey,
      bidderPubkey: vb.pubkey,
      score: 91,
      evidenceHash: vbBid.techScoreEvidenceHash!,
    });

    // Advance to Reveal
    store = jumpToPhase(store, "1", "Reveal");

    // Attempt post-reveal score inflation for Apex Shell -> REJECTED!
    expect(() =>
      proposeTechnicalScoreAction(store, {
        tenderId: "1",
        callerPubkey: store.actors.find((a) => a.id === "issuer")!.pubkey,
        bidderPubkey: vg.pubkey,
        score: 90,
        evidenceText: "Late score bump",
      }),
    ).toThrow(/permanently locked/i);

    // Reveal Helios ($14.8M, 88/100), Nordic ($13.65M, 91/100), and Apex Shell ($9.2M, 54/100!)
    const t1Addr = t1Init.address;
    for (const v of [vg, va, vb]) {
      const r = store.localReceipts[`${t1Addr}:${v.pubkey}`];
      store = revealBidAction(store, {
        tenderId: "1",
        bidderPubkey: v.pubkey,
        amount: Number(r.amount),
        proposalHash: r.proposalHash,
        salt: r.salt,
      });
    }

    store = jumpToPhase(store, "1", "Finalizable");
    store = finalizeTenderAction(store, { tenderId: "1", callerPubkey: store.actors[0].pubkey });

    const finalT1 = store.tenders.find((t) => t.id === "1")!;
    expect(finalT1.status).toBe("Finalized");
    // Apex Shell bid $9.2M (cheapest!) but scored 54/100 (< 75) -> ineligible! Nordic ($13.65M) wins!
    expect(finalT1.winner).toBe(vb.pubkey);
    expect(finalT1.winningAmount).toBe(13_650_000);
    expect(finalT1.runnerUpAmount).toBe(14_800_000);
    expect(finalT1.eligibleRevealedCount).toBe(2);
  });

  it("runs a bonded Vickrey auction: clears at the #2 bid, refunds revealers, burns the unrevealed bond", () => {
    let store = createInitialStore();
    const issuer = store.actors.find((a) => a.id === "issuer")!;
    const auditor = store.actors.find((a) => a.id === "auditor")!;
    const va = store.actors.find((a) => a.id === "vendor_a")!;
    const vb = store.actors.find((a) => a.id === "vendor_b")!;
    const vg = store.actors.find((a) => a.id === "vendor_ghost")!;

    const created = createTenderAction(store, {
      issuerPubkey: issuer.pubkey,
      auditorPubkey: auditor.pubkey,
      title: "Global Carbon Credit Tranche — Vickrey",
      description: "Second-price sealed auction",
      requirementsText: "Verified Gold Standard carbon credits, 100k tonnes.",
      currency: "USDC",
      mode: "VickreySecondPrice",
      minAmount: 50_000,
      maxAmount: 0,
      minTechnicalScore: 0,
      bondAmount: 200,
      commitDurationSec: 3600,
      techReviewDurationSec: 600,
      revealDurationSec: 3600,
    });
    store = created.store;
    const tid = created.tender.id;
    const tAddr = created.tender.address;

    const pA = sha256Hex("Carbon bid A");
    const sA = sha256Hex("Salt A");
    const cA = computeBidCommitmentHex({ tender: tAddr, bidder: va.pubkey, amount: 150_000n, proposalHashHex: pA, saltHex: sA });

    const pB = sha256Hex("Carbon bid B");
    const sB = sha256Hex("Salt B");
    const cB = computeBidCommitmentHex({ tender: tAddr, bidder: vb.pubkey, amount: 120_000n, proposalHashHex: pB, saltHex: sB });

    const pG = sha256Hex("Ghost bid");
    const sG = sha256Hex("Salt G");
    const cG = computeBidCommitmentHex({ tender: tAddr, bidder: vg.pubkey, amount: 250_000n, proposalHashHex: pG, saltHex: sG });

    const vaBefore = store.actors.find((a) => a.id === "vendor_a")!.usdcBalance;
    const issuerBefore = store.actors.find((a) => a.id === "issuer")!.usdcBalance;

    store = commitBidAction(store, { tenderId: tid, bidderPubkey: va.pubkey, commitment: cA, technicalHash: sha256Hex("Tech A"), technicalSummary: "Tech A" });
    store = commitBidAction(store, { tenderId: tid, bidderPubkey: vb.pubkey, commitment: cB, technicalHash: sha256Hex("Tech B"), technicalSummary: "Tech B" });
    store = commitBidAction(store, { tenderId: tid, bidderPubkey: vg.pubkey, commitment: cG, technicalHash: sha256Hex("Tech G"), technicalSummary: "Tech G" });

    store = jumpToPhase(store, tid, "Reveal");
    store = revealBidAction(store, { tenderId: tid, bidderPubkey: va.pubkey, amount: 150_000, proposalHash: pA, salt: sA });
    store = revealBidAction(store, { tenderId: tid, bidderPubkey: vb.pubkey, amount: 120_000, proposalHash: pB, salt: sB });

    store = jumpToPhase(store, tid, "Finalizable");
    store = finalizeTenderAction(store, { tenderId: tid, callerPubkey: auditor.pubkey });

    const done = store.tenders.find((t) => t.id === tid)!;
    expect(done.winner).toBe(va.pubkey);
    expect(done.winningAmount).toBe(150_000);
    expect(done.runnerUpAmount).toBe(120_000);
    expect(done.clearingAmount).toBe(120_000); // Vickrey second price!

    // Revealers reclaim their 200 USDC; the unrevealed bond is burned (the program no longer pays it to the issuer)
    store = claimBondAction(store, { tenderId: tid, bidderPubkey: va.pubkey });
    store = claimBondAction(store, { tenderId: tid, bidderPubkey: vb.pubkey });
    store = forfeitOrSlashAction(store, { tenderId: tid, callerPubkey: auditor.pubkey, bidderPubkey: vg.pubkey });

    expect(store.actors.find((a) => a.id === "vendor_a")!.usdcBalance).toBe(vaBefore);
    expect(store.actors.find((a) => a.id === "issuer")!.usdcBalance).toBe(issuerBefore);
    expect(store.tenders.find((t) => t.id === tid)!.vaultBalance).toBe(0);
  });
});
