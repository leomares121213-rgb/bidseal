import { describe, expect, it } from "vitest";
import { analyzeBidIntegrity, buildAuditBundle } from "./analytics";
import { sha256Hex } from "./crypto";
import { createInitialStore } from "./engine";

describe("BidSeal red-flag heuristics & OCDS-inspired JSON export (simulator)", () => {
  it("computes the heuristics and flags the unrevealed bid on finalized tender #3", () => {
    const store = createInitialStore();
    const t3 = store.tenders.find((t) => t.id === "3")!;
    const report = analyzeBidIntegrity(t3);

    expect(report.stats.totalCommitted).toBe(4);
    expect(report.stats.eligibleRevealed).toBe(3);
    expect(report.stats.ghostCount).toBe(1);
    // 1/4 (25%) unrevealed triggers RF-SUPP-05
    expect(report.flags.some((f) => f.code === "RF-SUPP-05")).toBe(true);
    // 3,850,000 vs 3,910,000 losing bids are 1.56% apart (just above the 1.5% cluster trigger)
    expect(report.stats.savingsVsCeiling).toBe(1_080_000);
    expect(report.integrityScore).toBeGreaterThanOrEqual(70);
    // Every flag says what it is loosely based on, and none cites an invented OECD section number
    for (const flag of report.flags) {
      expect(flag.inspiredBy.length).toBeGreaterThan(0);
      expect(flag.inspiredBy).not.toMatch(/§/);
    }
  });

  it("flags tight clustering (RF-CLUST-03), a large #1-#2 gap (RF-COVER-02) and a very low bid (RF-LOW-04)", () => {
    const store = createInitialStore();
    const t3 = structuredClone(store.tenders.find((t) => t.id === "3")!);
    // #1 bids 2.0M while #2 and #3 sit at 3.00M and 3.02M (0.67% apart)
    t3.bids[0].revealedAmount = 3_000_000;
    t3.bids[1].revealedAmount = 2_000_000;
    t3.bids[2].revealedAmount = 3_020_000;

    const report = analyzeBidIntegrity(t3);
    expect(report.flags.some((f) => f.code === "RF-COVER-02")).toBe(true);
    expect(report.flags.some((f) => f.code === "RF-CLUST-03")).toBe(true);
    expect(report.flags.some((f) => f.code === "RF-LOW-04")).toBe(true);
    expect(report.riskLevel).toBe("HIGH");
  });

  it("exports a deterministic, honestly labelled JSON record whose SHA-256 covers its contents", () => {
    const store = createInitialStore();
    const t3 = store.tenders.find((t) => t.id === "3")!;
    const bundle = buildAuditBundle(t3);

    expect(bundle.format).toBe("bidseal-audit-bundle-v1");
    expect(bundle.source).toBe("simulator");
    expect(bundle.note).toMatch(/not a validated OCDS release/i);
    expect(bundle.protocol).toBe("BidSeal");
    expect(bundle.award.winningAmount).toBe(3_420_000);
    expect(bundle.bids).toHaveLength(4);
    // No fake transaction signatures in the exported events
    expect(JSON.stringify(bundle.events)).not.toMatch(/txHash/);

    const { bundleSha256, ...rest } = bundle;
    expect(bundleSha256).toBe(sha256Hex(JSON.stringify(rest)));

    // Same tender state -> same hash (no export timestamp inside the hashed payload)
    expect(buildAuditBundle(t3).bundleSha256).toBe(bundleSha256);
  });
});
