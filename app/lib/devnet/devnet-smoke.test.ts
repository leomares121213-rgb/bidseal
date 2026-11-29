/**
 * Read-only smoke test against the real Solana devnet: the deployed program's Tender and Bid
 * accounts decode with this app's IDL, and the history the pages show can be read from the
 * public RPC. Sends nothing.
 *
 * Skipped unless BIDSEAL_DEVNET_SMOKE is set:
 *   BIDSEAL_DEVNET_SMOKE=1 npx vitest run lib/devnet/devnet-smoke.test.ts
 */

import { describe, expect, it } from "vitest";
import { Connection, PublicKey } from "@solana/web3.js";
import { fetchAllTenders, fetchBidsForTender, fetchProgramStatus } from "./accounts";
import { fetchChainUnixTime } from "./clock";
import { DEVNET_GENESIS_HASH, DEVNET_RPC_URL } from "./config";
import { fetchBidSealHistory } from "./history";
import { getDevnetPhase } from "./phase";

describe.skipIf(!process.env.BIDSEAL_DEVNET_SMOKE)("deployed program on devnet (read-only)", () => {
  const connection = new Connection(process.env.BIDSEAL_DEVNET_RPC ?? DEVNET_RPC_URL, "confirmed");

  it(
    "decodes every tender and its bids, and reads a tender's history",
    async () => {
      expect(await connection.getGenesisHash()).toBe(DEVNET_GENESIS_HASH);
      expect(await fetchProgramStatus(connection)).toEqual({ deployed: true, executable: true });
      const now = await fetchChainUnixTime(connection);
      expect(now).not.toBeNull();

      const tenders = await fetchAllTenders(connection);
      expect(tenders.length).toBeGreaterThan(0);
      const rows = [];
      for (const tender of tenders) {
        const bids = await fetchBidsForTender(connection, new PublicKey(tender.address));
        expect(bids.length).toBe(tender.commitCount);
        rows.push({
          address: tender.address,
          title: tender.title.slice(0, 40),
          phase: getDevnetPhase(tender, now!),
          bids: tender.commitCount,
          revealed: tender.revealedCount,
          winner: tender.winner?.slice(0, 6) ?? "",
          clearing: tender.clearingAmount.toString(),
          commitUntil: new Date(tender.commitDeadline * 1000).toISOString(),
        });
      }
      console.table(rows);

      // History through the same paced reads as the pages (the public RPC allows ~10 per 10 s).
      const finalized = tenders.find((t) => t.status === "Finalized") ?? tenders[0];
      let history = await fetchBidSealHistory(connection, new PublicKey(finalized.address), { limit: 20 });
      for (let round = 0; history.pending > 0 && round < 10; round++) {
        history = await fetchBidSealHistory(connection, new PublicKey(finalized.address), { limit: 20 });
      }
      expect(history.pending).toBe(0);
      expect(history.records.length).toBeGreaterThan(0);
      expect(history.records.every((record) => record.actions.every((a) => a.instruction !== "unknown"))).toBe(true);
      console.log(
        `history of ${finalized.address}:`,
        history.records.map((r) => `${r.ok ? "ok" : "FAILED"} ${r.actions.map((a) => a.instruction).join("+")}`),
      );
    },
    180_000,
  );
});
