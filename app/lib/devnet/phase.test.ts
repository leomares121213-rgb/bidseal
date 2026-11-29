import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { decodeClockUnixTimestamp } from "./clock";
import { validateCreateTenderForm, CREATE_TENDER_DEFAULTS } from "./create";
import { formatAmount, formatUtc } from "./format";
import {
  buildTimeline,
  canCommit,
  canFinalize,
  canReveal,
  canScore,
  formatDuration,
  getDevnetPhase,
  nextDeadline,
} from "./phase";

const schedule = { status: "Active" as const, commitDeadline: 1000, revealStart: 1120, revealDeadline: 2000 };

describe("devnet phases follow the program's boundary checks", () => {
  it("switches phase exactly at each deadline", () => {
    expect(getDevnetPhase(schedule, 999)).toBe("Commit");
    expect(getDevnetPhase(schedule, 1000)).toBe("Review");
    expect(getDevnetPhase(schedule, 1119)).toBe("Review");
    expect(getDevnetPhase(schedule, 1120)).toBe("Reveal");
    expect(getDevnetPhase(schedule, 1999)).toBe("Reveal");
    expect(getDevnetPhase(schedule, 2000)).toBe("Finalizable");
    expect(getDevnetPhase({ ...schedule, status: "Finalized" }, 10)).toBe("Finalized");
    expect(getDevnetPhase({ ...schedule, status: "Cancelled" }, 10)).toBe("Cancelled");
  });

  it("allows each action only in its window", () => {
    expect([canCommit(schedule, 999), canCommit(schedule, 1000)]).toEqual([true, false]);
    expect([canScore(schedule, 1119), canScore(schedule, 1120)]).toEqual([true, false]);
    expect([canReveal(schedule, 1119), canReveal(schedule, 1120), canReveal(schedule, 2000)]).toEqual([false, true, false]);
    expect([canFinalize(schedule, 1999), canFinalize(schedule, 2000)]).toEqual([false, true]);
    expect(canFinalize({ ...schedule, status: "Finalized" }, 5000)).toBe(false);
  });

  it("builds a four-step timeline and the next deadline", () => {
    expect(buildTimeline(schedule, 1050).map((s) => s.state)).toEqual(["done", "current", "upcoming", "upcoming"]);
    expect(buildTimeline({ ...schedule, status: "Finalized" }, 5000).map((s) => s.state)).toEqual([
      "done",
      "done",
      "done",
      "done",
    ]);
    expect(nextDeadline(schedule, 500)).toEqual({ label: "Bidding closes", at: 1000 });
    expect(nextDeadline(schedule, 2500)).toBeNull();
  });

  it("formats durations, amounts and UTC times", () => {
    expect(formatDuration(59)).toBe("0m 59s");
    expect(formatDuration(3_725)).toBe("1h 02m 05s");
    expect(formatDuration(90_061)).toBe("1d 1h 01m");
    expect(formatAmount(18_446_744_073_709_551_615n)).toBe("18,446,744,073,709,551,615");
    expect(formatUtc(Date.UTC(2026, 10, 29, 7, 0, 0) / 1000)).toBe("Sun 29 Nov, 07:00 UTC");
  });

  it("reads unix_timestamp from Clock sysvar data", () => {
    const data = new Uint8Array(40);
    new DataView(data.buffer).setBigInt64(32, 1_764_400_123n, true);
    expect(decodeClockUnixTimestamp(data)).toBe(1_764_400_123);
  });
});

describe("create tender form validation", () => {
  const issuer = Keypair.generate().publicKey;
  const auditor = Keypair.generate().publicKey.toBase58();

  it("builds a records-only schedule from minutes on the chain clock", () => {
    const result = validateCreateTenderForm(
      { ...CREATE_TENDER_DEFAULTS, title: "Office cleaning 2027", requirements: "Weekly cleaning", auditor },
      issuer,
      1_000_000,
      42n,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.params).toMatchObject({
      tenderId: 42n,
      commitDeadline: 1_000_000 + 15 * 60,
      revealStart: 1_000_000 + 17 * 60,
      revealDeadline: 1_000_000 + 32 * 60,
      minAmount: 0n,
      maxAmount: 0n,
      minTechnicalScore: 0,
      currency: "USDC",
    });
    expect(result.params.requirementsHashHex).toHaveLength(64);
  });

  it("keeps every phase at least 60 s long, as the program requires (InvalidWindowLength)", () => {
    const base = { ...CREATE_TENDER_DEFAULTS, title: "t", requirements: "r", auditor };
    // Shortest accepted schedule: 2 min bidding (1 min of slack for the wallet approval), 1 min gap, 1 min reveal.
    const shortest = validateCreateTenderForm(
      { ...base, commitMinutes: "2", reviewMinutes: "1", revealMinutes: "1" },
      issuer,
      5_000,
      1n,
    );
    expect(shortest.ok).toBe(true);
    if (shortest.ok) {
      const { commitDeadline, revealStart, revealDeadline } = shortest.params;
      expect(commitDeadline - 5_000).toBeGreaterThanOrEqual(120);
      expect(revealStart - commitDeadline).toBeGreaterThanOrEqual(60);
      expect(revealDeadline - revealStart).toBeGreaterThanOrEqual(60);
    }
    for (const tooShort of [{ commitMinutes: "1" }, { reviewMinutes: "0" }, { revealMinutes: "0" }]) {
      const result = validateCreateTenderForm({ ...base, ...tooShort }, issuer, 5_000, 1n);
      expect(result.ok, JSON.stringify(tooShort)).toBe(false);
    }
    const tooLong = validateCreateTenderForm({ ...base, revealMinutes: String(60 * 24 * 15) }, issuer, 5_000, 1n);
    expect(tooLong.ok).toBe(false);
  });

  it("requires an auditor that is not the issuer, and sane fields", () => {
    const sameAuditor = validateCreateTenderForm(
      { ...CREATE_TENDER_DEFAULTS, title: "x", requirements: "y", auditor: issuer.toBase58() },
      issuer,
      0,
    );
    expect(sameAuditor.ok).toBe(false);
    if (!sameAuditor.ok) expect(sameAuditor.errors.auditor).toMatch(/different wallet/);

    const bad = validateCreateTenderForm(
      {
        ...CREATE_TENDER_DEFAULTS,
        title: "t".repeat(65),
        currency: "TOOLONGCUR",
        auditor: "not-a-key",
        requirements: "",
        minAmount: "500",
        maxAmount: "100",
        minTechnicalScore: "101",
        commitMinutes: "0",
      },
      issuer,
      0,
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(Object.keys(bad.errors).sort()).toEqual(
        ["auditor", "commitMinutes", "currency", "maxAmount", "minTechnicalScore", "requirements", "title"].sort(),
      );
    }
  });
});
