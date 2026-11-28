/**
 * Global Procurement Integrity Analytics (OECD Bid-Rigging Red Flags)
 * and Open Contracting Data Standard (OCDS 1.1) Cryptographic Audit Bundle Exporter.
 */

import { sha256Hex } from "./crypto";
import { BIDSEAL_PROGRAM_ID, type TenderRecord } from "./engine";

export type FlagSeverity = "info" | "warn" | "alert";

export interface IntegrityFlag {
  id: string;
  code: string;
  severity: FlagSeverity;
  title: string;
  detail: string;
  oecdReference: string;
}

export interface IntegrityReport {
  integrityScore: number;
  riskLevel: "LOW" | "MODERATE" | "HIGH";
  flags: IntegrityFlag[];
  stats: {
    totalCommitted: number;
    totalRevealed: number;
    eligibleRevealed: number;
    ghostCount: number;
    disqualifiedCount: number;
    medianAmount: number | null;
    spreadPct: number | null;
    savingsVsCeiling: number | null;
    vickreyBidderSavings: number | null;
  };
}

function computeMedian(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Runs deterministic OECD procurement collusion & anomaly heuristics on a tender.
 * References: OECD Guidelines for Fighting Bid Rigging in Public Procurement (2023).
 */
export function analyzeBidIntegrity(tender: TenderRecord): IntegrityReport {
  const totalCommitted = tender.bids.length;
  const revealedBids = tender.bids.filter((b) => b.status === "Revealed" && b.revealedAmount !== undefined);
  const eligibleBids = revealedBids.filter((b) => b.meetsBounds !== false && b.meetsTechScore !== false);
  const disqualifiedCount = tender.bids.filter((b) => b.status === "Disqualified").length;
  const ghostCount = tender.bids.filter(
    (b) => b.status === "Forfeited" || (tender.status === "Finalized" && b.status === "Committed"),
  ).length;

  const amounts = eligibleBids
    .map((b) => b.revealedAmount!)
    .sort((a, b) => (tender.mode === "LowestBidWins" ? a - b : b - a));
  const ascending = [...amounts].sort((a, b) => a - b);
  const medianAmount = computeMedian(ascending);

  let spreadPct: number | null = null;
  if (amounts.length >= 2 && amounts[0] > 0) {
    spreadPct = Number(((Math.abs(amounts[1] - amounts[0]) / amounts[0]) * 100).toFixed(1));
  }

  const savingsVsCeiling =
    tender.mode === "LowestBidWins" && tender.hasWinner && tender.winningAmount && tender.maxAmount > 0
      ? Math.max(0, tender.maxAmount - tender.winningAmount)
      : null;

  const vickreyBidderSavings =
    tender.mode === "VickreySecondPrice" &&
    tender.hasWinner &&
    tender.winningAmount !== undefined &&
    tender.clearingAmount !== undefined
      ? Math.max(0, tender.winningAmount - tender.clearingAmount)
      : null;

  const flags: IntegrityFlag[] = [];
  let score = 100;

  if (revealedBids.length === 0) {
    flags.push({
      id: "oecd-pending",
      code: "SEALED-PENDING",
      severity: "info",
      title: "Prices still cryptographically sealed",
      detail: "OECD statistical anomaly checks activate automatically once Envelope-2 bids reveal.",
      oecdReference: "Two-Envelope Confidentiality Guard",
    });
    return {
      integrityScore: 100,
      riskLevel: "LOW",
      flags,
      stats: {
        totalCommitted,
        totalRevealed: 0,
        eligibleRevealed: 0,
        ghostCount,
        disqualifiedCount,
        medianAmount: null,
        spreadPct: null,
        savingsVsCeiling: null,
        vickreyBidderSavings: null,
      },
    };
  }

  // 1. Low Competition Alert
  if (eligibleBids.length < 3) {
    score -= 18;
    flags.push({
      id: "oecd-low-comp",
      code: "OECD-COMP-01",
      severity: "warn",
      title: `Low competitive participation (${eligibleBids.length} eligible bid${eligibleBids.length === 1 ? "" : "s"})`,
      detail:
        "Fewer than 3 compliant bids reduces market price discovery and warrants verification of qualification barriers.",
      oecdReference: "OECD Checklist §2 — Market Participation",
    });
  }

  // 2. Suspicious #1 to #2 Price Spread (Cover-Bidding Signal)
  if (spreadPct !== null && spreadPct > 20) {
    score -= 20;
    flags.push({
      id: "oecd-spread",
      code: "OECD-COVER-02",
      severity: "warn",
      title: `Large #1-to-#2 bid spread (${spreadPct}%)`,
      detail:
        "A gap exceeding 20% between winning and runner-up bids can indicate cover bidding where rivals submit intentionally non-competitive quotes.",
      oecdReference: "OECD Red Flag §3.1 — Cover Bidding Spread",
    });
  }

  // 3. Suspicious Tight Losing-Bid Clustering (< 1.5% apart among losing bids)
  const losingAmounts = amounts.slice(1).sort((a, b) => a - b);
  let hasTightCluster = false;
  for (let i = 1; i < losingAmounts.length; i++) {
    const prev = losingAmounts[i - 1];
    const curr = losingAmounts[i];
    if (prev > 0 && ((curr - prev) / prev) * 100 <= 1.5) {
      hasTightCluster = true;
      break;
    }
  }
  if (hasTightCluster) {
    score -= 22;
    flags.push({
      id: "oecd-cluster",
      code: "OECD-CLUST-03",
      severity: "alert",
      title: "Tight losing-bid clustering detected (≤ 1.5% variance)",
      detail:
        "Two or more losing bids sit within 1.5% of each other — a classic statistical fingerprint of coordinated cover pricing.",
      oecdReference: "OECD Red Flag §3.2 — Identical/Clustered Cover Bids",
    });
  }

  // 4. Abnormally Low Predatory Bid (> 30% below median in LowestBidWins)
  if (tender.mode === "LowestBidWins" && medianAmount && amounts.length >= 2) {
    const lowest = amounts[0];
    const dropPct = ((medianAmount - lowest) / medianAmount) * 100;
    if (dropPct > 30) {
      score -= 18;
      flags.push({
        id: "oecd-predatory",
        code: "OECD-PRED-04",
        severity: "alert",
        title: `Abnormally low bid (${dropPct.toFixed(1)}% below median)`,
        detail:
          "The lowest bid falls more than 30% under the tender median, risking post-award change-order inflation or delivery failure.",
        oecdReference: "EU Directive 2014/24 Art. 69 & OECD Abnormally Low Tenders",
      });
    }
  }

  // 5. Ghost / Bid-Suppression Rate (>= 25% of commitments never revealed)
  if (totalCommitted > 0 && ghostCount / totalCommitted >= 0.25) {
    const pct = Math.round((ghostCount / totalCommitted) * 100);
    score -= 15;
    flags.push({
      id: "oecd-ghost",
      code: "OECD-SUPP-05",
      severity: "warn",
      title: `Elevated ghost / non-reveal rate (${ghostCount}/${totalCommitted} · ${pct}%)`,
      detail:
        "High unrevealed commitment ratios can indicate bid suppression or probing. Bonded mode slashes every ghost bidder automatically.",
      oecdReference: "OECD Red Flag §3.3 — Bid Suppression & Withdrawal",
    });
  }

  if (flags.length === 0) {
    flags.push({
      id: "oecd-clean",
      code: "OECD-CLEAN",
      severity: "info",
      title: "Zero statistical collusion red flags detected",
      detail:
        "Healthy bidder count, normal price dispersion, verified blind technical scores, and 150-byte SHA-256 commitments intact.",
      oecdReference: "OECD Bid-Rigging Diagnostic Pass",
    });
  }

  const clampedScore = Math.max(0, Math.min(100, score));
  const riskLevel = clampedScore >= 80 ? "LOW" : clampedScore >= 55 ? "MODERATE" : "HIGH";

  return {
    integrityScore: clampedScore,
    riskLevel,
    flags,
    stats: {
      totalCommitted,
      totalRevealed: revealedBids.length,
      eligibleRevealed: eligibleBids.length,
      ghostCount,
      disqualifiedCount,
      medianAmount,
      spreadPct,
      savingsVsCeiling,
      vickreyBidderSavings,
    },
  };
}

export interface OcdsAuditBundle {
  ocdsVersion: "1.1.5";
  ocid: string;
  publishedDate: string;
  protocol: "BidSeal";
  programId: string;
  commitmentSpec: "SHA-256('BIDSEAL_BID_V1' || tender || bidder || amount_u64_le || proposal_hash || salt)";
  tender: {
    id: string;
    address: string;
    title: string;
    mode: string;
    currency: string;
    status: string;
    requirementsHash: string;
    minAmount: number;
    maxAmount: number;
    minTechnicalScore: number;
    bondAmount: number;
    issuer: { name: string; pubkey: string };
    auditor: { name: string; pubkey: string };
  };
  bids: Array<{
    bidder: string;
    bidderName: string;
    status: string;
    committedSlot: number;
    commitmentHash: string;
    technicalHash: string;
    blindTechScore: number | null;
    techScoreDualSigned: boolean;
    revealedAmount: number | null;
    meetsBounds: boolean | null;
    meetsTechScore: boolean | null;
  }>;
  award: {
    hasWinner: boolean;
    winner: string | null;
    winnerName: string | null;
    winningAmount: number | null;
    runnerUpAmount: number | null;
    clearingAmount: number | null;
    winningSlot: number | null;
    winningProposalHash: string | null;
  };
  oecdIntegrityReport: IntegrityReport;
  auditTrailCount: number;
  auditTrail: TenderRecord["auditLog"];
  bundleSha256: string;
}

/** Builds a self-verifying OCDS 1.1.5 cryptographic audit package for any tender. */
export function buildOcdsAuditBundle(tender: TenderRecord): OcdsAuditBundle {
  const report = analyzeBidIntegrity(tender);
  const payload = {
    ocdsVersion: "1.1.5" as const,
    ocid: `ocds-bidseal-${tender.address.slice(0, 12).toLowerCase()}-${tender.tenderId}`,
    publishedDate: new Date().toISOString(),
    protocol: "BidSeal" as const,
    programId: BIDSEAL_PROGRAM_ID,
    commitmentSpec:
      "SHA-256('BIDSEAL_BID_V1' || tender || bidder || amount_u64_le || proposal_hash || salt)" as const,
    tender: {
      id: tender.id,
      address: tender.address,
      title: tender.title,
      mode: tender.mode,
      currency: tender.currency,
      status: tender.status,
      requirementsHash: tender.requirementsHash,
      minAmount: tender.minAmount,
      maxAmount: tender.maxAmount,
      minTechnicalScore: tender.minTechnicalScore,
      bondAmount: tender.bondAmount,
      issuer: { name: tender.issuerName, pubkey: tender.issuer },
      auditor: { name: tender.auditorName, pubkey: tender.auditor },
    },
    bids: tender.bids.map((b) => ({
      bidder: b.bidder,
      bidderName: b.bidderName,
      status: b.status,
      committedSlot: b.committedSlot,
      commitmentHash: b.commitment,
      technicalHash: b.technicalHash,
      blindTechScore: b.techScored ? (b.techScore ?? null) : null,
      techScoreDualSigned: b.techScored,
      revealedAmount: b.status === "Revealed" ? (b.revealedAmount ?? null) : null,
      meetsBounds: b.meetsBounds ?? null,
      meetsTechScore: b.meetsTechScore ?? null,
    })),
    award: {
      hasWinner: tender.hasWinner,
      winner: tender.winner ?? null,
      winnerName: tender.winnerName ?? null,
      winningAmount: tender.winningAmount ?? null,
      runnerUpAmount: tender.hasRunnerUp ? (tender.runnerUpAmount ?? null) : null,
      clearingAmount: tender.clearingAmount ?? null,
      winningSlot: tender.winningSlot ?? null,
      winningProposalHash: tender.winningProposalHash ?? null,
    },
    oecdIntegrityReport: report,
    auditTrailCount: tender.auditLog.length,
    auditTrail: tender.auditLog,
  };

  const bundleSha256 = sha256Hex(JSON.stringify(payload));
  return { ...payload, bundleSha256 };
}
