/**
 * Pure cryptographic commitment, hashing, Vickrey clearing math, and deterministic
 * tie-breaking for BidSeal.
 *
 * Byte-identical to `programs/bidseal/src/crypto.rs`:
 *   Preimage (150 bytes):
 *     "BIDSEAL_BID_V1" (14 bytes ASCII)
 *     || tender_pubkey  (32 bytes raw base58-decoded)
 *     || bidder_pubkey  (32 bytes raw base58-decoded)
 *     || amount         (8 bytes, u64 little-endian)
 *     || proposal_hash  (32 bytes)
 *     || salt           (32 bytes)
 *   commitment = SHA-256(preimage)
 */

import { sha256 } from "@noble/hashes/sha256";
import bs58 from "bs58";

export const BID_COMMIT_DOMAIN = "BIDSEAL_BID_V1";
const DOMAIN_BYTES = new TextEncoder().encode(BID_COMMIT_DOMAIN);

export type BidMode = "LowestBidWins" | "HighestBidWins" | "VickreySecondPrice";

export function bidModeLabel(mode: BidMode): string {
  switch (mode) {
    case "LowestBidWins":
      return "Reverse Procurement · Lowest Bid Wins";
    case "HighestBidWins":
      return "First-Price Sealed Auction · Highest Wins";
    case "VickreySecondPrice":
      return "Vickrey Second-Price Auction · Pays #2 Bid";
  }
}

export function bidModeShort(mode: BidMode): string {
  switch (mode) {
    case "LowestBidWins":
      return "Lowest Bid Wins";
    case "HighestBidWins":
      return "Highest Bid Wins";
    case "VickreySecondPrice":
      return "Vickrey 2nd-Price";
  }
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function hexToBytes(hex: string, expectedLength?: number): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]*$/.test(clean) || clean.length % 2 !== 0) {
    throw new Error("Invalid hex string.");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  if (expectedLength !== undefined && out.length !== expectedLength) {
    throw new Error(`Expected ${expectedLength} bytes, got ${out.length}.`);
  }
  return out;
}

export function pubkeyToBytes(base58Key: string): Uint8Array {
  const decoded = bs58.decode(base58Key.trim());
  if (decoded.length !== 32) {
    throw new Error(`Invalid Solana public key length: expected 32 bytes, got ${decoded.length}.`);
  }
  return decoded;
}

