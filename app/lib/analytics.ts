/**
 * Red-flag heuristics and a JSON audit export for SIMULATOR tenders.
 *
 * - `analyzeBidIntegrity`: five simple BidSeal heuristics, inspired by the detection checklist in the
 *   OECD "Guidelines for Fighting Bid Rigging in Public Procurement" (2009). Thresholds are BidSeal's
 *   own choices, not OECD rules, and a clean result does not prove there was no collusion.
 * - `buildAuditBundle`: a JSON record with OCDS-inspired field names. It is NOT a validated Open
 *   Contracting Data Standard release package. Its SHA-256 covers the tender state only (no export
 *   time), so the same state always gives the same hash.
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
  /** What the heuristic is loosely based on (never an official rule number). */
  inspiredBy: string;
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

/** Runs BidSeal's five deterministic red-flag heuristics on a tender's revealed bids. */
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
      id: "rf-pending",
      code: "SEALED-PENDING",
      severity: "info",
      title: "Prices are still sealed",
      detail: "The red-flag heuristics run once prices are revealed.",
      inspiredBy: "Nothing to check yet",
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
      id: "rf-low-comp",
      code: "RF-COMP-01",
      severity: "warn",
      title: `Low competitive participation (${eligibleBids.length} eligible bid${eligibleBids.length === 1 ? "" : "s"})`,
      detail:
        "Fewer than 3 eligible bids gives weak price competition; check whether the requirements kept suppliers out.",
      inspiredBy: "OECD checklist: fewer bidders than usual",
    });
  }

  // 2. Suspicious #1 to #2 Price Spread (Cover-Bidding Signal)
  if (spreadPct !== null && spreadPct > 20) {
    score -= 20;
    flags.push({
      id: "rf-spread",
      code: "RF-COVER-02",
      severity: "warn",
      title: `Large #1-to-#2 bid spread (${spreadPct}%)`,
      detail:
        "A gap above 20% between the winning and runner-up bids can be a sign of cover bidding (rivals submitting prices meant to lose). BidSeal's 20% threshold is a heuristic.",
      inspiredBy: "OECD checklist: large gap between the winning bid and the others",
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
      id: "rf-cluster",
      code: "RF-CLUST-03",
      severity: "alert",
      title: "Losing bids within 1.5% of each other",
      detail:
        "Two or more losing bids are within 1.5% of each other, which can be a sign of coordinated prices. It can also be normal in a commodity market.",
      inspiredBy: "OECD checklist: identical or very similar prices",
    });
  }

  // 4. Abnormally Low Predatory Bid (> 30% below median in LowestBidWins)
  if (tender.mode === "LowestBidWins" && medianAmount && amounts.length >= 2) {
    const lowest = amounts[0];
    const dropPct = ((medianAmount - lowest) / medianAmount) * 100;
    if (dropPct > 30) {
      score -= 18;
      flags.push({
        id: "rf-low-bid",
        code: "RF-LOW-04",
        severity: "alert",
        title: `Abnormally low bid (${dropPct.toFixed(1)}% below median)`,
        detail:
          "The lowest bid is more than 30% below the median eligible bid (BidSeal's threshold). Ask the supplier to explain the price before award.",
        inspiredBy: "Compare EU Directive 2014/24/EU, Art. 69 (abnormally low tenders)",
      });
    }
  }

  // 5. Ghost / Bid-Suppression Rate (>= 25% of commitments never revealed)
  if (totalCommitted > 0 && ghostCount / totalCommitted >= 0.25) {
    const pct = Math.round((ghostCount / totalCommitted) * 100);
    score -= 15;
    flags.push({
      id: "rf-unrevealed",
      code: "RF-SUPP-05",
      severity: "warn",
      title: `Many sealed bids never revealed (${ghostCount}/${totalCommitted} · ${pct}%)`,
      detail:
        "A high share of unrevealed bids can be a sign of bid suppression, or of one company keeping a 'last look' with several sealed bids. In bonded tenders, the bonds of unrevealed bids are burned.",
      inspiredBy: "OECD checklist: unexpected withdrawals of bids",
    });
  }

  if (flags.length === 0) {
    flags.push({
      id: "rf-clean",
      code: "RF-CLEAN",
      severity: "info",
      title: "None of the 5 heuristics matched",
      detail:
        "This does not prove there was no collusion: cartels can agree prices before bidding and still pass these checks.",
      inspiredBy: "BidSeal heuristics",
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

export interface AuditBundle {
  format: "bidseal-audit-bundle-v1";
  /** Plain statement of what this file is and is not. */
  note: string;
  /** Always "simulator": these records come from the in-browser simulator, not from Solana. */
  source: "simulator";
  /** OCDS-style identifier field; the value uses no registered OCDS prefix. */
  ocid: string;
  /** Latest simulated event time (unix seconds) in this tender's log. */
  simulatedRecordTime: number;
  protocol: "BidSeal";
  /** The program whose rules the simulator mirrors. Nothing in this bundle is on-chain. */
  rulesFromProgramId: string;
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
    techScore: number | null;
    techScoreCoSigned: boolean;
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
  redFlagReport: IntegrityReport;
  eventCount: number;
  events: TenderRecord["auditLog"];
  /** SHA-256 of this JSON without the `bundleSha256` field. */
  bundleSha256: string;
}

/** Builds a deterministic JSON audit record (OCDS-inspired field names) for a simulator tender. */
export function buildAuditBundle(tender: TenderRecord): AuditBundle {
  const report = analyzeBidIntegrity(tender);
  const simulatedRecordTime = tender.auditLog.reduce((max, e) => Math.max(max, e.timestamp), 0);
  const payload = {
    format: "bidseal-audit-bundle-v1" as const,
    note: "Simulator record with OCDS-inspired field names. Not a validated OCDS release package and not read from Solana.",
    source: "simulator" as const,
    ocid: `bidseal-sim-${tender.address.slice(0, 12).toLowerCase()}-${tender.tenderId}`,
    simulatedRecordTime,
    protocol: "BidSeal" as const,
    rulesFromProgramId: BIDSEAL_PROGRAM_ID,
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
      techScore: b.techScored ? (b.techScore ?? null) : null,
      techScoreCoSigned: b.techScored,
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
    redFlagReport: report,
    eventCount: tender.auditLog.length,
    events: tender.auditLog,
  };

  const bundleSha256 = sha256Hex(JSON.stringify(payload));
  return { ...payload, bundleSha256 };
}
