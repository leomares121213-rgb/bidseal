import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GlobalError from "../app/global-error";
import { parseSealReceipt, sha256Hex } from "./crypto";
import {
  canJumpToPhase,
  claimTestUsdcAction,
  commitBidAction,
  createInitialStore,
  createTenderAction,
  describeEngineError,
  isValidStoreShape,
  jumpToPhase,
  proposeTechnicalScoreAction,
  revealBidAction,
  runAdversarialCheatSuite,
  runEngineAction,
  seededPubkey,
  type BidSealStore,
} from "./engine";

const APP_ROOT = path.resolve(__dirname, "..");

function snapshot(store: BidSealStore): string {
  return JSON.stringify(store);
}

describe("simulator error path (B3: refused actions must not crash the page)", () => {
  it("returns a refusal instead of throwing, and leaves the store untouched", () => {
    const store = createInitialStore();
    const before = snapshot(store);
    const issuer = store.actors.find((a) => a.id === "issuer")!;

    const outcome = runEngineAction(store, (prev) =>
      commitBidAction(prev, {
        tenderId: "2",
        bidderPubkey: issuer.pubkey,
        commitment: sha256Hex("insider"),
        technicalHash: sha256Hex("insider-tech"),
        technicalSummary: "Insider bid",
      }),
    );

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error.code).toBe(6010);
    expect(outcome.error.name).toBe("InsiderCannotBid");
    expect(outcome.error.title).toBe("Refused: InsiderCannotBid (error 6010)");
    expect(outcome.error.matchesProgramError).toBe(true);
    expect(snapshot(store)).toBe(before);
  });

  it("/new with Auditor = Issuer: refusal 6002, no tender created, so there is no id to navigate to", () => {
    const store = createInitialStore();
    const issuer = store.actors.find((a) => a.id === "issuer")!;
    const tendersBefore = store.tenders.length;

    const outcome = runEngineAction<string>(store, (prev) => {
      const res = createTenderAction(prev, {
        issuerPubkey: issuer.pubkey,
        auditorPubkey: issuer.pubkey,
        title: "Self-audited tender",
        description: "",
        requirementsText: "Scope",
        currency: "USD",
        mode: "LowestBidWins",
        minAmount: 0,
        maxAmount: 0,
        minTechnicalScore: 0,
        bondAmount: 0,
        commitDurationSec: 3600,
        techReviewDurationSec: 1800,
        revealDurationSec: 3600,
      });
      return { store: res.store, value: res.tender.id };
    });

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error.code).toBe(6002);
    expect(outcome.error.name).toBe("AuditorCannotBeIssuer");
    expect(store.tenders).toHaveLength(tendersBefore);
  });

  it("returns the new store and value on success", () => {
    const store = createInitialStore();
    const issuer = store.actors.find((a) => a.id === "issuer")!;
    const auditor = store.actors.find((a) => a.id === "auditor")!;

    const outcome = runEngineAction<string>(store, (prev) => {
      const res = createTenderAction(prev, {
        issuerPubkey: issuer.pubkey,
        auditorPubkey: auditor.pubkey,
        title: "Valid tender",
        description: "",
        requirementsText: "Scope",
        currency: "USD",
        mode: "LowestBidWins",
        minAmount: 0,
        maxAmount: 0,
        minTechnicalScore: 0,
        bondAmount: 0,
        commitDurationSec: 3600,
        techReviewDurationSec: 1800,
        revealDurationSec: 3600,
      });
      return { store: res.store, value: res.tender.id };
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value).toBe("4");
    expect(outcome.store.tenders.find((t) => t.id === "4")?.title).toBe("Valid tender");
    expect(store.tenders.find((t) => t.id === "4")).toBeUndefined();
  });

  it("turns unexpected errors (e.g. a corrupt receipt file) into a readable failure", () => {
    const store = createInitialStore();
    const outcome = runEngineAction(store, (prev) => {
      const r = parseSealReceipt("{not json");
      return revealBidAction(prev, {
        tenderId: "1",
        bidderPubkey: r.bidder,
        amount: Number(r.amount),
        proposalHash: r.proposalHash,
        salt: r.salt,
      });
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error.code).toBeNull();
    expect(outcome.error.title).toBe("Action failed");
    expect(outcome.error.message.length).toBeGreaterThan(0);

    expect(describeEngineError("plain string").message).toBe("plain string");
  });

  it("duplicate bids: BidAlreadyCommitted like the program; the relayer path is a simulator-only check", () => {
    const store = createInitialStore();
    const va = store.actors.find((a) => a.id === "vendor_a")!;
    const again = (managed: boolean) =>
      runEngineAction(store, (prev) =>
        commitBidAction(prev, {
          tenderId: "2",
          bidderPubkey: va.pubkey,
          commitment: sha256Hex("second bid"),
          technicalHash: sha256Hex("second tech"),
          technicalSummary: "Second bid from the same bidder",
          managed,
          bondBoxSwept: true,
        }),
      );

    const selfCustody = again(false);
    expect(selfCustody.ok).toBe(false);
    if (!selfCustody.ok) {
      expect(selfCustody.error.code).toBe(6045);
      expect(selfCustody.error.name).toBe("BidAlreadyCommitted");
      expect(selfCustody.error.matchesProgramError).toBe(true);
    }

    const relayer = again(true);
    expect(relayer.ok).toBe(false);
    if (!relayer.ok) {
      expect(relayer.error.code).toBe(6099);
      expect(relayer.error.matchesProgramError).toBe(false);
    }
  });
});

