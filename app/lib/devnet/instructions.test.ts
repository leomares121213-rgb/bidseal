import { describe, expect, it } from "vitest";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { sha256Hex, u64ToLeBytes } from "@/lib/crypto";
import { DEVNET_PROGRAM_ID } from "./config";
import { idlInstruction, instructionNameFromData } from "./idl";
import {
  buildBidSealInstruction,
  commitBidIx,
  confirmTechnicalScoreIx,
  createTenderIx,
  finalizeTenderIx,
  markUnrevealedIx,
  proposeTechnicalScoreIx,
  revealBidIx,
} from "./instructions";
import { findBidPda, findTenderPda } from "./pda";

/** Minimal Borsh writer matching the Rust layout, independent of the Anchor coder. */
class Writer {
  private parts: number[] = [];
  bytes(b: ArrayLike<number>) {
    this.parts.push(...Array.from(b));
    return this;
  }
  u8(v: number) {
    this.parts.push(v & 0xff);
    return this;
  }
  u32(v: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v, true);
    return this.bytes(b);
  }
  u64(v: bigint) {
    return this.bytes(u64ToLeBytes(v));
  }
  i64(v: number) {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigInt64(0, BigInt(v), true);
    return this.bytes(b);
  }
  str(s: string) {
    const enc = new TextEncoder().encode(s);
    return this.u32(enc.length).bytes(enc);
  }
  out() {
    return Uint8Array.from(this.parts);
  }
}

function disc(name: string): number[] {
  return idlInstruction(name).discriminator;
}

function metas(ix: { keys: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[] }) {
  return ix.keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable]);
}

const hashA = sha256Hex("evidence");
const hashB = sha256Hex("proposal");
const salt = "44".repeat(32);

