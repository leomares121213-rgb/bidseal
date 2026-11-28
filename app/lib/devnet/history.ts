/**
 * On-chain history: BidSeal transactions that touched an address (a wallet or a tender),
 * labelled by decoding each instruction's 8-byte discriminator with the IDL.
 */

import {
  PublicKey,
  type Connection,
  type ParsedInstruction,
  type ParsedTransactionWithMeta,
  type PartiallyDecodedInstruction,
} from "@solana/web3.js";
import bs58 from "bs58";
import { DEVNET_PROGRAM_ID } from "./config";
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
  errorText?: string;
  feePayer?: string;
  actions: BidSealAction[];
}

function isPartiallyDecoded(ix: ParsedInstruction | PartiallyDecodedInstruction): ix is PartiallyDecodedInstruction {
  return "data" in ix && typeof (ix as PartiallyDecodedInstruction).data === "string";
}

/** Labels the BidSeal instructions inside one parsed transaction. */
export function extractBidSealActions(
  tx: Pick<ParsedTransactionWithMeta, "transaction">,
  programId: PublicKey = DEVNET_PROGRAM_ID,
): BidSealAction[] {
  const actions: BidSealAction[] = [];
  for (const ix of tx.transaction.message.instructions) {
    if (!ix.programId.equals(programId) || !isPartiallyDecoded(ix)) continue;
    let name: string | null = null;
    try {
      name = instructionNameFromData(bs58.decode(ix.data));
    } catch {
      name = null;
    }
    if (!name) {
      actions.push({ instruction: "unknown", label: "Unknown BidSeal instruction", accounts: {} });
      continue;
    }
    const accounts: Record<string, string> = {};
    try {
      flattenIdlAccounts(idlInstruction(name).accounts).forEach((account, index) => {
        const key = ix.accounts[index];
        if (key) accounts[account.name] = key.toBase58();
      });
    } catch {
      // IDL mismatch: keep the label without account names.
    }
    actions.push({ instruction: name, label: instructionLabel(name), accounts });
  }
  return actions;
}

/**
 * Most recent BidSeal transactions involving `address` (newest first).
 * Two RPC calls: signatures for the address, then one batched transaction fetch.
 */
export async function fetchBidSealHistory(
  connection: Connection,
  address: PublicKey,
  options: { limit?: number } = {},
): Promise<BidSealTxRecord[]> {
  const signatures = await connection.getSignaturesForAddress(address, { limit: options.limit ?? 25 }, "confirmed");
  if (signatures.length === 0) return [];
  const parsed = await connection.getParsedTransactions(
    signatures.map((s) => s.signature),
    { commitment: "confirmed", maxSupportedTransactionVersion: 0 },
  );
  const records: BidSealTxRecord[] = [];
  signatures.forEach((info, index) => {
    const tx = parsed[index];
    if (!tx) return;
    const actions = extractBidSealActions(tx);
    if (actions.length === 0) return;
    const feePayer = tx.transaction.message.accountKeys[0]?.pubkey?.toBase58();
    records.push({
      signature: info.signature,
      slot: info.slot,
      blockTime: info.blockTime ?? tx.blockTime ?? null,
      ok: !info.err && !tx.meta?.err,
      errorText: info.err ? JSON.stringify(info.err) : undefined,
      feePayer,
      actions,
    });
  });
  return records;
}
