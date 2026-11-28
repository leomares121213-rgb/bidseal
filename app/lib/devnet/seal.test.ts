import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { computeBidCommitmentHex, sha256Hex } from "@/lib/crypto";
import {
  checkReceiptAgainstBid,
  loadReceipt,
  parseBidAmount,
  parseDevnetReceipt,
  receiptFileName,
  receiptJson,
  findReceiptForBid,
  loadReceipts,
  receiptStorageKey,
  removeReceipt,
  saveReceipt,
  sealDevnetBid,
  type KeyValueStore,
} from "./seal";

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const vector = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../../docs/seal-test-vector.json"), "utf8"),
) as { tender: string; bidder: string; amount: string; proposal_hash: string; salt: string; commitment: string };

describe("devnet sealing and receipts", () => {
  it("seals with BIDSEAL_BID_V1 and reproduces the Rust test vector", () => {
    const receipt = sealDevnetBid({
      tender: vector.tender,
      tenderTitle: "Vector",
      bidder: vector.bidder,
      amount: BigInt(vector.amount),
      currency: "USDC",
      proposalSummary: "ignored when a hash is given",
      proposalHashHex: vector.proposal_hash,
      technicalSummary: "ISO certified",
      saltHex: vector.salt,
      now: new Date("2026-11-29T07:00:00Z"),
    });
    expect(receipt.commitment).toBe(vector.commitment);
    expect(receipt.cluster).toBe("devnet");
    expect(receipt.technicalHash).toBe(sha256Hex("ISO certified"));
    expect(receipt.sealedAtIso).toBe("2026-11-29T07:00:00.000Z");
  });

  it("uses a fresh random salt and hashes the offer text by default", () => {
    const base = {
      tender: vector.tender,
      tenderTitle: "T",
      bidder: vector.bidder,
      amount: 10n,
      currency: "USDC",
      proposalSummary: "  my offer  ",
      technicalSummary: "dossier",
    };
    const a = sealDevnetBid(base);
    const b = sealDevnetBid(base);
    expect(a.salt).not.toBe(b.salt);
    expect(a.salt).toMatch(/^[0-9a-f]{64}$/);
    expect(a.proposalHash).toBe(sha256Hex("my offer"));
    expect(a.commitment).toBe(
      computeBidCommitmentHex({
        tender: base.tender,
        bidder: base.bidder,
        amount: 10n,
        proposalHashHex: a.proposalHash,
        saltHex: a.salt,
      }),
    );
  });

  it("round-trips a receipt through JSON, storage and the self-check", () => {
    const store = memoryStore();
    const receipt = sealDevnetBid({
      tender: vector.tender,
      tenderTitle: "T",
      bidder: vector.bidder,
      amount: 1234n,
      currency: "USDC",
      proposalSummary: "offer",
      technicalSummary: "dossier",
    });
    expect(saveReceipt(store, receipt)).toBe(true);
    expect([...store.data.keys()]).toEqual([receiptStorageKey(vector.tender, vector.bidder)]);
    expect(loadReceipt(store, vector.tender, vector.bidder)).toEqual(receipt);
    expect(loadReceipt(store, vector.tender, vector.tender)).toBeNull();
    expect(parseDevnetReceipt(receiptJson(receipt))).toEqual(receipt);
    expect(receiptFileName(receipt)).toMatch(/^bidseal-devnet-receipt-\w{8}-\w{8}\.json$/);

    const tampered = JSON.stringify({ ...receipt, amount: "1235" });
    expect(() => parseDevnetReceipt(tampered)).toThrow(/self-check/);

    removeReceipt(store, vector.tender, vector.bidder);
    expect(loadReceipt(store, vector.tender, vector.bidder)).toBeNull();
    expect(saveReceipt(null, receipt)).toBe(false);
  });

  it("keeps earlier attempts so a retried commit never loses the receipt that matches the chain", () => {
    const store = memoryStore();
    const seal = () =>
      sealDevnetBid({
        tender: vector.tender,
        tenderTitle: "T",
        bidder: vector.bidder,
        amount: 500n,
        currency: "USDC",
        proposalSummary: "offer",
        technicalSummary: "dossier",
      });
    const first = seal();
    const retry = seal();
    saveReceipt(store, first);
    saveReceipt(store, retry);
    saveReceipt(store, retry);
    expect(loadReceipts(store, vector.tender, vector.bidder).map((r) => r.commitment)).toEqual([
      first.commitment,
      retry.commitment,
    ]);
    expect(loadReceipt(store, vector.tender, vector.bidder)?.commitment).toBe(retry.commitment);
    const onChain = { tender: vector.tender, bidder: vector.bidder, commitmentHex: first.commitment.toUpperCase() };
    expect(findReceiptForBid(store, onChain)?.salt).toBe(first.salt);
    expect(findReceiptForBid(store, { ...onChain, commitmentHex: "00".repeat(32) })).toBeNull();
    store.setItem(receiptStorageKey(vector.tender, vector.bidder), "{not json");
    expect(loadReceipts(store, vector.tender, vector.bidder)).toEqual([]);
  });

  it("checks a receipt against the on-chain bid", () => {
    const receipt = { tender: "T", bidder: "B", commitment: "AB".repeat(32) };
    expect(checkReceiptAgainstBid(receipt, { tender: "T", bidder: "B", commitmentHex: "ab".repeat(32) })).toBe("match");
    expect(checkReceiptAgainstBid(receipt, { tender: "X", bidder: "B", commitmentHex: "ab".repeat(32) })).toBe("wrong-tender");
    expect(checkReceiptAgainstBid(receipt, { tender: "T", bidder: "X", commitmentHex: "ab".repeat(32) })).toBe("wrong-bidder");
    expect(checkReceiptAgainstBid(receipt, { tender: "T", bidder: "B", commitmentHex: "cd".repeat(32) })).toBe(
      "wrong-commitment",
    );
  });

  it("parses user-typed amounts as whole u64 values", () => {
    expect(parseBidAmount("12,500")).toBe(12_500n);
    expect(parseBidAmount(" 7 000 ")).toBe(7_000n);
    expect(parseBidAmount("0")).toBeNull();
    expect(parseBidAmount("1.5")).toBeNull();
    expect(parseBidAmount("-3")).toBeNull();
    expect(parseBidAmount("18446744073709551616")).toBeNull();
    expect(parseBidAmount("18446744073709551615")).toBe(18_446_744_073_709_551_615n);
  });
});
