/**
 * Typed fetch and decode of BidSeal `Tender` and `Bid` accounts on devnet.
 * Decoding goes through the IDL (Anchor Borsh coder); field names follow the Rust structs.
 */

import { PublicKey, type Connection, type GetProgramAccountsFilter } from "@solana/web3.js";
import bs58 from "bs58";
import type { BidMode } from "@/lib/crypto";
import { DEVNET_PROGRAM_ID } from "./config";
import { accountDiscriminator, decodeAccountData, hex32 } from "./idl";
import { findBidPda } from "./pda";

export type TenderStatus = "Active" | "Finalized" | "Cancelled";
export type BidStatus = "Committed" | "Disqualified" | "Revealed" | "Forfeited";

export interface DevnetTender {
  address: string;
  tenderId: bigint;
  issuer: string;
  auditor: string;
  /** Relayer for Google (Pollar) bids, or null when disabled. */
  relayer: string | null;
  mode: BidMode;
  requirementsHashHex: string;
  minAmount: bigint;
  maxAmount: bigint;
  minTechnicalScore: number;
  bondMint: string | null;
  bondAmount: bigint;
  /** True when no deposit is required (bond_amount = 0): nothing but records moves. */
  recordsOnly: boolean;
  commitDeadline: number;
  revealStart: number;
  revealDeadline: number;
  status: TenderStatus;
  commitCount: number;
  disqualifiedCount: number;
  revealedCount: number;
  eligibleRevealedCount: number;
  hasWinner: boolean;
  winner: string | null;
  winningAmount: bigint;
  winningSlot: bigint;
  winningProposalHashHex: string;
  hasRunnerUp: boolean;
  runnerUpAmount: bigint;
  clearingAmount: bigint;
  title: string;
  currency: string;
}

export interface DevnetBid {
  address: string;
  tender: string;
  bidder: string;
  /** True for Google (relayer) bids; false for self-custody wallets such as Phantom. */
  managed: boolean;
  commitmentHex: string;
  technicalHashHex: string;
  committedAt: number;
  committedSlot: bigint;
  status: BidStatus;
  disqualificationProposed: boolean;
  proposedTechScore: number;
  techScoreProposed: boolean;
  techScoreEvidenceHashHex: string;
  techScore: number;
  techScored: boolean;
  revealedAmount: bigint;
  revealedProposalHashHex: string;
  revealedAt: number;
  meetsBounds: boolean;
  meetsTechScore: boolean;
  bondLocked: bigint;
  bondSettled: boolean;
}

/** Byte offsets used for getProgramAccounts filters (8-byte discriminator first). */
export const TENDER_ISSUER_OFFSET = 8 + 8; // discriminator + tender_id
export const BID_TENDER_OFFSET = 8; // discriminator
export const BID_BIDDER_OFFSET = 8 + 32; // discriminator + tender

type Raw = Record<string, unknown>;

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
  throw new Error(`Cannot decode field "${field}" as an integer.`);
}

function toNum(value: unknown, field: string): number {
  return Number(toBigInt(value, field));
}

function toKey(value: unknown, field: string): string {
  if (value instanceof PublicKey) return value.toBase58();
  throw new Error(`Cannot decode field "${field}" as a public key.`);
}

function optionalKey(value: unknown, field: string): string | null {
  const key = toKey(value, field);
  return key === PublicKey.default.toBase58() ? null : key;
}

function variant(value: unknown, field: string): string {
  if (typeof value === "string") return value;
  throw new Error(`Cannot decode enum field "${field}".`);
}

function toBool(value: unknown): boolean {
  return value === true;
}

function hashField(value: unknown): string {
  return value instanceof Uint8Array ? hex32(value) : "";
}

export function decodeTender(address: string, data: Uint8Array): DevnetTender {
  const raw: Raw = decodeAccountData("Tender", data);
  const bondAmount = toBigInt(raw.bond_amount, "bond_amount");
  return {
    address,
    tenderId: toBigInt(raw.tender_id, "tender_id"),
    issuer: toKey(raw.issuer, "issuer"),
    auditor: toKey(raw.auditor, "auditor"),
    relayer: optionalKey(raw.relayer, "relayer"),
    mode: variant(raw.mode, "mode") as BidMode,
    requirementsHashHex: hashField(raw.requirements_hash),
    minAmount: toBigInt(raw.min_amount, "min_amount"),
    maxAmount: toBigInt(raw.max_amount, "max_amount"),
    minTechnicalScore: toNum(raw.min_technical_score, "min_technical_score"),
    bondMint: optionalKey(raw.bond_mint, "bond_mint"),
    bondAmount,
    recordsOnly: bondAmount === 0n,
    commitDeadline: toNum(raw.commit_deadline, "commit_deadline"),
    revealStart: toNum(raw.reveal_start, "reveal_start"),
    revealDeadline: toNum(raw.reveal_deadline, "reveal_deadline"),
    status: variant(raw.status, "status") as TenderStatus,
    commitCount: toNum(raw.commit_count, "commit_count"),
    disqualifiedCount: toNum(raw.disqualified_count, "disqualified_count"),
    revealedCount: toNum(raw.revealed_count, "revealed_count"),
    eligibleRevealedCount: toNum(raw.eligible_revealed_count, "eligible_revealed_count"),
    hasWinner: toBool(raw.has_winner),
    winner: toBool(raw.has_winner) ? toKey(raw.winner, "winner") : null,
    winningAmount: toBigInt(raw.winning_amount, "winning_amount"),
    winningSlot: toBigInt(raw.winning_slot, "winning_slot"),
    winningProposalHashHex: hashField(raw.winning_proposal_hash),
    hasRunnerUp: toBool(raw.has_runner_up),
    runnerUpAmount: toBigInt(raw.runner_up_amount, "runner_up_amount"),
    clearingAmount: toBigInt(raw.clearing_amount, "clearing_amount"),
    title: String(raw.title ?? ""),
    currency: String(raw.currency ?? ""),
  };
}

