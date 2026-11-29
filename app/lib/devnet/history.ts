/**
 * On-chain history: BidSeal transactions that touched an address (a wallet or a tender),
 * labelled by decoding each instruction's 8-byte discriminator with the IDL.
 *
 * Rate limits (measured on 29 Nov 2026): the public devnet RPC accepts about 10 getTransaction
 * calls per 10 seconds per IP and refuses batched getTransaction calls. So details are read one
 * transaction at a time through a shared pacer, a few per call (the caller polls until nothing
 * is pending), and cached by signature: a confirmed transaction never changes. Actions this app
 * confirms are remembered directly and need no extra call.
 */

import {
  PublicKey,
  type ConfirmedSignatureInfo,
  type Connection,
  type ParsedInstruction,
  type ParsedTransactionWithMeta,
  type PartiallyDecodedInstruction,
  type TransactionInstruction,
} from "@solana/web3.js";
import bs58 from "bs58";
import { DEVNET_PROGRAM_ID } from "./config";
import { decodeDevnetError, type DevnetErrorInfo } from "./errors";
import { flattenIdlAccounts, idlInstruction, instructionLabel, instructionNameFromData } from "./idl";

export interface BidSealAction {
  instruction: string;
  label: string;
  /** Named accounts of the instruction (tender, bidder, signer, issuer, ...). */
  accounts: Record<string, string>;
}

export interface BidSealTxRecord {
  signature: string;
  slot: number;
  blockTime: number | null;
  ok: boolean;
  /** Raw transaction error (JSON) of a failed transaction. */
  errorText?: string;
  /** Plain-language reason a failed transaction was rejected. */
  error?: DevnetErrorInfo;
  feePayer?: string;
  actions: BidSealAction[];
}

export interface BidSealHistory {
  /** BidSeal transactions whose details are known, newest first. */
  records: BidSealTxRecord[];
  /** Transactions not read yet (RPC rate limit); call again to continue. */
  pending: number;
}

/** What is kept per signature: everything except slot and time, which come with the signature list. */
export interface TxDetails {
  actions: BidSealAction[];
  feePayer?: string;
  failed: boolean;
  errorText?: string;
  error?: DevnetErrorInfo;
}

function isPartiallyDecoded(ix: ParsedInstruction | PartiallyDecodedInstruction): ix is PartiallyDecodedInstruction {
  return "data" in ix && typeof (ix as PartiallyDecodedInstruction).data === "string";
}

function actionFromData(data: Uint8Array, keys: PublicKey[]): BidSealAction {
  const name = instructionNameFromData(data);
  if (!name) return { instruction: "unknown", label: "Unknown BidSeal instruction", accounts: {} };
  const accounts: Record<string, string> = {};
  try {
    flattenIdlAccounts(idlInstruction(name).accounts).forEach((account, index) => {
      const key = keys[index];
      if (key) accounts[account.name] = key.toBase58();
    });
  } catch {
    // IDL mismatch: keep the label without account names.
  }
  return { instruction: name, label: instructionLabel(name), accounts };
}

/** Labels the BidSeal instructions inside one parsed transaction. */
export function extractBidSealActions(
  tx: Pick<ParsedTransactionWithMeta, "transaction">,
  programId: PublicKey = DEVNET_PROGRAM_ID,
): BidSealAction[] {
  const actions: BidSealAction[] = [];
  for (const ix of tx.transaction.message.instructions) {
    if (!ix.programId.equals(programId) || !isPartiallyDecoded(ix)) continue;
    let data: Uint8Array;
    try {
      data = bs58.decode(ix.data);
    } catch {
      data = new Uint8Array();
    }
    actions.push(actionFromData(data, ix.accounts));
  }
  return actions;
}

/** Labels the BidSeal instructions this app is about to send (same result as reading them back). */
export function actionsFromInstructions(
  instructions: readonly TransactionInstruction[],
  programId: PublicKey = DEVNET_PROGRAM_ID,
): BidSealAction[] {
  return instructions
    .filter((ix) => ix.programId.equals(programId))
    .map((ix) => actionFromData(Uint8Array.from(ix.data), ix.keys.map((k) => k.pubkey)));
}

export function detailsFromParsedTransaction(
  tx: Pick<ParsedTransactionWithMeta, "transaction" | "meta">,
  programId: PublicKey = DEVNET_PROGRAM_ID,
): TxDetails {
  const actions = extractBidSealActions(tx, programId);
  const txError = tx.meta?.err ?? null;
  return {
    actions,
    feePayer: tx.transaction.message.accountKeys[0]?.pubkey?.toBase58(),
    failed: Boolean(txError),
    errorText: txError ? JSON.stringify(txError) : undefined,
    error: txError
      ? decodeDevnetError(new Error("Transaction failed"), {
          transactionError: txError,
          logs: tx.meta?.logMessages,
          instruction: actions[0]?.instruction,
        })
      : undefined,
  };
}

// ---------------------------------------------------------------------------
// Cache (memory, mirrored to localStorage: details of a confirmed transaction never change)
// ---------------------------------------------------------------------------

const MAX_CACHED = 400;
const detailsCache = new Map<string, TxDetails>();
let storageLoaded = false;

