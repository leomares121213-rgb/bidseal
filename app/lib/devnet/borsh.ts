/**
 * Minimal IDL-driven Borsh codec (Anchor IDL spec 0.1.0) for the devnet client.
 *
 * Why not @anchor-lang/core at runtime: its ESM build runs `exports.workspace = ...` outside
 * the browser, which crashes Next.js server rendering. This codec covers the IDL types
 * BidSeal uses (ints, bool, pubkey, string, fixed arrays, vec, option, structs, unit enums)
 * and is tested byte-for-byte against Anchor's own coder.
 */

import { PublicKey } from "@solana/web3.js";

export type IdlType =
  | string
  | { array: [IdlType, number] }
  | { vec: IdlType }
  | { option: IdlType }
  | { defined: { name: string } };

export interface IdlField {
  name: string;
  type: IdlType;
}

export interface IdlTypeDef {
  name: string;
  type:
    | { kind: "struct"; fields?: IdlField[] }
    | { kind: "enum"; variants: { name: string; fields?: unknown[] }[] }
    | { kind: string; [key: string]: unknown };
}

const INT_SIZES: Record<string, { bytes: number; signed: boolean }> = {
  u8: { bytes: 1, signed: false },
  i8: { bytes: 1, signed: true },
  u16: { bytes: 2, signed: false },
  i16: { bytes: 2, signed: true },
  u32: { bytes: 4, signed: false },
  i32: { bytes: 4, signed: true },
  u64: { bytes: 8, signed: false },
  i64: { bytes: 8, signed: true },
  u128: { bytes: 16, signed: false },
  i128: { bytes: 16, signed: true },
};

export class BorshWriter {
  private chunks: Uint8Array[] = [];
  private length = 0;

  write(bytes: Uint8Array): void {
    this.chunks.push(bytes);
    this.length += bytes.length;
  }

  toBytes(): Uint8Array {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
}

export class BorshReader {
  offset = 0;
  constructor(private readonly data: Uint8Array) {}

  read(length: number): Uint8Array {
    if (this.offset + length > this.data.length) throw new Error("Account data ended early.");
    const out = this.data.subarray(this.offset, this.offset + length);
    this.offset += length;
    return out;
  }
}

function toBigInt(value: unknown, label: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  if (value && typeof (value as { toString?: unknown }).toString === "function") {
    const text = String(value);
    if (/^-?\d+$/.test(text)) return BigInt(text);
  }
  throw new Error(`${label}: expected an integer.`);
}

function encodeInt(value: unknown, bytes: number, signed: boolean, label: string): Uint8Array {
  let v = toBigInt(value, label);
  const bits = BigInt(bytes * 8);
  const min = signed ? -(1n << (bits - 1n)) : 0n;
  const max = signed ? (1n << (bits - 1n)) - 1n : (1n << bits) - 1n;
  if (v < min || v > max) throw new Error(`${label}: ${v} is out of range.`);
  if (v < 0n) v += 1n << bits;
  const out = new Uint8Array(bytes);
  for (let i = 0; i < bytes; i++) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

function decodeInt(bytes: Uint8Array, signed: boolean): bigint {
  let v = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(bytes[i]);
  if (signed && bytes.length > 0 && (bytes[bytes.length - 1] & 0x80) !== 0) v -= 1n << BigInt(bytes.length * 8);
  return v;
}

function findType(types: IdlTypeDef[], name: string): IdlTypeDef {
  const def = types.find((t) => t.name === name);
  if (!def) throw new Error(`IDL type "${name}" not found.`);
  return def;
}

function toPublicKeyBytes(value: unknown, label: string): Uint8Array {
  if (value instanceof PublicKey) return value.toBytes();
  if (typeof value === "string") return new PublicKey(value).toBytes();
  if (value && typeof (value as { toBytes?: unknown }).toBytes === "function") {
    return (value as { toBytes: () => Uint8Array }).toBytes();
  }
  throw new Error(`${label}: expected a public key.`);
}

function enumVariantName(value: unknown, label: string): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const keys = Object.keys(value as object);
    if (keys.length === 1) return keys[0];
  }
  throw new Error(`${label}: expected an enum variant.`);
}