export function decodeBid(address: string, data: Uint8Array): DevnetBid {
  const raw: Raw = decodeAccountData("Bid", data);
  return {
    address,
    tender: toKey(raw.tender, "tender"),
    bidder: toKey(raw.bidder, "bidder"),
    managed: toBool(raw.managed),
    commitmentHex: hashField(raw.commitment),
    technicalHashHex: hashField(raw.technical_hash),
    committedAt: toNum(raw.committed_at, "committed_at"),
    committedSlot: toBigInt(raw.committed_slot, "committed_slot"),
    status: variant(raw.status, "status") as BidStatus,
    disqualificationProposed: toBool(raw.disqualification_proposed),
    proposedTechScore: toNum(raw.proposed_tech_score, "proposed_tech_score"),
    techScoreProposed: toBool(raw.tech_score_proposed),
    techScoreEvidenceHashHex: hashField(raw.tech_score_evidence_hash),
    techScore: toNum(raw.tech_score, "tech_score"),
    techScored: toBool(raw.tech_scored),
    revealedAmount: toBigInt(raw.revealed_amount, "revealed_amount"),
    revealedProposalHashHex: hashField(raw.revealed_proposal_hash),
    revealedAt: toNum(raw.revealed_at, "revealed_at"),
    meetsBounds: toBool(raw.meets_bounds),
    meetsTechScore: toBool(raw.meets_tech_score),
    bondLocked: toBigInt(raw.bond_locked, "bond_locked"),
    bondSettled: toBool(raw.bond_settled),
  };
}

function discriminatorFilter(name: "Tender" | "Bid"): GetProgramAccountsFilter {
  return { memcmp: { offset: 0, bytes: bs58.encode(accountDiscriminator(name)) } };
}

function keyFilter(offset: number, key: PublicKey): GetProgramAccountsFilter {
  return { memcmp: { offset, bytes: key.toBase58() } };
}

/** Decodes many accounts, skipping (and counting) any that no longer match the IDL. */
function decodeMany<T>(
  entries: ReadonlyArray<{ pubkey: PublicKey; account: { data: Uint8Array } }>,
  decode: (address: string, data: Uint8Array) => T,
): T[] {
  const out: T[] = [];
  for (const { pubkey, account } of entries) {
    try {
      out.push(decode(pubkey.toBase58(), account.data));
    } catch {
      // An account written by an older program version; skip it rather than break the page.
    }
  }
  return out;
}

export async function fetchTender(connection: Connection, address: PublicKey): Promise<DevnetTender | null> {
  const info = await connection.getAccountInfo(address, "confirmed");
  if (!info || !info.owner.equals(DEVNET_PROGRAM_ID)) return null;
  return decodeTender(address.toBase58(), info.data);
}

export async function fetchAllTenders(connection: Connection): Promise<DevnetTender[]> {
  const entries = await connection.getProgramAccounts(DEVNET_PROGRAM_ID, {
    commitment: "confirmed",
    filters: [discriminatorFilter("Tender")],
  });
  return decodeMany(entries, decodeTender);
}

export async function fetchTendersByIssuer(connection: Connection, issuer: PublicKey): Promise<DevnetTender[]> {
  const entries = await connection.getProgramAccounts(DEVNET_PROGRAM_ID, {
    commitment: "confirmed",
    filters: [discriminatorFilter("Tender"), keyFilter(TENDER_ISSUER_OFFSET, issuer)],
  });
  return decodeMany(entries, decodeTender);
}

export async function fetchBidsForTender(connection: Connection, tender: PublicKey): Promise<DevnetBid[]> {
  const entries = await connection.getProgramAccounts(DEVNET_PROGRAM_ID, {
    commitment: "confirmed",
    filters: [discriminatorFilter("Bid"), keyFilter(BID_TENDER_OFFSET, tender)],
  });
  return decodeMany(entries, decodeBid).sort((a, b) =>
    a.committedSlot === b.committedSlot ? a.bidder.localeCompare(b.bidder) : a.committedSlot < b.committedSlot ? -1 : 1,
  );
}

export async function fetchBidsByBidder(connection: Connection, bidder: PublicKey): Promise<DevnetBid[]> {
  const entries = await connection.getProgramAccounts(DEVNET_PROGRAM_ID, {
    commitment: "confirmed",
    filters: [discriminatorFilter("Bid"), keyFilter(BID_BIDDER_OFFSET, bidder)],
  });
  return decodeMany(entries, decodeBid);
}

export async function fetchBid(
  connection: Connection,
  tender: PublicKey,
  bidder: PublicKey,
): Promise<DevnetBid | null> {
  const address = findBidPda(tender, bidder);
  const info = await connection.getAccountInfo(address, "confirmed");
  if (!info || !info.owner.equals(DEVNET_PROGRAM_ID)) return null;
  return decodeBid(address.toBase58(), info.data);
}

export interface ProgramStatus {
  deployed: boolean;
  executable: boolean;
}

export async function fetchProgramStatus(connection: Connection): Promise<ProgramStatus> {
  const info = await connection.getAccountInfo(DEVNET_PROGRAM_ID, "confirmed");
  return { deployed: Boolean(info), executable: Boolean(info?.executable) };
}
