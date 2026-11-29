import { beforeEach, describe, expect, it } from "vitest";
import { Keypair, type Connection } from "@solana/web3.js";
import bs58 from "bs58";
import { DEVNET_PROGRAM_ID } from "./config";
import { actionsFromInstructions, clearHistoryCache, fetchBidSealHistory, rememberTransaction } from "./history";
import { idlErrorByName } from "./idl";
import { commitBidIx, finalizeTenderIx } from "./instructions";
import { findTenderPda } from "./pda";

const bidder = Keypair.generate().publicKey;
const tender = findTenderPda(Keypair.generate().publicKey, 9n);
const commit = commitBidIx({ bidder, tender, commitmentHex: "11".repeat(32), technicalHashHex: "22".repeat(32) });
const finalize = finalizeTenderIx({ caller: bidder, tender });
const windowClosed = { InstructionError: [0, { Custom: idlErrorByName("CommitWindowClosed")!.code }] };

function parsedTx(ix: typeof commit, err: unknown = null) {
  return {
    blockTime: 1_764_400_000,
    meta: { err, logMessages: [] as string[] },
    transaction: {
      message: {
        accountKeys: [{ pubkey: bidder }],
        instructions: [{ programId: DEVNET_PROGRAM_ID, accounts: ix.keys.map((k) => k.pubkey), data: bs58.encode(ix.data) }],
      },
    },
  };
}

/**
 * A fake Connection serving `count` signatures. Index `failedIndex` is a rejected commit, the
 * rest are finalize calls. After `rateLimitAfter` reads it answers like the public RPC: 429.
 */
function fakeConnection(count: number, failedIndex: number, rateLimitAfter = Infinity) {
  const reads: string[] = [];
  const signatures = Array.from({ length: count }, (_, i) => ({
    signature: `sig-${i}`,
    slot: 1000 - i,
    blockTime: 1_764_400_000 - i,
    err: i === failedIndex ? windowClosed : null,
  }));
  let allowed = rateLimitAfter;
  const connection = {
    getSignaturesForAddress: async (_address: unknown, options: { limit: number }) => signatures.slice(0, options.limit),
    getParsedTransaction: async (sig: string) => {
      if (allowed <= 0) throw new Error('429 Too Many Requests: {"message":"Too many requests for a specific RPC call"}');
      allowed -= 1;
      reads.push(sig);
      const index = Number(sig.split("-").pop());
      return index === failedIndex ? parsedTx(commit, windowClosed) : parsedTx(finalize);
    },
    getParsedTransactions: async () => {
      throw new Error("batched getTransaction is refused by the public devnet RPC");
    },
  } as unknown as Connection;
  return { connection, reads, resetLimit: () => (allowed = Infinity) };
}

describe("on-chain history under the public RPC's limits", () => {
  beforeEach(() => clearHistoryCache());

  it("reads one transaction at a time within a budget, then continues, never re-reading", async () => {
    const { connection, reads } = fakeConnection(12, 4);
    const first = await fetchBidSealHistory(connection, bidder, { limit: 12, budget: 5, gapMs: 0 });
    expect(reads).toHaveLength(5);
    expect(first.pending).toBe(7);
    expect(first.records).toHaveLength(5);

    const second = await fetchBidSealHistory(connection, bidder, { limit: 12, budget: 50, gapMs: 0 });
    expect(second.pending).toBe(0);
    expect(second.records).toHaveLength(12);
    expect(reads).toHaveLength(12);

    const failed = second.records[4];
    expect(failed.ok).toBe(false);
    expect(failed.actions[0].instruction).toBe("commit_bid");
    expect(failed.error).toMatchObject({ kind: "program", name: "CommitWindowClosed" });
    expect(second.records[0]).toMatchObject({ ok: true, error: undefined, feePayer: bidder.toBase58() });
    expect(second.records[0].actions[0]).toMatchObject({ instruction: "finalize_tender", label: "Finalize tender" });
    expect(second.records[0].actions[0].accounts.tender).toBe(tender.toBase58());

    await fetchBidSealHistory(connection, bidder, { limit: 12, budget: 50, gapMs: 0 });
    expect(reads).toHaveLength(12);
  });

  it("stops at the first rate-limit answer and reports the rest as pending", async () => {
    const { connection, reads, resetLimit } = fakeConnection(8, -1, 3);
    const limited = await fetchBidSealHistory(connection, bidder, { limit: 8, budget: 8, gapMs: 0 });
    expect(reads).toHaveLength(3);
    expect(limited).toMatchObject({ pending: 5 });
    resetLimit();
    const rest = await fetchBidSealHistory(connection, bidder, { limit: 8, budget: 8, gapMs: 0 });
    expect(rest).toMatchObject({ pending: 0 });
    expect(rest.records).toHaveLength(8);
  });

  it("shows this app's own confirmed actions without reading them back", async () => {
    const { connection, reads } = fakeConnection(1, -1);
    rememberTransaction("sig-0", { actions: actionsFromInstructions([commit]), feePayer: bidder.toBase58(), failed: false });
    const history = await fetchBidSealHistory(connection, bidder, { limit: 1, gapMs: 0 });
    expect(reads).toHaveLength(0);
    expect(history.records[0].actions[0]).toMatchObject({ instruction: "commit_bid", label: "Commit sealed bid" });
    expect(history.records[0].actions[0].accounts.bidder).toBe(bidder.toBase58());
  });
});
