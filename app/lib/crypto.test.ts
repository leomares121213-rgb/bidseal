import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  amountMeetsBounds,
  buildBidCommitment,
  computeBidCommitmentHex,
  computeClearingAmount,
  isBetterBid,
  parseSealReceipt,
  sha256Hex,
} from "./crypto";

describe("BidSeal cryptographic parity with Rust Anchor program", () => {
  it("reproduces the exact 150-byte BIDSEAL_BID_V1 commitment vector written by cargo test", () => {
    const vectorPath = path.resolve(__dirname, "../../docs/seal-test-vector.json");
    const vector = JSON.parse(fs.readFileSync(vectorPath, "utf8")) as {
      domain: string;
      tender: string;
      bidder: string;
      amount: string;
      proposal_hash: string;
      salt: string;
      commitment: string;
    };

    expect(vector.domain).toBe("BIDSEAL_BID_V1");

    const result = buildBidCommitment({
      tender: vector.tender,
      bidder: vector.bidder,
      amount: BigInt(vector.amount),
      proposalHashHex: vector.proposal_hash,
      saltHex: vector.salt,
    });

    expect(result.preimageBytes).toBe(150);
    expect(result.commitmentHex).toBe(vector.commitment);

    // 1-unit tamper changes digest completely
    const tampered = computeBidCommitmentHex({
      tender: vector.tender,
      bidder: vector.bidder,
      amount: BigInt(vector.amount) + 1n,
      proposalHashHex: vector.proposal_hash,
      saltHex: vector.salt,
    });
    expect(tampered).not.toBe(vector.commitment);
  });

  it("enforces deterministic LowestBidWins, HighestBidWins, VickreySecondPrice, and slot tie-breaking", () => {
    const k1 = "11111111111111111111111111111112";
    const k2 = "11111111111111111111111111111113";

    expect(
      isBetterBid({
        mode: "LowestBidWins",
        candidateAmount: 99n,
        candidateSlot: 500n,
        candidateBidder: k2,
        hasCurrent: true,
        currentAmount: 100n,
        currentSlot: 100n,
        currentBidder: k1,
      }),
    ).toBe(true);

    for (const mode of ["HighestBidWins", "VickreySecondPrice"] as const) {
      expect(
        isBetterBid({
          mode,
          candidateAmount: 101n,
          candidateSlot: 500n,
          candidateBidder: k2,
          hasCurrent: true,
          currentAmount: 100n,
          currentSlot: 100n,
          currentBidder: k1,
        }),
      ).toBe(true);
    }

    // Same price -> earlier committed slot wins
    expect(
      isBetterBid({
        mode: "LowestBidWins",
        candidateAmount: 100n,
        candidateSlot: 99n,
        candidateBidder: k2,
        hasCurrent: true,
        currentAmount: 100n,
        currentSlot: 100n,
        currentBidder: k1,
      }),
    ).toBe(true);

    // Vickrey clearing price logic matches Rust exactly
    expect(
      computeClearingAmount({
        mode: "VickreySecondPrice",
        winningAmount: 150_000n,
        hasRunnerUp: true,
        runnerUpAmount: 120_000n,
        minAmount: 80_000n,
      }),
    ).toBe(120_000n);
    expect(
      computeClearingAmount({
        mode: "VickreySecondPrice",
        winningAmount: 150_000n,
        hasRunnerUp: false,
        runnerUpAmount: 0n,
        minAmount: 80_000n,
      }),
    ).toBe(80_000n);
    expect(
      computeClearingAmount({
        mode: "HighestBidWins",
        winningAmount: 150_000n,
        hasRunnerUp: true,
        runnerUpAmount: 120_000n,
        minAmount: 80_000n,
      }),
    ).toBe(150_000n);
  });

  it("validates bounds and detects tampered BidSeal receipts", () => {
    expect(amountMeetsBounds(500n, 100n, 1000n)).toBe(true);
    expect(amountMeetsBounds(99n, 100n, 1000n)).toBe(false);
    expect(amountMeetsBounds(1001n, 100n, 1000n)).toBe(false);

    const tender = "11111111111111111111111111111112";
    const bidder = "11111111111111111111111111111113";
    const proposalHash = sha256Hex("Spec A");
    const salt = sha256Hex("Secret Salt");
    const commitment = computeBidCommitmentHex({
      tender,
      bidder,
      amount: 12345n,
      proposalHashHex: proposalHash,
      saltHex: salt,
    });

    const validJson = JSON.stringify({
      version: "bidseal-seal-v1",
      tender,
      tenderTitle: "Test",
      bidder,
      amount: "12345",
      currency: "USD",
      proposalSummary: "Spec A",
      proposalHash,
      technicalSummary: "Tech",
      technicalHash: sha256Hex("Tech"),
      salt,
      commitment,
      sealedAtIso: new Date().toISOString(),
    });
    expect(parseSealReceipt(validJson).amount).toBe("12345");

    // Tampered amount inside receipt must be rejected
    const badJson = validJson.replace('"12345"', '"12344"');
    expect(() => parseSealReceipt(badJson)).toThrow(/self-check failed/i);
  });
});
