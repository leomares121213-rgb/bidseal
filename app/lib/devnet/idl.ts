/**
 * IDL access for the devnet client. All encoding and decoding is driven by
 * `lib/idl/bidseal.json` (synced from `target/idl/bidseal.json` by `npm run sync-idl`),
 * so re-syncing the IDL after a program change is enough for discriminators, argument
 * layouts and account flags to follow. No @anchor-lang/core at runtime (see borsh.ts).
 */

import idlJson from "@/lib/idl/bidseal.json";
import { bytesToHex } from "@/lib/crypto";
import { BorshReader, BorshWriter, decodeValue, encodeValue, type IdlField, type IdlTypeDef } from "./borsh";
import { DEVNET_PROGRAM_ID } from "./config";

export interface IdlInstructionAccount {
  name: string;
  writable?: boolean;
  signer?: boolean;
  optional?: boolean;
  address?: string;
}

export interface IdlInstructionAccounts {
  name: string;
  accounts: IdlInstructionAccountItem[];
}

export type IdlInstructionAccountItem = IdlInstructionAccount | IdlInstructionAccounts;

export interface IdlInstructionDef {
  name: string;
  discriminator: number[];
  accounts: IdlInstructionAccountItem[];
  args: IdlField[];
}

export interface BidSealIdl {
  address: string;
  instructions: IdlInstructionDef[];
  accounts?: { name: string; discriminator: number[] }[];
  errors?: { code: number; name: string; msg?: string }[];
  types?: IdlTypeDef[];
}

export const DEVNET_IDL: BidSealIdl = {
  ...(idlJson as unknown as BidSealIdl),
  address: DEVNET_PROGRAM_ID.toBase58(),
};

const IDL_TYPES: IdlTypeDef[] = DEVNET_IDL.types ?? [];

export function idlInstruction(name: string): IdlInstructionDef {
  const ix = DEVNET_IDL.instructions.find((candidate) => candidate.name === name);
  if (!ix) {
    throw new Error(`The BidSeal IDL has no instruction "${name}". Re-sync the IDL (npm run sync-idl).`);
  }
  return ix;
}

/** Flattens composite account groups into the on-the-wire account order. */
export function flattenIdlAccounts(items: IdlInstructionAccountItem[]): IdlInstructionAccount[] {
  const out: IdlInstructionAccount[] = [];
  for (const item of items) {
    if ("accounts" in item) out.push(...flattenIdlAccounts(item.accounts));
    else out.push(item);
  }
  return out;
}

/** Discriminator + Borsh-encoded args, in IDL order. Throws if an arg is missing. */
export function encodeInstructionData(name: string, args: Record<string, unknown>): Uint8Array {
  const ix = idlInstruction(name);
  const writer = new BorshWriter();
  writer.write(Uint8Array.from(ix.discriminator));
  for (const arg of ix.args) {
    if (!(arg.name in args)) throw new Error(`BidSeal "${name}": missing argument "${arg.name}".`);
    encodeValue(arg.type, args[arg.name], IDL_TYPES, writer, `${name}.${arg.name}`);
  }
  return writer.toBytes();
}

export type BidSealAccountName = "Tender" | "Bid";

export function accountDiscriminator(name: BidSealAccountName): Uint8Array {
  const account = DEVNET_IDL.accounts?.find((candidate) => candidate.name === name);
  if (!account) throw new Error(`The BidSeal IDL has no account type "${name}".`);
  return Uint8Array.from(account.discriminator);
}

function startsWith(data: Uint8Array, prefix: ArrayLike<number>): boolean {
  if (data.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (data[i] !== prefix[i]) return false;
  }
  return true;
}

/** Decodes an account's fields (snake_case, as in the Rust struct) after checking its discriminator. */
export function decodeAccountData(name: BidSealAccountName, data: Uint8Array): Record<string, unknown> {
  const discriminator = accountDiscriminator(name);
  if (!startsWith(data, discriminator)) throw new Error(`Not a ${name} account (discriminator mismatch).`);
  const reader = new BorshReader(data);
  reader.read(discriminator.length);
  return decodeValue({ defined: { name } }, IDL_TYPES, reader) as Record<string, unknown>;
}

/** Returns the IDL instruction name (snake_case) for raw instruction data, or null. */
export function instructionNameFromData(data: Uint8Array): string | null {
  for (const ix of DEVNET_IDL.instructions) {
    if (startsWith(data, ix.discriminator)) return ix.name;
  }
  return null;
}

export function accountNameFromData(data: Uint8Array): BidSealAccountName | null {
  for (const account of DEVNET_IDL.accounts ?? []) {
    if (startsWith(data, account.discriminator)) return account.name as BidSealAccountName;
  }
  return null;
}

export interface IdlProgramError {
  code: number;
  name: string;
  msg?: string;
}

export function idlErrorByCode(code: number): IdlProgramError | undefined {
  return DEVNET_IDL.errors?.find((e) => e.code === code);
}

export function idlErrorByName(name: string): IdlProgramError | undefined {
  return DEVNET_IDL.errors?.find((e) => e.name === name);
}

/** Human label for each instruction, used in histories and status lines. */
export const INSTRUCTION_LABELS: Record<string, string> = {
  create_tender: "Create tender",
  create_bonded_tender: "Create bonded tender",
  commit_bid: "Commit sealed bid",
  commit_bonded_bid: "Commit sealed bid with bond",
  commit_managed_bid: "Commit sealed bid (relayer)",
  sweep_bonded_bid: "Sweep bond (relayer)",
  propose_technical_score: "Propose technical score",
  confirm_technical_score: "Confirm technical score",
  propose_disqualification: "Propose disqualification",
  confirm_disqualification: "Confirm disqualification",
  reveal_bid: "Reveal bid",
  finalize_tender: "Finalize tender",
  claim_bond: "Claim bond",
  mark_unrevealed: "Mark unrevealed bid",
  slash_unrevealed_bond: "Slash unrevealed bond",
  cancel_tender: "Cancel tender",
};

export function instructionLabel(name: string): string {
  return INSTRUCTION_LABELS[name] ?? name.replace(/_/g, " ");
}

export function hex32(bytes: ArrayLike<number> | undefined | null): string {
  if (!bytes) return "";
  return bytesToHex(Uint8Array.from(bytes as ArrayLike<number>));
}
