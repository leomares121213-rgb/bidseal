/**
 * Instruction builders for the live devnet flow (records-only tenders, self-custody bids).
 *
 * THE ONE PLACE where account lists are assembled. Order, signer and writable flags come
 * from the IDL; this file only names which public key fills each IDL account slot. If the
 * program adds, removes or renames an account, `buildBidSealInstruction` throws a clear
 * error naming the instruction and the account, and the fix belongs here.
 */

import { PublicKey, SystemProgram, TransactionInstruction, type AccountMeta } from "@solana/web3.js";
import { Buffer } from "buffer";
import { hexToBytes, type BidMode } from "@/lib/crypto";
import { DEVNET_PROGRAM_ID } from "./config";
import { encodeInstructionData, flattenIdlAccounts, idlInstruction } from "./idl";
import { findBidPda, findTenderPda } from "./pda";

export type NamedAccounts = Record<string, PublicKey>;

/**
 * Encodes `args` with the IDL and fills account metas in IDL order.
 * Accounts with a fixed `address` in the IDL (system program, etc.) are filled automatically.
 */
export function buildBidSealInstruction(
  name: string,
  args: Record<string, unknown>,
  accounts: NamedAccounts,
  programId: PublicKey = DEVNET_PROGRAM_ID,
): TransactionInstruction {
  const idlIx = idlInstruction(name);
  const idlAccounts = flattenIdlAccounts(idlIx.accounts);
  const known = new Set(idlAccounts.map((account) => account.name));
  const unknown = Object.keys(accounts).filter((key) => !known.has(key));
  if (unknown.length > 0) {
    throw new Error(
      `BidSeal "${name}": the deployed IDL has no account named ${unknown.join(", ")}. The app is out of date with the program.`,
    );
  }

  const keys: AccountMeta[] = idlAccounts.map((account) => {
    const pubkey = accounts[account.name] ?? (account.address ? new PublicKey(account.address) : undefined);
    if (!pubkey) {
      if (account.optional) return { pubkey: programId, isSigner: false, isWritable: false };
      throw new Error(`BidSeal "${name}": missing account "${account.name}". Update lib/devnet/instructions.ts.`);
    }
    return { pubkey, isSigner: Boolean(account.signer), isWritable: Boolean(account.writable) };
  });

  const data = Buffer.from(encodeInstructionData(name, args));
  return new TransactionInstruction({ programId, keys, data });
}

function bytes32(hex: string, label: string): Uint8Array {
  try {
    return hexToBytes(hex, 32);
  } catch {
    throw new Error(`${label} must be 32 bytes of hex (64 characters).`);
  }
}

function u64(value: bigint, label: string): bigint {
  if (value < 0n || value > 0xffff_ffff_ffff_ffffn) throw new Error(`${label} must fit in an unsigned 64-bit integer.`);
  return value;
}

function i64(value: number, label: string): bigint {
  if (!Number.isSafeInteger(value)) throw new Error(`${label} must be a whole number of seconds.`);
  return BigInt(value);
}

function score(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 100) throw new Error("Technical scores are whole numbers from 0 to 100.");
  return value;
}

// ---------------------------------------------------------------------------
// create_tender (records-only: bond_amount = 0, no token accounts)
// ---------------------------------------------------------------------------

export interface CreateTenderParams {
  tenderId: bigint;
  auditor: PublicKey;
  title: string;
  currency: string;
  requirementsHashHex: string;
  mode: BidMode;
  minAmount: bigint;
  maxAmount: bigint;
  minTechnicalScore: number;
  commitDeadline: number;
  revealStart: number;
  revealDeadline: number;
}