describe("simulator fidelity fixes", () => {
  it("A4: the simulator clock only moves forward", () => {
    const store = createInitialStore(); // tender 1 is in technical review
    expect(canJumpToPhase(store, "1", "Commit")).toBe(false);
    expect(canJumpToPhase(store, "1", "TechnicalReview")).toBe(false);
    expect(canJumpToPhase(store, "1", "Reveal")).toBe(true);
    expect(canJumpToPhase(store, "3", "Reveal")).toBe(false); // finalized

    const back = runEngineAction(store, (prev) => jumpToPhase(prev, "1", "Commit"));
    expect(back.ok).toBe(false);
    if (!back.ok) {
      expect(back.error.name).toBe("ClockOnlyMovesForward");
      expect(back.error.matchesProgramError).toBe(false);
    }

    const forward = jumpToPhase(store, "1", "Reveal");
    expect(forward.nowSec).toBeGreaterThan(store.nowSec);
    // Bidding on tender 2 is still open, and can never be reopened once closed
    const closed = jumpToPhase(forward, "2", "Reveal");
    expect(canJumpToPhase(closed, "2", "Commit")).toBe(false);
  });

  it("S2a: anyone holding the receipt can reveal (like the program), but only exactly as sealed", () => {
    let store = createInitialStore();
    const va = store.actors.find((a) => a.id === "vendor_a")!;
    store = jumpToPhase(store, "1", "Reveal");
    const t1 = store.tenders.find((t) => t.id === "1")!;
    const receipt = store.localReceipts[`${t1.address}:${va.pubkey}`];
    const reveal = (amount: number) =>
      runEngineAction(store, (prev) =>
        revealBidAction(prev, {
          tenderId: "1",
          bidderPubkey: va.pubkey,
          amount,
          proposalHash: receipt.proposalHash,
          salt: receipt.salt,
        }),
      );

    const changed = reveal(Number(receipt.amount) - 1);
    expect(changed.ok).toBe(false);
    if (!changed.ok) expect(changed.error.name).toBe("CommitmentMismatch");
    expect(reveal(Number(receipt.amount)).ok).toBe(true);
  });

  it("S1: a co-signed score is final, and only a co-signed score below the floor excludes a bid", () => {
    let store = createInitialStore();
    const issuer = store.actors.find((a) => a.id === "issuer")!;
    const va = store.actors.find((a) => a.id === "vendor_a")!; // co-signed 88
    const vc = store.actors.find((a) => a.id === "vendor_c")!; // never scored
    const vg = store.actors.find((a) => a.id === "vendor_ghost")!; // co-signed 54 (< 75)

    const rescore = runEngineAction(store, (prev) =>
      proposeTechnicalScoreAction(prev, {
        tenderId: "1",
        callerPubkey: issuer.pubkey,
        bidderPubkey: va.pubkey,
        score: 40,
        evidenceText: "void the auditor's signature",
      }),
    );
    expect(rescore.ok).toBe(false);
    if (!rescore.ok) expect(rescore.error.name).toBe("TechnicalScoreAlreadyConfirmed");

    store = jumpToPhase(store, "1", "Reveal");
    const t1 = store.tenders.find((t) => t.id === "1")!;
    for (const v of [vc, vg]) {
      const r = store.localReceipts[`${t1.address}:${v.pubkey}`];
      store = revealBidAction(store, {
        tenderId: "1",
        bidderPubkey: v.pubkey,
        amount: Number(r.amount),
        proposalHash: r.proposalHash,
        salt: r.salt,
      });
    }
    const bids = store.tenders.find((t) => t.id === "1")!.bids;
    expect(bids.find((b) => b.bidder === vc.pubkey)!.meetsTechScore).toBe(true);
    expect(bids.find((b) => b.bidder === vg.pubkey)!.meetsTechScore).toBe(false);
  });

  it("S7: every phase must last 60 seconds to 30 days", () => {
    const store = createInitialStore();
    const issuer = store.actors.find((a) => a.id === "issuer")!;
    const auditor = store.actors.find((a) => a.id === "auditor")!;
    const outcome = runEngineAction(store, (prev) =>
      createTenderAction(prev, {
        issuerPubkey: issuer.pubkey,
        auditorPubkey: auditor.pubkey,
        title: "No review window",
        description: "",
        requirementsText: "Scope",
        currency: "USD",
        mode: "LowestBidWins",
        minAmount: 0,
        maxAmount: 0,
        minTechnicalScore: 0,
        bondAmount: 0,
        commitDurationSec: 3600,
        techReviewDurationSec: 0,
        revealDurationSec: 3600,
      }).store,
    );
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.name).toBe("InvalidWindowLength");
  });

  it("S5: the key's owner replaces a relayer-created bid before the deadline, without a second bond", () => {
    let store = createInitialStore();
    const owner = seededPubkey("squatted-owner");
    store = claimTestUsdcAction(store, { pubkey: owner, amount: 1_500 });
    store = commitBidAction(store, {
      tenderId: "2",
      bidderPubkey: owner,
      commitment: sha256Hex("relayer junk"),
      technicalHash: sha256Hex("relayer tech"),
      technicalSummary: "Created by the relayer",
      managed: true,
      bondBoxSwept: true,
    });
    const balanceAfterSquat = store.actors.find((a) => a.pubkey === owner)!.usdcBalance;
    store = commitBidAction(store, {
      tenderId: "2",
      bidderPubkey: owner,
      commitment: sha256Hex("owner's own seal"),
      technicalHash: sha256Hex("owner tech"),
      technicalSummary: "Signed by the owner",
    });
    const bid = store.tenders.find((t) => t.id === "2")!.bids.find((b) => b.bidder === owner)!;
    expect(bid.managed).toBe(false);
    expect(bid.commitment).toBe(sha256Hex("owner's own seal"));
    expect(store.actors.find((a) => a.pubkey === owner)!.usdcBalance).toBe(balanceAfterSquat);
  });

  it("has no fake transaction hashes and no overclaiming words in the seeded simulator data", () => {
    const store = createInitialStore();
    const json = JSON.stringify(store);
    expect(json).not.toMatch(/txHash/);
    expect(json).not.toMatch(/Nobel/i);
    expect(json).not.toMatch(/on-chain/i);
    expect(json).not.toMatch(/QCBS/);
  });

  it("rejects saved state with the old shape or corrupt data", () => {
    expect(isValidStoreShape(createInitialStore())).toBe(true);
    expect(isValidStoreShape(null)).toBe(false);
    expect(isValidStoreShape({ tenders: [], actors: [] })).toBe(false);
    expect(isValidStoreShape({ ...createInitialStore(), tenders: [{ id: 1 }] })).toBe(false);
  });

  it("the attack page runs in the simulator and names the Rust test for each refusal it can", () => {
    const results = runAdversarialCheatSuite();
    expect(results).toHaveLength(12);
    expect(results.every((r) => r.blocked)).toBe(true);
    const withTest = results.filter((r) => r.programTest !== null);
    expect(withTest.length).toBe(12);
    // Every named Rust test really exists and asserts this error (the claim on the page must stay true)
    for (const r of withTest) {
      expect(r.programTest!.file).toMatch(/^programs\/bidseal\/tests\/test_[a-z_]+\.rs$/);
      const rust = readFileSync(path.resolve(APP_ROOT, "..", r.programTest!.file), "utf8");
      const start = rust.indexOf(`fn ${r.programTest!.test}(`);
      expect(start).toBeGreaterThan(-1);
      const nextFn = rust.indexOf("\nfn ", start + 1);
      const body = rust.slice(start, nextFn === -1 ? undefined : nextFn);
      const errorName = r.errorCode.split(": ")[1];
      expect(body).toContain(`BidSealError::${errorName}`);
    }
  });
});

