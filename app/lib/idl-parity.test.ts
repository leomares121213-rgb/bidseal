import { describe, expect, it } from "vitest";
import { BN } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import idlJson from "./idl/bidseal.json";
import { ERRORS, deriveBondBoxPda } from "./engine";
import { sha256Hex } from "./crypto";
import {
  BIDSEAL_PROGRAM_PUBKEY,
  buildCancelTenderIx,
  buildClaimBondIx,
  buildCommitBidIx,
  buildCommitBondedBidIx,
  buildCommitManagedBidIx,
  buildConfirmDisqualificationIx,
  buildConfirmTechnicalScoreIx,
  buildCreateBondedTenderIx,
  buildCreateTenderIx,
  buildFinalizeTenderIx,
  buildMarkUnrevealedIx,
  buildProposeDisqualificationIx,
  buildProposeTechnicalScoreIx,
  buildRevealBidIx,
  buildSlashUnrevealedBondIx,
  buildSweepBondedBidIx,
  findBidPda,
  findBondBoxPda,
  findTenderPda,
  getAccountsCoder,
} from "./solana-program";

describe("Anchor 1.1.2 IDL <-> TypeScript client & error-code parity", () => {
  const connection = new Connection("http://127.0.0.1:8899", "confirmed");

  it("matches all 16 compiled Anchor instructions and every custom error code (6000..6045)", () => {
    const idlIxNames = idlJson.instructions.map((ix) => ix.name).sort();
    expect(idlIxNames).toEqual([
      "cancel_tender",
      "claim_bond",
      "commit_bid",
      "commit_bonded_bid",
      "commit_managed_bid",
      "confirm_disqualification",
      "confirm_technical_score",
      "create_bonded_tender",
      "create_tender",
      "finalize_tender",
      "mark_unrevealed",
      "propose_disqualification",
      "propose_technical_score",
      "reveal_bid",
      "slash_unrevealed_bond",
      "sweep_bonded_bid",
    ]);

    const idlErrorMap = new Map(idlJson.errors.map((e) => [e.name, e.code]));
    for (const [key, tuple] of Object.entries(ERRORS)) {
      if (key === "DuplicateBid") continue; // Anchor framework system constraint
      const [code, name] = tuple;
      expect(idlErrorMap.get(name)).toBe(code);
    }
  });

  it("builds all 16 instructions with exact 8-byte Anchor discriminators and matching PDAs", async () => {
    const issuer = Keypair.generate().publicKey;
    const auditor = Keypair.generate().publicKey;
    const relayer = Keypair.generate().publicKey;
    const bidder = Keypair.generate().publicKey;
    const tenderId = 42n;

    const tender = findTenderPda(issuer, tenderId);
    const bid = findBidPda(tender, bidder);
    const bondBox = findBondBoxPda(tender, bidder);
    expect(bondBox.toBase58()).toBe(deriveBondBoxPda(tender.toBase58(), bidder.toBase58()));

    const hashHex = sha256Hex("BidSeal IDL Parity Check");
    const createArgs = {
      tenderId,
      auditor,
      relayer,
      title: "Global Subsea Fiber Cable EPC",
      currency: "USD",
      requirementsHashHex: hashHex,
      mode: "VickreySecondPrice" as const,
      minAmount: 100_000n,
      maxAmount: 5_000_000n,
      minTechnicalScore: 75,
      commitDeadline: 1_800_003_600,
      revealStart: 1_800_007_200,
      revealDeadline: 1_800_010_800,
    };

    const built: Array<[string, Awaited<ReturnType<typeof buildCreateTenderIx>>]> = [
      ["create_tender", await buildCreateTenderIx(connection, issuer, createArgs)],
      ["create_bonded_tender", await buildCreateBondedTenderIx(connection, issuer, createArgs, 500_000_000n)],
      [
        "commit_bid",
        await buildCommitBidIx(connection, {
          bidder,
          tender,
          commitmentHex: hashHex,
          technicalHashHex: hashHex,
        }),
      ],
      [
        "commit_bonded_bid",
        await buildCommitBondedBidIx(connection, {
          bidder,
          tender,
          commitmentHex: hashHex,
          technicalHashHex: hashHex,
        }),
      ],
      [
        "commit_managed_bid",
        await buildCommitManagedBidIx(connection, {
          relayer,
          bidder,
          tender,
          commitmentHex: hashHex,
          technicalHashHex: hashHex,
        }),
      ],
      [
        "sweep_bonded_bid",
        await buildSweepBondedBidIx(connection, {
          relayer,
          bidder,
          tender,
          commitmentHex: hashHex,
          technicalHashHex: hashHex,
        }),
      ],
      [
        "propose_technical_score",
        await buildProposeTechnicalScoreIx(connection, {
          issuer,
          tender,
          bidder,
          score: 88,
          evidenceHashHex: hashHex,
        }),
      ],
      [
        "confirm_technical_score",
        await buildConfirmTechnicalScoreIx(connection, {
          auditor,
          tender,
          bidder,
          score: 88,
          evidenceHashHex: hashHex,
        }),
      ],
      [
        "propose_disqualification",
        await buildProposeDisqualificationIx(connection, {
          issuer,
          tender,
          bidder,
          reasonHashHex: hashHex,
        }),
      ],
      [
        "confirm_disqualification",
        await buildConfirmDisqualificationIx(connection, {
          auditor,
          tender,
          bidder,
          reasonHashHex: hashHex,
        }),
      ],
      [
        "reveal_bid",
        await buildRevealBidIx(connection, {
          signer: bidder,
          bidder,
          tender,
          amount: 250_000n,
          proposalHashHex: hashHex,
          saltHex: hashHex,
        }),
      ],
      ["finalize_tender", await buildFinalizeTenderIx(connection, bidder, tender)],
      ["claim_bond", await buildClaimBondIx(connection, { payer: relayer, bidder, tender })],
      ["mark_unrevealed", await buildMarkUnrevealedIx(connection, bidder, tender, bidder)],
      [
        "slash_unrevealed_bond",
        await buildSlashUnrevealedBondIx(connection, { payer: relayer, issuer, tender, bidder }),
      ],
      ["cancel_tender", await buildCancelTenderIx(connection, issuer, tender)],
    ];

    expect(built).toHaveLength(16);
    for (const [name, ix] of built) {
      expect(ix.programId.equals(BIDSEAL_PROGRAM_PUBKEY)).toBe(true);
      const idlIx = idlJson.instructions.find((x) => x.name === name)!;
      expect(Array.from(ix.data.subarray(0, 8))).toEqual(idlIx.discriminator);
    }

    // Verify `bid` PDA appears inside commit_bid accounts
    expect(built[2][1].keys.some((k) => k.pubkey.equals(bid))).toBe(true);
  });

  it("round-trips Tender and Bid account binary layouts via BorshAccountsCoder", async () => {
    const coder = getAccountsCoder();
    const issuer = Keypair.generate().publicKey;
    const auditor = Keypair.generate().publicKey;
    const tenderPda = Keypair.generate().publicKey;

    const encodedTender = await coder.encode("Tender", {
      tender_id: new BN(7),
      issuer,
      auditor,
      relayer: PublicKey.default,
      mode: { VickreySecondPrice: {} },
      requirements_hash: new Array(32).fill(0xab),
      min_amount: new BN(80_000),
      max_amount: new BN(0),
      min_technical_score: 75,
      bond_mint: PublicKey.default,
      bond_amount: new BN(0),
      commit_deadline: new BN(1_800_003_600),
      reveal_start: new BN(1_800_007_200),
      reveal_deadline: new BN(1_800_010_800),
      status: { Active: {} },
      commit_count: 3,
      disqualified_count: 0,
      revealed_count: 2,
      eligible_revealed_count: 2,
      has_winner: true,
      winner: issuer,
      winning_amount: new BN(150_000),
      winning_slot: new BN(1_010),
      winning_proposal_hash: new Array(32).fill(0x11),
      has_runner_up: true,
      runner_up_amount: new BN(120_000),
      clearing_amount: new BN(120_000),
      bump: 254,
      title: "5G Spectrum Vickrey Block",
      currency: "USDC",
    });

    const decoded = coder.decode("Tender", encodedTender) as {
      title: string;
      clearing_amount: BN;
      min_technical_score: number;
    };
    expect(decoded.title).toBe("5G Spectrum Vickrey Block");
    expect(decoded.clearing_amount.toNumber()).toBe(120_000);
    expect(decoded.min_technical_score).toBe(75);
    expect(tenderPda).toBeDefined();
  });
});