export function encodeValue(type: IdlType, value: unknown, types: IdlTypeDef[], w: BorshWriter, label: string): void {
  if (typeof type === "string") {
    const int = INT_SIZES[type];
    if (int) return w.write(encodeInt(value, int.bytes, int.signed, label));
    switch (type) {
      case "bool":
        return w.write(Uint8Array.of(value ? 1 : 0));
      case "pubkey":
        return w.write(toPublicKeyBytes(value, label));
      case "string": {
        if (typeof value !== "string") throw new Error(`${label}: expected a string.`);
        const bytes = new TextEncoder().encode(value);
        w.write(encodeInt(bytes.length, 4, false, label));
        return w.write(bytes);
      }
      case "bytes": {
        const bytes = value instanceof Uint8Array ? value : Uint8Array.from(value as ArrayLike<number>);
        w.write(encodeInt(bytes.length, 4, false, label));
        return w.write(bytes);
      }
      default:
        throw new Error(`${label}: unsupported IDL type "${type}".`);
    }
  }
  if ("array" in type) {
    const [inner, length] = type.array;
    const items = Array.from((value ?? []) as ArrayLike<unknown>);
    if (items.length !== length) throw new Error(`${label}: expected ${length} items, got ${items.length}.`);
    items.forEach((item, i) => encodeValue(inner, item, types, w, `${label}[${i}]`));
    return;
  }
  if ("vec" in type) {
    const items = Array.from((value ?? []) as ArrayLike<unknown>);
    w.write(encodeInt(items.length, 4, false, label));
    items.forEach((item, i) => encodeValue(type.vec, item, types, w, `${label}[${i}]`));
    return;
  }
  if ("option" in type) {
    if (value === null || value === undefined) return w.write(Uint8Array.of(0));
    w.write(Uint8Array.of(1));
    return encodeValue(type.option, value, types, w, label);
  }
  const def = findType(types, type.defined.name);
  if (def.type.kind === "struct") {
    const fields = (def.type as { fields?: IdlField[] }).fields ?? [];
    const obj = (value ?? {}) as Record<string, unknown>;
    for (const field of fields) {
      if (!(field.name in obj)) throw new Error(`${label}: missing field "${field.name}".`);
      encodeValue(field.type, obj[field.name], types, w, `${label}.${field.name}`);
    }
    return;
  }
  if (def.type.kind === "enum") {
    const variants = (def.type as { variants: { name: string; fields?: unknown[] }[] }).variants;
    const name = enumVariantName(value, label);
    const index = variants.findIndex((v) => v.name === name);
    if (index < 0) throw new Error(`${label}: unknown variant "${name}" of ${def.name}.`);
    if (variants[index].fields?.length) throw new Error(`${label}: enum variants with fields are not supported.`);
    return w.write(Uint8Array.of(index));
  }
  throw new Error(`${label}: unsupported IDL type kind "${def.type.kind}".`);
}

export function decodeValue(type: IdlType, types: IdlTypeDef[], r: BorshReader): unknown {
  if (typeof type === "string") {
    const int = INT_SIZES[type];
    if (int) {
      const v = decodeInt(r.read(int.bytes), int.signed);
      return int.bytes <= 4 ? Number(v) : v;
    }
    switch (type) {
      case "bool":
        return r.read(1)[0] !== 0;
      case "pubkey":
        return new PublicKey(r.read(32));
      case "string": {
        const length = Number(decodeInt(r.read(4), false));
        return new TextDecoder().decode(r.read(length));
      }
      case "bytes": {
        const length = Number(decodeInt(r.read(4), false));
        return Uint8Array.from(r.read(length));
      }
      default:
        throw new Error(`Unsupported IDL type "${type}".`);
    }
  }
  if ("array" in type) {
    const [inner, length] = type.array;
    if (inner === "u8") return Uint8Array.from(r.read(length));
    return Array.from({ length }, () => decodeValue(inner, types, r));
  }
  if ("vec" in type) {
    const length = Number(decodeInt(r.read(4), false));
    return Array.from({ length }, () => decodeValue(type.vec, types, r));
  }
  if ("option" in type) {
    return r.read(1)[0] === 0 ? null : decodeValue(type.option, types, r);
  }
  const def = findType(types, type.defined.name);
  if (def.type.kind === "struct") {
    const out: Record<string, unknown> = {};
    for (const field of (def.type as { fields?: IdlField[] }).fields ?? []) {
      out[field.name] = decodeValue(field.type, types, r);
    }
    return out;
  }
  if (def.type.kind === "enum") {
    const variants = (def.type as { variants: { name: string }[] }).variants;
    const index = r.read(1)[0];
    const variant = variants[index];
    if (!variant) throw new Error(`Unknown variant ${index} of ${def.name}.`);
    return variant.name;
  }
  throw new Error(`Unsupported IDL type kind "${def.type.kind}".`);
}