describe("devnet instruction builders (IDL-driven, records-only)", () => {
  const issuer = Keypair.generate().publicKey;
  const auditor = Keypair.generate().publicKey;
  const bidder = Keypair.generate().publicKey;
  const tenderId = 1_764_400_000_123n;
  const tender = findTenderPda(issuer, tenderId);
  const bid = findBidPda(tender, bidder);

  it("derives PDAs with the program's seeds", () => {
    const [expectedTender] = PublicKey.findProgramAddressSync(
      [new TextEncoder().encode("tender"), issuer.toBytes(), u64ToLeBytes(tenderId)],
      DEVNET_PROGRAM_ID,
    );
    const [expectedBid] = PublicKey.findProgramAddressSync(
      [new TextEncoder().encode("bid"), tender.toBytes(), bidder.toBytes()],
      DEVNET_PROGRAM_ID,
    );
    expect(tender.equals(expectedTender)).toBe(true);
    expect(bid.equals(expectedBid)).toBe(true);
  });

  it("encodes create_tender exactly like the Rust CreateTenderArgs layout with relayer disabled", () => {
    const { instruction, tender: derived } = createTenderIx(issuer, {
      tenderId,
      auditor,
      title: "Road maintenance — lot 3",
      currency: "USDC",
      requirementsHashHex: hashA,
      mode: "VickreySecondPrice",
      minAmount: 100n,
      maxAmount: 900_000n,
      minTechnicalScore: 60,
      commitDeadline: 1_764_400_900,
      revealStart: 1_764_401_020,
      revealDeadline: 1_764_401_920,
    });
    expect(derived.equals(tender)).toBe(true);
    const expected = new Writer()
      .bytes(disc("create_tender"))
      .u64(tenderId)
      .bytes(auditor.toBytes())
      .bytes(new Uint8Array(32))
      .str("Road maintenance — lot 3")
      .str("USDC")
      .bytes(Buffer.from(hashA, "hex"))
      .u8(2)
      .u64(100n)
      .u64(900_000n)
      .u8(60)
      .i64(1_764_400_900)
      .i64(1_764_401_020)
      .i64(1_764_401_920)
      .out();
    expect(Uint8Array.from(instruction.data)).toEqual(expected);
    expect(instruction.programId.equals(DEVNET_PROGRAM_ID)).toBe(true);
    expect(metas(instruction)).toEqual([
      [issuer.toBase58(), true, true],
      [tender.toBase58(), false, true],
      [SystemProgram.programId.toBase58(), false, false],
    ]);
  });

  it("encodes commit_bid with the bidder as signer and payer of the Bid PDA", () => {
    const ix = commitBidIx({ bidder, tender, commitmentHex: hashB, technicalHashHex: hashA });
    expect(Uint8Array.from(ix.data)).toEqual(
      new Writer().bytes(disc("commit_bid")).bytes(Buffer.from(hashB, "hex")).bytes(Buffer.from(hashA, "hex")).out(),
    );
    expect(metas(ix)).toEqual([
      [bidder.toBase58(), true, true],
      [tender.toBase58(), false, true],
      [bid.toBase58(), false, true],
      [SystemProgram.programId.toBase58(), false, false],
    ]);
  });

  it("encodes propose and confirm technical score for the issuer and auditor", () => {
    const propose = proposeTechnicalScoreIx({ issuer, tender, bidder, score: 72, evidenceHashHex: hashA });
    const confirm = confirmTechnicalScoreIx({ auditor, tender, bidder, score: 72, evidenceHashHex: hashA });
    expect(Uint8Array.from(propose.data)).toEqual(
      new Writer().bytes(disc("propose_technical_score")).u8(72).bytes(Buffer.from(hashA, "hex")).out(),
    );
    expect(Uint8Array.from(confirm.data)).toEqual(
      new Writer().bytes(disc("confirm_technical_score")).u8(72).bytes(Buffer.from(hashA, "hex")).out(),
    );
    expect(metas(propose)).toEqual([
      [issuer.toBase58(), true, false],
      [tender.toBase58(), false, false],
      [bid.toBase58(), false, true],
    ]);
    expect(metas(confirm)).toEqual([
      [auditor.toBase58(), true, false],
      [tender.toBase58(), false, false],
      [bid.toBase58(), false, true],
    ]);
    expect(() => proposeTechnicalScoreIx({ issuer, tender, bidder, score: 101, evidenceHashHex: hashA })).toThrow(/0 to 100/);
  });

  it("encodes reveal_bid with amount, proposal hash and salt", () => {
    const ix = revealBidIx({ signer: bidder, bidder, tender, amount: 4_250_000n, proposalHashHex: hashB, saltHex: salt });
    expect(Uint8Array.from(ix.data)).toEqual(
      new Writer()
        .bytes(disc("reveal_bid"))
        .u64(4_250_000n)
        .bytes(Buffer.from(hashB, "hex"))
        .bytes(Buffer.from(salt, "hex"))
        .out(),
    );
    expect(metas(ix)).toEqual([
      [bidder.toBase58(), true, false],
      [bidder.toBase58(), false, false],
      [tender.toBase58(), false, true],
      [bid.toBase58(), false, true],
    ]);
  });

  it("encodes the permissionless finalize_tender and mark_unrevealed", () => {
    const caller = Keypair.generate().publicKey;
    const finalize = finalizeTenderIx({ caller, tender });
    expect(Uint8Array.from(finalize.data)).toEqual(Uint8Array.from(disc("finalize_tender")));
    expect(metas(finalize)).toEqual([
      [caller.toBase58(), true, false],
      [tender.toBase58(), false, true],
    ]);
    const mark = markUnrevealedIx({ caller, tender, bidder });
    expect(metas(mark)).toEqual([
      [caller.toBase58(), true, false],
      [tender.toBase58(), false, false],
      [bid.toBase58(), false, true],
    ]);
  });

  it("names the missing or unknown account when the IDL and the builder disagree", () => {
    expect(() => buildBidSealInstruction("finalize_tender", {}, { caller: issuer })).toThrow(/missing account "tender"/);
    expect(() =>
      buildBidSealInstruction("finalize_tender", {}, { caller: issuer, tender, payer: issuer }),
    ).toThrow(/no account named payer/);
    expect(() => buildBidSealInstruction("does_not_exist", {}, {})).toThrow(/no instruction/);
  });

  it("maps instruction data back to its name for histories", () => {
    const ix = commitBidIx({ bidder, tender, commitmentHex: hashB, technicalHashHex: hashA });
    expect(instructionNameFromData(Uint8Array.from(ix.data))).toBe("commit_bid");
    expect(instructionNameFromData(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});
