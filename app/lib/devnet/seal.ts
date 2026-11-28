/**
 * Client-side sealing for devnet bids, using the existing BIDSEAL_BID_V1 commitment
 * (`lib/crypto.ts`, byte-identical to the Rust program):
 *   commitment = SHA-256("BIDSEAL_BID_V1" || tender || bidder || amount u64 LE || proposal_hash || salt)
 *
 * Only the commitment goes on-chain. The receipt (amount + salt + proposal hash) stays in
 * this browser's localStorage and should be downloaded as a file: without it the bid can
 * never be revealed, and nobody (including BidSeal) can recover it.
 */

import {
  buildBidCommitment,
  generateSaltHex,
  parseSealReceipt,
  sha256Hex,
  type SealReceipt,
} from "@/lib/crypto";
import { DEVNET_PROGRAM_ID } from "./config";

export const MAX_U64 = 0xffff_ffff_ffff_ffffn;

export interface DevnetSealReceipt extends SealReceipt {
  cluster: "devnet";
  programId: string;
  /** Signature of the commit transaction, once it is confirmed. */
  commitSignature?: string;
}

export interface SealInput {
  tender: string;
  tenderTitle: string;
  bidder: string;
  amount: bigint;
  currency: string;
  proposalSummary: string;
  /** Hash of an uploaded proposal file; defaults to SHA-256 of `proposalSummary`. */
  proposalHashHex?: string;
  technicalSummary: string;
  /** Hash of an uploaded technical dossier; defaults to SHA-256 of `technicalSummary`. */
  technicalHashHex?: string;
  /** Fresh random 32 bytes by default. Only tests pass a fixed salt. */
  saltHex?: string;
  now?: Date;
}

/** Parses a whole, positive u64 amount typed by a user ("12,500" and "12 500" are accepted). */
export function parseBidAmount(input: string): bigint | null {
  const clean = input.replace(/[,\s_]/g, "");
  if (!/^\d+$/.test(clean)) return null;
  const value = BigInt(clean);
  if (value <= 0n || value > MAX_U64) return null;
  return value;
}

export function textHashHex(text: string): string {
  return sha256Hex(text.trim());
}

export function sealDevnetBid(input: SealInput): DevnetSealReceipt {
  if (input.amount <= 0n || input.amount > MAX_U64) throw new Error("The amount must be a whole number above zero.");
  const proposalSummary = input.proposalSummary.trim();
  const technicalSummary = input.technicalSummary.trim();
  if (!input.proposalHashHex && !proposalSummary) throw new Error("Describe your offer; its fingerprint is sealed with the price.");
  if (!input.technicalHashHex && !technicalSummary) throw new Error("Describe your technical proposal; its fingerprint is published.");

  const proposalHash = (input.proposalHashHex ?? sha256Hex(proposalSummary)).toLowerCase();
  const technicalHash = (input.technicalHashHex ?? sha256Hex(technicalSummary)).toLowerCase();
  const salt = (input.saltHex ?? generateSaltHex()).toLowerCase();

  const breakdown = buildBidCommitment({
    tender: input.tender,
    bidder: input.bidder,
    amount: input.amount,
    proposalHashHex: proposalHash,
    saltHex: salt,
  });

  return {
    version: "bidseal-seal-v1",
    cluster: "devnet",
    programId: DEVNET_PROGRAM_ID.toBase58(),
    tender: input.tender,
    tenderTitle: input.tenderTitle,
    bidder: input.bidder,
    amount: input.amount.toString(),
    currency: input.currency,
    proposalSummary,
    proposalHash,
    technicalSummary,
    technicalHash,
    salt,
    commitment: breakdown.commitmentHex,
    sealedAtIso: (input.now ?? new Date()).toISOString(),
  };
}

/** Parses and self-checks a receipt file (the commitment must match its contents). */
export function parseDevnetReceipt(raw: string): DevnetSealReceipt {
  const base = parseSealReceipt(raw) as SealReceipt & Partial<DevnetSealReceipt>;
  return {
    ...base,
    cluster: "devnet",
    programId: base.programId ?? DEVNET_PROGRAM_ID.toBase58(),
    commitment: base.commitment.toLowerCase(),
    proposalHash: base.proposalHash.toLowerCase(),
    salt: base.salt.toLowerCase(),
    technicalHash: (base.technicalHash ?? "").toLowerCase(),
  };
}

export type ReceiptCheck = "match" | "wrong-tender" | "wrong-bidder" | "wrong-commitment";