function storageKey(): string {
  return `bidseal:devnet:tx-details:v1:${DEVNET_PROGRAM_ID.toBase58()}`;
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function loadStored(): void {
  if (storageLoaded) return;
  storageLoaded = true;
  try {
    const raw = storage()?.getItem(storageKey());
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, TxDetails>;
    for (const [signature, details] of Object.entries(parsed)) {
      if (details && Array.isArray(details.actions) && !detailsCache.has(signature)) detailsCache.set(signature, details);
    }
  } catch {
    // Corrupt or blocked storage: start empty.
  }
}

function persist(): void {
  while (detailsCache.size > MAX_CACHED) {
    const oldest = detailsCache.keys().next().value;
    if (oldest === undefined) break;
    detailsCache.delete(oldest);
  }
  try {
    storage()?.setItem(storageKey(), JSON.stringify(Object.fromEntries(detailsCache)));
  } catch {
    // Quota or private mode: the memory cache still works.
  }
}

/** Records a transaction this app just confirmed, so histories show it without reading it back. */
export function rememberTransaction(signature: string, details: TxDetails): void {
  loadStored();
  detailsCache.set(signature, details);
  persist();
}

/** For tests. */
export function clearHistoryCache(): void {
  detailsCache.clear();
  storageLoaded = false;
}

// ---------------------------------------------------------------------------
// Paced reads
// ---------------------------------------------------------------------------

/** One getTransaction call per 1.25 s for the whole tab (about 8 per 10 s, under the public limit). */
export const GET_TRANSACTION_GAP_MS = 1_250;
let nextCallAt = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function paced<T>(gapMs: number, call: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const startAt = Math.max(now, nextCallAt);
  nextCallAt = startAt + gapMs;
  if (startAt > now) await sleep(startAt - now);
  return call();
}

function isRateLimited(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err);
  return /429|too many requests/i.test(text);
}

export type SignatureRow = Pick<ConfirmedSignatureInfo, "signature" | "slot" | "blockTime" | "err">;

/** The latest signatures that touched `address`, newest first (one RPC call). */
export async function listSignatures(connection: Connection, address: PublicKey, limit = 20): Promise<SignatureRow[]> {
  return connection.getSignaturesForAddress(address, { limit }, "confirmed");
}

/** Signatures whose details are not known yet. */
export function pendingSignatures(rows: readonly SignatureRow[]): string[] {
  loadStored();
  return rows.map((row) => row.signature).filter((signature) => !detailsCache.has(signature));
}

/**
 * Reads up to `budget` transactions, one call at a time through the shared pacer. Stops at the
 * first rate-limit answer (`rateLimited: true`); other failures stay pending for a later call.
 */
export async function readTransactionDetails(
  connection: Connection,
  signatures: readonly string[],
  options: { budget?: number; gapMs?: number } = {},
): Promise<{ read: number; rateLimited: boolean }> {
  loadStored();
  const { budget = 5, gapMs = GET_TRANSACTION_GAP_MS } = options;
  let read = 0;
  let rateLimited = false;
  for (const signature of signatures) {
    if (read >= budget) break;
    if (detailsCache.has(signature)) continue;
    read += 1;
    try {
      const tx = await paced(gapMs, () =>
        connection.getParsedTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }),
      );
      if (tx) detailsCache.set(signature, detailsFromParsedTransaction(tx));
    } catch (err) {
      if (isRateLimited(err)) {
        rateLimited = true;
        break;
      }
    }
  }
  if (read > 0) persist();
  return { read, rateLimited };
}

export interface HistoryOptions {
  /** Signatures to list (newest first). */
  limit?: number;
  /** Transactions to read in this call at most; the rest are reported as pending. */
  budget?: number;
  /** Minimum gap between getTransaction calls (tests pass 0). */
  gapMs?: number;
}

/**
 * The latest BidSeal transactions involving `address`, newest first: lists the signatures,
 * reads at most `budget` unknown transactions, and reports how many are still `pending`.
 */
export async function fetchBidSealHistory(
  connection: Connection,
  address: PublicKey,
  options: HistoryOptions = {},
): Promise<BidSealHistory> {
  const rows = await listSignatures(connection, address, options.limit ?? 20);
  await readTransactionDetails(connection, pendingSignatures(rows), options);
  return historyFromCache(rows);
}

/** Builds the history from what is already known, without any RPC call. */
export function historyFromCache(signatures: readonly SignatureRow[]): BidSealHistory {
  loadStored();
  const records: BidSealTxRecord[] = [];
  let pending = 0;
  for (const info of signatures) {
    const details = detailsCache.get(info.signature);
    if (!details) {
      pending += 1;
      continue;
    }
    if (details.actions.length === 0) continue;
    const failed = details.failed || Boolean(info.err);
    records.push({
      signature: info.signature,
      slot: info.slot,
      blockTime: info.blockTime ?? null,
      ok: !failed,
      errorText: failed ? (details.errorText ?? JSON.stringify(info.err)) : undefined,
      error: failed ? details.error : undefined,
      feePayer: details.feePayer,
      actions: details.actions,
    });
  }
  return { records, pending };
}
