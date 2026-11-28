import { describe, expect, it } from "vitest";
import { BN, BorshAccountsCoder, type Idl } from "@anchor-lang/core";
import { Keypair, PublicKey } from "@solana/web3.js";
import { sha256Bytes } from "@/lib/crypto";
import {
  BID_BIDDER_OFFSET,
  BID_TENDER_OFFSET,
  TENDER_ISSUER_OFFSET,
  decodeBid,
  decodeTender,
} from "./accounts";
import idlJson from "@/lib/idl/bidseal.json";
import { accountNameFromData } from "./idl";

// Anchor's own coder encodes the fixtures, so these tests cross-check our codec against it.
const anchorCoder = new BorshAccountsCoder(idlJson as unknown as Idl);
const accountsCoder = () => anchorCoder;

const issuer = Keypair.generate().publicKey;
const auditor = Keypair.generate().publicKey;
const bidder = Keypair.generate().publicKey;
const winner = Keypair.generate().publicKey;
const tenderAddress = Keypair.generate().publicKey;
const reqHash = Array.from(sha256Bytes("requirements"));

function rawTender(overrides: Record<string, unknown> = {}) {
  return {
    tender_id: new BN("1764400000123"),
    issuer,
    auditor,
    relayer: PublicKey.default,
    mode: { VickreySecondPrice: {} },
    requirements_hash: reqHash,
    min_amount: new BN(100),
    max_amount: new BN(0),
    min_technical_score: 60,
    bond_mint: PublicKey.default,
    bond_amount: new BN(0),
    commit_deadline: new BN(1_764_400_900),
    reveal_start: new BN(1_764_401_020),
    reveal_deadline: new BN(1_764_401_920),
    status: { Finalized: {} },
    commit_count: 3,
    disqualified_count: 0,
    revealed_count: 3,
    eligible_revealed_count: 2,
    has_winner: true,
    winner,
    winning_amount: new BN("18000000000000000000".slice(0, 19)),
    winning_slot: new BN(123456),
    winning_proposal_hash: reqHash,
    has_runner_up: true,
    runner_up_amount: new BN(95_000),
    clearing_amount: new BN(95_000),
    bump: 254,
    title: "Fibre backbone — lot 2",
    currency: "USDC",
    ...overrides,
  };
}

function rawBid(overrides: Record<string, unknown> = {}) {
  return {
    tender: tenderAddress,
    bidder,
    managed: false,
    commitment: reqHash,
    technical_hash: reqHash,
    committed_at: new BN(1_764_400_100),
    committed_slot: new BN(4242),
    status: { Revealed: {} },
    disqualification_proposed: false,
    disqualification_reason_hash: Array(32).fill(0),
    proposed_tech_score: 72,
    tech_score_proposed: true,
    tech_score_evidence_hash: reqHash,
    tech_score: 72,
    tech_scored: true,
    revealed_amount: new BN(95_000),
    revealed_proposal_hash: reqHash,
    revealed_at: new BN(1_764_401_100),
    meets_bounds: true,
    meets_tech_score: true,
    bond_locked: new BN(0),
    bond_settled: true,
    bump: 253,
    ...overrides,
  };
}

describe("devnet account decoding", () => {
  it("decodes a Tender account into typed fields (bigint amounts, base58 keys)", async () => {
    const data = await accountsCoder().encode("Tender", rawTender());
    expect(accountNameFromData(data)).toBe("Tender");
    const tender = decodeTender(tenderAddress.toBase58(), data);
    expect(tender).toMatchObject({
      address: tenderAddress.toBase58(),
      tenderId: 1_764_400_000_123n,
      issuer: issuer.toBase58(),
      auditor: auditor.toBase58(),
      relayer: null,
      mode: "VickreySecondPrice",
      minAmount: 100n,
      maxAmount: 0n,
      minTechnicalScore: 60,
      bondMint: null,
      bondAmount: 0n,
      recordsOnly: true,
      status: "Finalized",
      commitCount: 3,
      revealedCount: 3,
      eligibleRevealedCount: 2,
      hasWinner: true,
      winner: winner.toBase58(),
      winningAmount: 1_800_000_000_000_000_000n,
      runnerUpAmount: 95_000n,
      clearingAmount: 95_000n,
      title: "Fibre backbone — lot 2",
      currency: "USDC",
      commitDeadline: 1_764_400_900,
      revealStart: 1_764_401_020,
      revealDeadline: 1_764_401_920,
    });
    expect(tender.requirementsHashHex).toHaveLength(64);
  });

  it("puts the issuer where the getProgramAccounts filter looks for it", async () => {
    const data = await accountsCoder().encode("Tender", rawTender({ has_winner: false, winner: PublicKey.default }));
    expect(new PublicKey(data.subarray(TENDER_ISSUER_OFFSET, TENDER_ISSUER_OFFSET + 32)).equals(issuer)).toBe(true);
    expect(decodeTender("x", data).winner).toBeNull();
  });

  it("decodes a Bid account and keeps tender and bidder at the filter offsets", async () => {
    const data = await accountsCoder().encode("Bid", rawBid());
    expect(accountNameFromData(data)).toBe("Bid");
    expect(new PublicKey(data.subarray(BID_TENDER_OFFSET, BID_TENDER_OFFSET + 32)).equals(tenderAddress)).toBe(true);
    expect(new PublicKey(data.subarray(BID_BIDDER_OFFSET, BID_BIDDER_OFFSET + 32)).equals(bidder)).toBe(true);
    const bid = decodeBid("bidAddr", data);
    expect(bid).toMatchObject({
      tender: tenderAddress.toBase58(),
      bidder: bidder.toBase58(),
      managed: false,
      status: "Revealed",
      techScore: 72,
      techScored: true,
      revealedAmount: 95_000n,
      committedSlot: 4242n,
      meetsBounds: true,
      meetsTechScore: true,
    });
  });

  it("refuses data of the wrong account type", async () => {
    const data = await accountsCoder().encode("Bid", rawBid());
    expect(() => decodeTender("x", data)).toThrow();
  });
});
