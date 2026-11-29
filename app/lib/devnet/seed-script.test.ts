/**
 * The devnet seeder (scripts/seed-devnet.mjs, plain Node + Anchor's coder) must build exactly
 * what the app builds: the same seal, PDAs, instruction data and account metas.
 */

import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { BN } from "@anchor-lang/core";
import { Keypair, PublicKey } from "@solana/web3.js";
import { computeBidCommitmentHex, sha256Hex } from "@/lib/crypto";
import * as seed from "../../scripts/seed-devnet.mjs";
import { DEVNET_PROGRAM_ID } from "./config";
import { commitBidIx, createTenderIx, finalizeTenderIx, revealBidIx } from "./instructions";
import { findBidPda, findTenderPda } from "./pda";

const vector = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../../docs/seal-test-vector.json"), "utf8"),
) as { tender: string; bidder: string; amount: string; proposal_hash: string; salt: string; commitment: string };

type Ix = { programId: { toBase58(): string }; keys: { pubkey: { toBase58(): string }; isSigner: boolean; isWritable: boolean }[]; data: Uint8Array };

function shape(ix: Ix) {
  return {
    programId: ix.programId.toBase58(),
    keys: ix.keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable]),
    data: Buffer.from(ix.data).toString("hex"),
  };
}

const programId = DEVNET_PROGRAM_ID;
const issuer = Keypair.generate().publicKey;
const auditor = Keypair.generate().publicKey;
const bidder = Keypair.generate().publicKey;

describe("seed-devnet.mjs builds what the app builds", () => {
  it("seals with the same 150-byte commitment (shared Rust test vector)", () => {
    const commitment = seed.bidCommitment(
      new PublicKey(vector.tender),
      new PublicKey(vector.bidder),
      BigInt(vector.amount),
      Buffer.from(vector.proposal_hash, "hex"),
      Buffer.from(vector.salt, "hex"),
    );
    expect(Buffer.from(commitment).toString("hex")).toBe(vector.commitment);
    const salt = "ab".repeat(32);
    expect(
      Buffer.from(seed.bidCommitment(issuer, bidder, 4_250_000n, seed.sha256("offer"), Buffer.from(salt, "hex"))).toString("hex"),
    ).toBe(
      computeBidCommitmentHex({
        tender: issuer.toBase58(),
        bidder: bidder.toBase58(),
        amount: 4_250_000n,
        proposalHashHex: sha256Hex("offer"),
        saltHex: salt,
      }),
    );
  });

  it("derives the same tender and bid PDAs", () => {
    const tenderId = seed.seedTenderId("v1", "demo");
    const tender = findTenderPda(issuer, tenderId);
    expect(seed.findTenderPda(programId, issuer, tenderId).toBase58()).toBe(tender.toBase58());
    expect(seed.findBidPda(programId, tender, bidder).toBase58()).toBe(findBidPda(tender, bidder).toBase58());
  });

  it("encodes create_tender, commit_bid, reveal_bid and finalize_tender identically", () => {
    const spec = {
      tenderId: 77n,
      title: "Demo: office IT support",
      currency: "USDC",
      requirements: "12 months of IT support",
      mode: "LowestBidWins",
      minAmount: 0n,
      maxAmount: 60_000n,
      minTechnicalScore: 60,
      commitDeadline: 1_764_400_900,
      revealStart: 1_764_401_020,
      revealDeadline: 1_764_401_920,
    };
    const { instruction, tender } = createTenderIx(issuer, {
      tenderId: spec.tenderId,
      auditor,
      title: spec.title,
      currency: spec.currency,
      requirementsHashHex: sha256Hex(spec.requirements),
      mode: "LowestBidWins",
      minAmount: spec.minAmount,
      maxAmount: spec.maxAmount,
      minTechnicalScore: spec.minTechnicalScore,
      commitDeadline: spec.commitDeadline,
      revealStart: spec.revealStart,
      revealDeadline: spec.revealDeadline,
    });
    const seedCreate = seed.buildIx(programId, "create_tender", seed.createTenderArgs(spec, auditor), {
      issuer,
      tender,
      system_program: new PublicKey("11111111111111111111111111111111"),
    });
    expect(shape(seedCreate)).toEqual(shape(instruction));

    const commitment = "11".repeat(32);
    const technical = "22".repeat(32);
    const seedCommit = seed.buildIx(
      programId,
      "commit_bid",
      { commitment: Array.from(Buffer.from(commitment, "hex")), technical_hash: Array.from(Buffer.from(technical, "hex")) },
      {
        bidder,
        tender,
        bid: findBidPda(tender, bidder),
        system_program: new PublicKey("11111111111111111111111111111111"),
      },
    );
    expect(shape(seedCommit)).toEqual(shape(commitBidIx({ bidder, tender, commitmentHex: commitment, technicalHashHex: technical })));

    const salt = "33".repeat(32);
    const proposal = sha256Hex("offer");
    const seedReveal = seed.buildIx(
      programId,
      "reveal_bid",
      {
        amount: new BN("48500"),
        proposal_hash: Array.from(Buffer.from(proposal, "hex")),
        salt: Array.from(Buffer.from(salt, "hex")),
      },
      { signer: bidder, bidder, tender, bid: findBidPda(tender, bidder) },
    );
    expect(shape(seedReveal)).toEqual(
      shape(revealBidIx({ signer: bidder, bidder, tender, amount: 48_500n, proposalHashHex: proposal, saltHex: salt })),
    );

    const seedFinalize = seed.buildIx(programId, "finalize_tender", {}, { caller: issuer, tender });
    expect(shape(seedFinalize)).toEqual(shape(finalizeTenderIx({ caller: issuer, tender })));
  });
});
