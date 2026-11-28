/**
 * Phase helpers derived from on-chain timestamps. They mirror the program's checks:
 *   commit_bid           now <  commit_deadline
 *   scores (propose/confirm) now <  reveal_start
 *   reveal_bid           reveal_start <= now < reveal_deadline
 *   finalize_tender      now >= reveal_deadline (anyone may call it)
 * `nowSec` should be the cluster clock (see `clock.ts`), not the browser clock.
 */

import type { DevnetTender } from "./accounts";

export type DevnetPhase = "Commit" | "Review" | "Reveal" | "Finalizable" | "Finalized" | "Cancelled";

type Schedule = Pick<DevnetTender, "status" | "commitDeadline" | "revealStart" | "revealDeadline">;

export function getDevnetPhase(tender: Schedule, nowSec: number): DevnetPhase {
  if (tender.status === "Finalized") return "Finalized";
  if (tender.status === "Cancelled") return "Cancelled";
  if (nowSec < tender.commitDeadline) return "Commit";
  if (nowSec < tender.revealStart) return "Review";
  if (nowSec < tender.revealDeadline) return "Reveal";
  return "Finalizable";
}

export function canCommit(tender: Schedule, nowSec: number): boolean {
  return tender.status === "Active" && nowSec < tender.commitDeadline;
}

export function canScore(tender: Schedule, nowSec: number): boolean {
  return tender.status === "Active" && nowSec < tender.revealStart;
}

export function canReveal(tender: Schedule, nowSec: number): boolean {
  return tender.status === "Active" && nowSec >= tender.revealStart && nowSec < tender.revealDeadline;
}

export function canFinalize(tender: Schedule, nowSec: number): boolean {
  return tender.status === "Active" && nowSec >= tender.revealDeadline;
}

export const PHASE_LABELS: Record<DevnetPhase, string> = {
  Commit: "Open for sealed bids",
  Review: "Bidding closed · scoring",
  Reveal: "Reveal window",
  Finalizable: "Ready to finalize",
  Finalized: "Finalized",
  Cancelled: "Cancelled",
};

export const PHASE_HINTS: Record<DevnetPhase, string> = {
  Commit: "Bidders publish only a SHA-256 fingerprint of their price. Nobody can read a price yet.",
  Review:
    "No new bids. The issuer and auditor can still propose and co-sign technical scores until the reveal starts.",
  Reveal: "Bidders open their own sealed bids with their receipt. Scores are locked.",
  Finalizable: "The reveal window has closed. Anyone can finalize; the program records the result.",
  Finalized: "The result is recorded on devnet and can no longer change.",
  Cancelled: "The issuer cancelled this tender before any bid arrived.",
};

export interface TimelineStep {
  key: "Commit" | "Review" | "Reveal" | "Finalize";
  title: string;
  /** Unix seconds when this step ends (Finalize: when it becomes possible). */
  endsAt: number;
  state: "done" | "current" | "upcoming";
}

export function buildTimeline(tender: Schedule, nowSec: number): TimelineStep[] {
  const phase = getDevnetPhase(tender, nowSec);
  const order = ["Commit", "Review", "Reveal", "Finalize"] as const;
  const currentIndex =
    phase === "Commit" ? 0 : phase === "Review" ? 1 : phase === "Reveal" ? 2 : phase === "Finalizable" ? 3 : 4;
  const ends = [tender.commitDeadline, tender.revealStart, tender.revealDeadline, tender.revealDeadline];
  const titles = ["Sealed bids", "Technical review", "Reveal", "Finalize"];
  return order.map((key, index) => ({
    key,
    title: titles[index],
    endsAt: ends[index],
    state: index < currentIndex ? "done" : index === currentIndex ? "current" : "upcoming",
  }));
}

/** The next deadline that matters in the current phase, or null when nothing is pending. */
export function nextDeadline(tender: Schedule, nowSec: number): { label: string; at: number } | null {
  switch (getDevnetPhase(tender, nowSec)) {
    case "Commit":
      return { label: "Bidding closes", at: tender.commitDeadline };
    case "Review":
      return { label: "Reveal opens", at: tender.revealStart };
    case "Reveal":
      return { label: "Reveal closes", at: tender.revealDeadline };
    default:
      return null;
  }
}

export function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const d = Math.floor(sec / 86_400);
  const h = Math.floor((sec % 86_400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (d > 0) return `${d}d ${h}h ${pad(m)}m`;
  if (h > 0) return `${h}h ${pad(m)}m ${pad(s)}s`;
  return `${m}m ${pad(s)}s`;
}