export function checkReceiptAgainstBid(
  receipt: Pick<DevnetSealReceipt, "tender" | "bidder" | "commitment">,
  bid: { tender: string; bidder: string; commitmentHex: string },
): ReceiptCheck {
  if (receipt.tender !== bid.tender) return "wrong-tender";
  if (receipt.bidder !== bid.bidder) return "wrong-bidder";
  if (receipt.commitment.toLowerCase() !== bid.commitmentHex.toLowerCase()) return "wrong-commitment";
  return "match";
}

export const RECEIPT_CHECK_TEXT: Record<Exclude<ReceiptCheck, "match">, string> = {
  "wrong-tender": "This receipt belongs to a different tender.",
  "wrong-bidder": "This receipt belongs to a different wallet. Switch Phantom to the account that placed the bid.",
  "wrong-commitment":
    "This receipt does not match the sealed bid on devnet (different amount, proposal or salt). Load the receipt saved when this bid was committed.",
};

// ---------------------------------------------------------------------------
// Storage (localStorage in the browser; any key-value store in tests)
// ---------------------------------------------------------------------------

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const RECEIPT_PREFIX = "bidseal:devnet:receipt:v1";

export function receiptStorageKey(tender: string, bidder: string, programId: string = DEVNET_PROGRAM_ID.toBase58()): string {
  return `${RECEIPT_PREFIX}:${programId}:${tender}:${bidder}`;
}

export function browserStore(): KeyValueStore | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

const MAX_RECEIPTS_PER_BID = 10;

function readReceiptList(store: KeyValueStore, tender: string, bidder: string): DevnetSealReceipt[] {
  const raw = store.getItem(receiptStorageKey(tender, bidder));
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const out: DevnetSealReceipt[] = [];
  for (const item of items) {
    try {
      const receipt = parseDevnetReceipt(JSON.stringify(item));
      if (receipt.tender === tender && receipt.bidder === bidder) out.push(receipt);
    } catch {
      // skip corrupt entries
    }
  }
  return out;
}

/**
 * Stores a receipt next to any earlier attempts for the same tender and wallet (a retried
 * commit must never overwrite the receipt that matches the bid already on-chain).
 * Returns false when the browser refuses storage (private mode, quota); the download still works.
 */
export function saveReceipt(store: KeyValueStore | null, receipt: DevnetSealReceipt): boolean {
  if (!store) return false;
  try {
    const existing = readReceiptList(store, receipt.tender, receipt.bidder).filter(
      (r) => r.commitment !== receipt.commitment,
    );
    const next = [...existing, receipt].slice(-MAX_RECEIPTS_PER_BID);
    store.setItem(receiptStorageKey(receipt.tender, receipt.bidder, receipt.programId), JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

/** All receipts saved in this browser for a tender and wallet, oldest first. */
export function loadReceipts(store: KeyValueStore | null, tender: string, bidder: string): DevnetSealReceipt[] {
  if (!store) return [];
  try {
    return readReceiptList(store, tender, bidder);
  } catch {
    return [];
  }
}

/** The most recent receipt for a tender and wallet, or null. */
export function loadReceipt(store: KeyValueStore | null, tender: string, bidder: string): DevnetSealReceipt | null {
  const all = loadReceipts(store, tender, bidder);
  return all.length > 0 ? all[all.length - 1] : null;
}

/** The saved receipt whose commitment equals the on-chain bid's, if any. */
export function findReceiptForBid(
  store: KeyValueStore | null,
  bid: { tender: string; bidder: string; commitmentHex: string },
): DevnetSealReceipt | null {
  return (
    loadReceipts(store, bid.tender, bid.bidder).find(
      (r) => r.commitment.toLowerCase() === bid.commitmentHex.toLowerCase(),
    ) ?? null
  );
}

export function removeReceipt(store: KeyValueStore | null, tender: string, bidder: string): void {
  try {
    store?.removeItem(receiptStorageKey(tender, bidder));
  } catch {
    // ignore
  }
}

export function receiptFileName(receipt: Pick<DevnetSealReceipt, "tender" | "bidder">): string {
  return `bidseal-devnet-receipt-${receipt.tender.slice(0, 8)}-${receipt.bidder.slice(0, 8)}.json`;
}

export function receiptJson(receipt: DevnetSealReceipt): string {
  return `${JSON.stringify(receipt, null, 2)}\n`;
}

/** Triggers a browser download of the receipt file. */
export function downloadReceipt(receipt: DevnetSealReceipt): void {
  const blob = new Blob([receiptJson(receipt)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = receiptFileName(receipt);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
