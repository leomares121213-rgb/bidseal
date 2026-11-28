import { describe, expect, it } from "vitest";
import { BN, BorshAccountsCoder, BorshInstructionCoder, LangErrorCode, type Idl } from "@anchor-lang/core";
import { Keypair, PublicKey } from "@solana/web3.js";
import idlJson from "@/lib/idl/bidseal.json";
import type { IdlType, IdlTypeDef } from "./borsh";
import { ANCHOR_ERROR_CODES } from "./errors";
import { DEVNET_IDL, decodeAccountData, encodeInstructionData, type BidSealAccountName } from "./idl";

const anchorIdl = idlJson as unknown as Idl;
const types = (DEVNET_IDL.types ?? []) as IdlTypeDef[];

let seed = 7;
function rand(max: number): number {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed % max;
}

/** Random value for an IDL type, in our format and in Anchor's format. */
function sampleInner(type: IdlType): { ours: unknown; anchor: unknown } {
  if (typeof type === "string") {
    switch (type) {
      case "u8": {
        const v = rand(256);
        return { ours: v, anchor: v };
      }
      case "u32": {
        const v = rand(2_000_000_000);
        return { ours: v, anchor: v };
      }
      case "u64": {
        const v = BigInt(rand(2_000_000_000)) * 9_000_000_007n + BigInt(rand(1000));
        return { ours: v, anchor: new BN(v.toString()) };
      }
      case "i64": {
        const v = BigInt(rand(2_000_000_000)) * (rand(2) === 0 ? -1n : 1n);
        return { ours: v, anchor: new BN(v.toString()) };
      }
      case "bool": {
        const v = rand(2) === 1;
        return { ours: v, anchor: v };
      }
      case "pubkey": {
        const v = Keypair.generate().publicKey;
        return { ours: v, anchor: v };
      }
      case "string": {
        const v = ["", "USDC", "Road works — lot 3 ✓", "x".repeat(64)][rand(4)];
        return { ours: v, anchor: v };
      }
      default:
        throw new Error(`no sampler for ${type}`);
    }
  }
  if ("array" in type) {
    const [inner, length] = type.array;
    const items = Array.from({ length }, () => sampleInner(inner));
    return {
      ours: inner === "u8" ? Uint8Array.from(items.map((i) => i.ours as number)) : items.map((i) => i.ours),
      anchor: items.map((i) => i.anchor),
    };
  }
  if ("vec" in type || "option" in type) throw new Error("not used by BidSeal");
  const def = types.find((t) => t.name === type.defined.name)!;
  if (def.type.kind === "enum") {
    const variants = (def.type as { variants: { name: string }[] }).variants;
    const name = variants[rand(variants.length)].name;
    return { ours: name, anchor: { [name]: {} } };
  }
  const ours: Record<string, unknown> = {};
  const anchor: Record<string, unknown> = {};
  for (const field of (def.type as { fields: { name: string; type: IdlType }[] }).fields) {
    const v = sampleInner(field.type);
    ours[field.name] = v.ours;
    anchor[field.name] = v.anchor;
  }
  return { ours, anchor };
}

/** Canonical JSON for comparing decoded values from both coders. */
function canon(value: unknown): unknown {
  if (value instanceof PublicKey) return value.toBase58();
  if (BN.isBN(value)) return (value as BN).toString();
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Uint8Array) return Array.from(value);
  if (Array.isArray(value)) return value.map(canon);
  if (value && typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 1 && JSON.stringify((value as Record<string, unknown>)[keys[0]]) === "{}") return keys[0];
    return Object.fromEntries(keys.map((k) => [k, canon((value as Record<string, unknown>)[k])]));
  }
  return value;
}

describe("local Borsh codec matches Anchor's coder for the whole IDL", () => {
  it("encodes every instruction's arguments identically", () => {
    const anchorIx = new BorshInstructionCoder(anchorIdl);
    for (let round = 0; round < 5; round++) {
      for (const ix of DEVNET_IDL.instructions) {
        const ours: Record<string, unknown> = {};
        const anchor: Record<string, unknown> = {};
        for (const arg of ix.args) {
          const v = sampleInner(arg.type as IdlType);
          ours[arg.name] = v.ours;
          anchor[arg.name] = v.anchor;
        }
        expect(Array.from(encodeInstructionData(ix.name, ours)), ix.name).toEqual(
          Array.from(anchorIx.encode(ix.name, anchor)),
        );
      }
    }
  });

  it("decodes every account type identically", async () => {
    const anchorAccounts = new BorshAccountsCoder(anchorIdl);
    for (let round = 0; round < 5; round++) {
      for (const account of DEVNET_IDL.accounts ?? []) {
        const v = sampleInner({ defined: { name: account.name } });
        const data = await anchorAccounts.encode(account.name, v.anchor);
        const ours = decodeAccountData(account.name as BidSealAccountName, data);
        const theirs = anchorAccounts.decode(account.name, data);
        expect(canon(ours), account.name).toEqual(canon(theirs));
      }
    }
  });

  it("uses the same Anchor framework error codes as @anchor-lang/core", () => {
    for (const [name, code] of Object.entries(ANCHOR_ERROR_CODES)) {
      expect((LangErrorCode as Record<string, number>)[name], name).toBe(code);
    }
  });
});
