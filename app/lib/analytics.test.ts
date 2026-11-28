import { describe, expect, it } from "vitest";
import { analyzeBidIntegrity, buildOcdsAuditBundle } from "./analytics";
import { sha256Hex } from "./crypto";
import { createInitialStore } from "./engine";

describe("BidSeal OECD collusion diagnostics & OCDS 1.1.5 audit exporter", () => {
  it("computes integrity analytics and detects ghost suppression + healthy spread on finalized tender #3", () => {
    const store = createInitialStore();
    const t3 = store.tenders.find((t) => t.id === "3")!;
    const report = analyzeBidIntegrity(t3);

    expect(report.stats.totalCommitted).toBe(4);
    expect(report.stats.eligibleRevealed).toBe(3);
    expect(report.stats.ghostCount).toBe(1);
    // 1/4 (25%) ghost rate triggers OECD-SUPP-05
    expect(report.flags.some((f) => f.code === "OECD-SUPP-05")).toBe(true);
    // 3,850,000 vs 3,910,000 losing bids are 1.56% apart (just above 1.5% cluster trigger)
    expect(report.stats.savingsVsCeiling).toBe(1_080_000);
    expect(report.integrityScore).toBeGreaterThanOrEqual(70);
  });

  it("flags tight cover-bid clustering (OECD-CLUST-03) and large #1-#2 spread (OECD-COVER-02)", () => {
    const store = createInitialStore();
    const t3 = structuredClone(store.tenders.find((t) => t.id === "3")!);
    // Rigged scenario: #1 bids 2.0M, while #2 and #3 cluster tightly at 3.00M and 3.02M (+0.67% apart!)
    t3.bids[0].revealedAmount = 3_000_000;
    t3.bids[1].revealedAmount = 2_000_000;
    t3.bids[2].revealedAmount = 3_020_000;

    const report = analyzeBidIntegrity(t3);
    expect(report.flags.some((f) => f.code === "OECD-COVER-02")).toBe(true);
    expect(report.flags.some((f) => f.code === "OECD-CLUST-03")).toBe(true);
    expect(report.flags.some((f) => f.code === "OECD-PRED-04")).toBe(true);
    expect(report.riskLevel).toBe("HIGH");
  });

  it("exports a self-verifying OCDS 1.1.5 audit bundle with matching SHA-256 digest", () => {
    const store = createInitialStore();
    const t3 = store.tenders.find((t) => t.id === "3")!;
    const bundle = buildOcdsAuditBundle(t3);

    expect(bundle.ocdsVersion).toBe("1.1.5");
    expect(bundle.protocol).toBe("BidSeal");
    expect(bundle.award.winningAmount).toBe(3_420_000);
    expect(bundle.bids).toHaveLength(4);

    // Recompute SHA-256 over the payload without bundleSha256 and confirm exact digest match
    const { bundleSha256, ...rest } = bundle;
    expect(bundleSha256).toBe(sha256Hex(JSON.stringify(rest)));
  });
});