export function createTenderIx(
  issuer: PublicKey,
  params: CreateTenderParams,
): { instruction: TransactionInstruction; tender: PublicKey } {
  const tender = findTenderPda(issuer, params.tenderId);
  const instruction = buildBidSealInstruction(
    "create_tender",
    {
      args: {
        tender_id: u64(params.tenderId, "Tender id"),
        auditor: params.auditor,
        // Records-only Phantom tenders never use the Google (Pollar) relayer.
        relayer: PublicKey.default,
        title: params.title,
        currency: params.currency,
        requirements_hash: bytes32(params.requirementsHashHex, "Requirements hash"),
        mode: params.mode,
        min_amount: u64(params.minAmount, "Minimum amount"),
        max_amount: u64(params.maxAmount, "Maximum amount"),
        min_technical_score: score(params.minTechnicalScore),
        commit_deadline: i64(params.commitDeadline, "Commit deadline"),
        reveal_start: i64(params.revealStart, "Reveal start"),
        reveal_deadline: i64(params.revealDeadline, "Reveal deadline"),
      },
    },
    { issuer, tender, system_program: SystemProgram.programId },
  );
  return { instruction, tender };
}

// ---------------------------------------------------------------------------
// commit_bid (records-only, self-custody: the bidder signs and pays the Bid rent)
// ---------------------------------------------------------------------------

export function commitBidIx(params: {
  bidder: PublicKey;
  tender: PublicKey;
  commitmentHex: string;
  technicalHashHex: string;
}): TransactionInstruction {
  return buildBidSealInstruction(
    "commit_bid",
    {
      commitment: bytes32(params.commitmentHex, "Commitment"),
      technical_hash: bytes32(params.technicalHashHex, "Technical hash"),
    },
    {
      bidder: params.bidder,
      tender: params.tender,
      bid: findBidPda(params.tender, params.bidder),
      system_program: SystemProgram.programId,
    },
  );
}

// ---------------------------------------------------------------------------
// Technical scores: issuer proposes, auditor confirms the exact (score, evidence hash)
// ---------------------------------------------------------------------------

export function proposeTechnicalScoreIx(params: {
  issuer: PublicKey;
  tender: PublicKey;
  bidder: PublicKey;
  score: number;
  evidenceHashHex: string;
}): TransactionInstruction {
  return buildBidSealInstruction(
    "propose_technical_score",
    { score: score(params.score), evidence_hash: bytes32(params.evidenceHashHex, "Evidence hash") },
    { issuer: params.issuer, tender: params.tender, bid: findBidPda(params.tender, params.bidder) },
  );
}

export function confirmTechnicalScoreIx(params: {
  auditor: PublicKey;
  tender: PublicKey;
  bidder: PublicKey;
  score: number;
  evidenceHashHex: string;
}): TransactionInstruction {
  return buildBidSealInstruction(
    "confirm_technical_score",
    { score: score(params.score), evidence_hash: bytes32(params.evidenceHashHex, "Evidence hash") },
    { auditor: params.auditor, tender: params.tender, bid: findBidPda(params.tender, params.bidder) },
  );
}

// ---------------------------------------------------------------------------
// reveal_bid (the bidder's own wallet signs; amount, proposal hash and salt open the seal)
// ---------------------------------------------------------------------------

export function revealBidIx(params: {
  signer: PublicKey;
  bidder: PublicKey;
  tender: PublicKey;
  amount: bigint;
  proposalHashHex: string;
  saltHex: string;
}): TransactionInstruction {
  return buildBidSealInstruction(
    "reveal_bid",
    {
      amount: u64(params.amount, "Amount"),
      proposal_hash: bytes32(params.proposalHashHex, "Proposal hash"),
      salt: bytes32(params.saltHex, "Salt"),
    },
    {
      signer: params.signer,
      bidder: params.bidder,
      tender: params.tender,
      bid: findBidPda(params.tender, params.bidder),
    },
  );
}

// ---------------------------------------------------------------------------
// finalize_tender and mark_unrevealed (permissionless)
// ---------------------------------------------------------------------------

export function finalizeTenderIx(params: { caller: PublicKey; tender: PublicKey }): TransactionInstruction {
  return buildBidSealInstruction("finalize_tender", {}, { caller: params.caller, tender: params.tender });
}

export function markUnrevealedIx(params: {
  caller: PublicKey;
  tender: PublicKey;
  bidder: PublicKey;
}): TransactionInstruction {
  return buildBidSealInstruction(
    "mark_unrevealed",
    {},
    { caller: params.caller, tender: params.tender, bid: findBidPda(params.tender, params.bidder) },
  );
}
