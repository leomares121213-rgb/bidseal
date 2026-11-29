/** Validation and schedule maths for creating a records-only tender on devnet. */

import type { PublicKey } from "@solana/web3.js";
import type { BidMode } from "@/lib/crypto";
import type { CreateTenderParams } from "./instructions";
import { newTenderId, parsePublicKey } from "./pda";
import { MAX_U64, textHashHex } from "./seal";

export const MAX_TITLE_BYTES = 64;
export const MAX_CURRENCY_BYTES = 8;

/**
 * Window limits in minutes. The program requires every phase (bidding, scoring gap, reveal)
 * to last 60 s to 30 days (`InvalidWindowLength`). Bidding is measured from the moment the
 * create transaction lands, so it needs one extra minute of slack for the Phantom approval.
 */
export const WINDOW_LIMITS = {
  commitMinutes: { min: 2, max: 60 * 24 * 14 },
  reviewMinutes: { min: 1, max: 60 * 24 * 14 },
  revealMinutes: { min: 1, max: 60 * 24 * 14 },
} as const;

function windowHint(min: number): string {
  return `${min} minute${min === 1 ? "" : "s"} to 14 days.`;
}

export interface CreateTenderForm {
  title: string;
  currency: string;
  mode: BidMode;
  auditor: string;
  requirements: string;
  minAmount: string;
  maxAmount: string;
  minTechnicalScore: string;
  commitMinutes: string;
  reviewMinutes: string;
  revealMinutes: string;
}

export const CREATE_TENDER_DEFAULTS: CreateTenderForm = {
  title: "",
  currency: "USDC",
  mode: "LowestBidWins",
  auditor: "",
  requirements: "",
  minAmount: "",
  maxAmount: "",
  minTechnicalScore: "0",
  commitMinutes: "15",
  reviewMinutes: "2",
  revealMinutes: "15",
};

export function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

function parseOptionalAmount(raw: string): bigint | null | "invalid" {
  const clean = raw.replace(/[,\s_]/g, "");
  if (!clean) return null;
  if (!/^\d+$/.test(clean)) return "invalid";
  const value = BigInt(clean);
  return value > MAX_U64 ? "invalid" : value;
}

function parseMinutes(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  return value >= min && value <= max ? value : null;
}

export type CreateValidation =
  | { ok: true; params: CreateTenderParams; requirementsText: string }
  | { ok: false; errors: Partial<Record<keyof CreateTenderForm, string>> };

/**
 * Checks the form the same way the program does (plus friendlier limits) and builds the
 * instruction parameters. `chainNowSec` should be the cluster clock.
 */
export function validateCreateTenderForm(
  form: CreateTenderForm,
  issuer: PublicKey,
  chainNowSec: number,
  tenderId: bigint = newTenderId(),
): CreateValidation {
  const errors: Partial<Record<keyof CreateTenderForm, string>> = {};
  const title = form.title.trim();
  const currency = form.currency.trim();
  const requirements = form.requirements.trim();

  if (!title) errors.title = "Give the tender a title.";
  else if (utf8Length(title) > MAX_TITLE_BYTES) errors.title = `At most ${MAX_TITLE_BYTES} bytes.`;

  if (!currency) errors.currency = "Name the unit bids are in (for example USDC).";
  else if (utf8Length(currency) > MAX_CURRENCY_BYTES) errors.currency = `At most ${MAX_CURRENCY_BYTES} bytes.`;

  if (!requirements) errors.requirements = "Describe what you are buying or selling; its SHA-256 fingerprint is published.";

  const auditor = parsePublicKey(form.auditor);
  if (!form.auditor.trim()) errors.auditor = "An auditor wallet is required. It co-signs technical scores.";
  else if (!auditor) errors.auditor = "Not a valid Solana address.";
  else if (auditor.equals(issuer)) errors.auditor = "The auditor must be a different wallet from yours (the issuer).";

  const minAmount = parseOptionalAmount(form.minAmount);
  const maxAmount = parseOptionalAmount(form.maxAmount);
  if (minAmount === "invalid") errors.minAmount = "Whole numbers only.";
  if (maxAmount === "invalid") errors.maxAmount = "Whole numbers only.";
  if (
    typeof minAmount === "bigint" &&
    typeof maxAmount === "bigint" &&
    minAmount > 0n &&
    maxAmount > 0n &&
    minAmount > maxAmount
  ) {
    errors.maxAmount = "The maximum must be at least the minimum.";
  }

  const minScore = /^\d+$/.test(form.minTechnicalScore.trim()) ? Number(form.minTechnicalScore.trim()) : NaN;
  if (!(minScore >= 0 && minScore <= 100)) errors.minTechnicalScore = "A whole number from 0 to 100.";

  const { commitMinutes: commitLimit, reviewMinutes: reviewLimit, revealMinutes: revealLimit } = WINDOW_LIMITS;
  const commitMinutes = parseMinutes(form.commitMinutes, commitLimit.min, commitLimit.max);
  const reviewMinutes = parseMinutes(form.reviewMinutes, reviewLimit.min, reviewLimit.max);
  const revealMinutes = parseMinutes(form.revealMinutes, revealLimit.min, revealLimit.max);
  if (commitMinutes === null) errors.commitMinutes = windowHint(commitLimit.min);
  if (reviewMinutes === null) errors.reviewMinutes = windowHint(reviewLimit.min);
  if (revealMinutes === null) errors.revealMinutes = windowHint(revealLimit.min);

  if (Object.keys(errors).length > 0 || !auditor || commitMinutes === null || reviewMinutes === null || revealMinutes === null) {
    return { ok: false, errors };
  }

  const commitDeadline = chainNowSec + commitMinutes * 60;
  const revealStart = commitDeadline + reviewMinutes * 60;
  const revealDeadline = revealStart + revealMinutes * 60;

  return {
    ok: true,
    requirementsText: requirements,
    params: {
      tenderId,
      auditor,
      title,
      currency,
      requirementsHashHex: textHashHex(requirements),
      mode: form.mode,
      minAmount: typeof minAmount === "bigint" ? minAmount : 0n,
      maxAmount: typeof maxAmount === "bigint" ? maxAmount : 0n,
      minTechnicalScore: minScore,
      commitDeadline,
      revealStart,
      revealDeadline,
    },
  };
}