describe("error boundaries and call sites", () => {
  it("global-error renders its own document for non-Error thrown values", () => {
    const html = renderToStaticMarkup(createElement(GlobalError, { error: "boom", retry: () => {} }));
    expect(html).toContain("<html");
    expect(html).toContain("BidSeal hit an unexpected error");
    expect(html).toContain("boom");
    expect(html).toContain("Reset simulator data");
  });

  it("no page or component runs a throwing engine action inside updateStore", () => {
    // Actions that cannot throw may still use updateStore; everything else must go through runAction.
    const nonThrowing = new Set(["ensureUserActorAction", "claimTestUsdcAction"]);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(full);
      }
    };
    walk(path.join(APP_ROOT, "app"));
    walk(path.join(APP_ROOT, "components"));
    files.push(path.join(APP_ROOT, "lib", "session.tsx"));

    const offenders: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      let at = src.indexOf("updateStore(");
      while (at !== -1) {
        // Look at the callback body (expression or block) that follows this call.
        const body = src.slice(at, at + 700);
        for (const match of body.matchAll(/\b(\w+Action|jumpToPhase)\(/g)) {
          if (!nonThrowing.has(match[1])) offenders.push(`${path.relative(APP_ROOT, file)}: ${match[1]}`);
        }
        at = src.indexOf("updateStore(", at + 1);
      }
    }
    expect(offenders).toEqual([]);
  });
});