export function u64ToLeBytes(value: bigint): Uint8Array {
  if (value < 0n || value > 0xffff_ffff_ffff_ffffn) {
    throw new Error("Amount must fit in an unsigned 64-bit integer.");
  }
  const out = new Uint8Array(8);
  let v = value;
  for (let i = 0; i < 8; i++) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

export function sha256Bytes(input: string | Uint8Array): Uint8Array {
  const raw = typeof input === "string" ? new TextEncoder().encode(input) : input;
  return sha256(raw);
}

export function sha256Hex(input: string | Uint8Array): string {
  return bytesToHex(sha256Bytes(input));
}

/** Hashes any local file's raw binary bytes entirely client-side (zero server upload). */
export async function hashFileBytes(file: File): Promise<{
  hashHex: string;
  sizeBytes: number;
  name: string;
}> {
  const buf = await file.arrayBuffer();
  const hashHex = sha256Hex(new Uint8Array(buf));
  return { hashHex, sizeBytes: buf.byteLength, name: file.name };
}

export function generateSaltHex(): string {
  const buf = new Uint8Array(32);
  globalThis.crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export interface BidPreimageBreakdown {
  domainHex: string;
  tenderHex: string;
  bidderHex: string;
  amountLeHex: string;
  proposalHashHex: string;
  saltHex: string;
  preimageHex: string;
  preimageBytes: number;
  commitmentHex: string;
}

export function buildBidCommitment(params: {
  tender: string;
  bidder: string;
  amount: bigint;
  proposalHashHex: string;
  saltHex: string;
}): BidPreimageBreakdown {
  const tenderBytes = pubkeyToBytes(params.tender);
  const bidderBytes = pubkeyToBytes(params.bidder);
  const amountLe = u64ToLeBytes(params.amount);
  const proposalBytes = hexToBytes(params.proposalHashHex, 32);
  const saltBytes = hexToBytes(params.saltHex, 32);

  const preimage = new Uint8Array(150);
  preimage.set(DOMAIN_BYTES, 0);
  preimage.set(tenderBytes, 14);
  preimage.set(bidderBytes, 46);
  preimage.set(amountLe, 78);
  preimage.set(proposalBytes, 86);
  preimage.set(saltBytes, 118);

  const commitment = sha256(preimage);

  return {
    domainHex: bytesToHex(DOMAIN_BYTES),
    tenderHex: bytesToHex(tenderBytes),
    bidderHex: bytesToHex(bidderBytes),
    amountLeHex: bytesToHex(amountLe),
    proposalHashHex: bytesToHex(proposalBytes),
    saltHex: bytesToHex(saltBytes),
    preimageHex: bytesToHex(preimage),
    preimageBytes: preimage.length,
    commitmentHex: bytesToHex(commitment),
  };
}

export function computeBidCommitmentHex(params: {
  tender: string;
  bidder: string;
  amount: bigint;
  proposalHashHex: string;
  saltHex: string;
}): string {
  return buildBidCommitment(params).commitmentHex;
}

export function amountMeetsBounds(amount: bigint, minAmount: bigint, maxAmount: bigint): boolean {
  if (minAmount > 0n && amount < minAmount) return false;
  if (maxAmount > 0n && amount > maxAmount) return false;
  return true;
}

export function isBetterAmount(mode: BidMode, candidateAmount: bigint, currentAmount: bigint): boolean {
  return mode === "LowestBidWins" ? candidateAmount < currentAmount : candidateAmount > currentAmount;
}

export function compareBytesLex(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

export function isBetterBid(params: {
  mode: BidMode;
  candidateAmount: bigint;
  candidateSlot: bigint;
  candidateBidder: string;
  hasCurrent: boolean;
  currentAmount: bigint;
  currentSlot: bigint;
  currentBidder: string;
}): boolean {
  if (!params.hasCurrent) return true;

  if (params.candidateAmount !== params.currentAmount) {
    return isBetterAmount(params.mode, params.candidateAmount, params.currentAmount);
  }

  if (params.candidateSlot !== params.currentSlot) {
    return params.candidateSlot < params.currentSlot;
  }

  return compareBytesLex(pubkeyToBytes(params.candidateBidder), pubkeyToBytes(params.currentBidder)) < 0;
}

export function computeClearingAmount(params: {
  mode: BidMode;
  winningAmount: bigint;
  hasRunnerUp: boolean;
  runnerUpAmount: bigint;
  minAmount: bigint;
}): bigint {
  if (params.mode !== "VickreySecondPrice") {
    return params.winningAmount;
  }
  if (params.hasRunnerUp) {
    return params.runnerUpAmount;
  }
  if (params.minAmount > 0n) {
    return params.minAmount;
  }
  return params.winningAmount;
}

export interface SealReceipt {
  version: "bidseal-seal-v1";
  tender: string;
  tenderTitle: string;
  bidder: string;
  bidderLabel?: string;
  amount: string;
  currency: string;
  proposalSummary: string;
  proposalHash: string;
  technicalSummary: string;
  technicalHash: string;
  salt: string;
  commitment: string;
  sealedAtIso: string;
}

export function parseSealReceipt(raw: string): SealReceipt {
  const parsed = JSON.parse(raw) as Partial<SealReceipt>;
  if (
    parsed.version !== "bidseal-seal-v1" ||
    !parsed.tender ||
    !parsed.bidder ||
    !parsed.amount ||
    !parsed.proposalHash ||
    !parsed.salt ||
    !parsed.commitment
  ) {
    throw new Error("Invalid BidSeal seal receipt JSON (expected version bidseal-seal-v1).");
  }
  // Verify mathematical integrity on load
  const expected = computeBidCommitmentHex({
    tender: parsed.tender,
    bidder: parsed.bidder,
    amount: BigInt(parsed.amount),
    proposalHashHex: parsed.proposalHash,
    saltHex: parsed.salt,
  });
  if (expected !== parsed.commitment.toLowerCase()) {
    throw new Error("Receipt self-check failed: commitment hash does not match contents.");
  }
  return parsed as SealReceipt;
}

export function formatMoney(amount: bigint | number, currency: string): string {
  const n = typeof amount === "bigint" ? Number(amount) : amount;
  return `${n.toLocaleString("en-US")} ${currency}`;
}

export function shortKey(key: string, chars = 5): string {
  if (key.length <= chars * 2 + 2) return key;
  return `${key.slice(0, chars)}…${key.slice(-chars)}`;
}
