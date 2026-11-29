/**
 * End-to-end test of the live devnet client against the COMPILED BidSeal program on a local
 * validator: the same code the /devnet pages run (form validation, sealing, IDL-built
 * instructions, simulate -> sign -> send -> confirm, account decoding, history), with keypairs
 * standing in for Phantom. Takes about 5 minutes because every phase lasts at least 60 s.
 *
 * Skipped unless BIDSEAL_LOCAL_RPC is set. To run it (a large --limit-ledger-size keeps the
 * whole history readable; the default purges slots older than a few minutes):
 *   solana-test-validator --reset --limit-ledger-size 50000000 --rpc-port 18899 --faucet-port 19900 \
 *     --bpf-program 756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb ../target/deploy/bidseal.so
 *   BIDSEAL_LOCAL_RPC=http://127.0.0.1:18899 npx vitest run lib/devnet/localnet-e2e.test.ts
 */

import { describe, expect, it } from "vitest";
import { Connection, Keypair, LAMPORTS_PER_SOL, type PublicKey, type Transaction } from "@solana/web3.js";
import { fetchAllTenders, fetchBid, fetchBidsForTender, fetchProgramStatus, fetchTender } from "./accounts";
import { fetchChainUnixTime } from "./clock";
import { CREATE_TENDER_DEFAULTS, validateCreateTenderForm } from "./create";
import { fetchBidSealHistory } from "./history";
import {
  commitBidIx,
  confirmTechnicalScoreIx,
  createTenderIx,
  finalizeTenderIx,
  proposeTechnicalScoreIx,
  revealBidIx,
} from "./instructions";
import { getDevnetPhase } from "./phase";
import { checkReceiptAgainstBid, sealDevnetBid, textHashHex, type DevnetSealReceipt } from "./seal";
import { DevnetTxError, sendDevnetTransaction, type TxStage } from "./tx";

const RPC = process.env.BIDSEAL_LOCAL_RPC;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!RPC)("live client against the compiled program (local validator)", () => {
  const connection = new Connection(RPC ?? "http://127.0.0.1:8899", "confirmed");
  const [issuer, auditor, helper, ...bidders] = Array.from({ length: 6 }, () => Keypair.generate());

  const signerOf = (keypair: Keypair) => ({
    publicKey: keypair.publicKey,
    signTransaction: async (tx: Transaction) => {
      tx.partialSign(keypair);
      return tx;
    },
  });

  async function send(signer: Keypair, name: string, build: () => ReturnType<typeof commitBidIx>[]) {
    const stages: TxStage[] = [];
    const result = await sendDevnetTransaction({
      connection,
      signer: signerOf(signer),
      instructions: build(),
      instructionName: name,
      onStage: (stage) => stages.push(stage),
    });
    expect(stages).toEqual(["simulating", "signing", "sending", "confirming", "confirmed"]);
    return result.signature;
  }

  /** Sends a transaction the program must refuse; returns the decoded error name. */
  async function refused(signer: Keypair, name: string, build: () => ReturnType<typeof commitBidIx>[]) {
    try {
      await send(signer, name, build);
    } catch (err) {
      expect(err).toBeInstanceOf(DevnetTxError);
      const failure = err as DevnetTxError;
      // Refused in simulation: no wallet prompt and no transaction sent.
      expect(failure.stage).toBe("simulating");
      expect(failure.signature).toBeUndefined();
      return failure.info.name;
    }
    throw new Error(`${name} was expected to fail`);
  }

  async function waitForChainTime(target: number) {
    for (;;) {
      const now = await fetchChainUnixTime(connection);
      if (now !== null && now >= target) return now;
      await sleep(2_000);
    }
  }

  async function fund(key: PublicKey) {
    const signature = await connection.requestAirdrop(key, 2 * LAMPORTS_PER_SOL);
    const latest = await connection.getLatestBlockhash("confirmed");
    await connection.confirmTransaction({ signature, ...latest }, "confirmed");
  }

  it(
    "creates, seals, scores, reveals and finalizes a records-only tender",
    async () => {
      expect(await fetchProgramStatus(connection)).toEqual({ deployed: true, executable: true });
      await Promise.all([issuer, auditor, helper, ...bidders].map((k) => fund(k.publicKey)));

      // 1. Create through the same form validation as /devnet/new (shortest accepted windows).
      const chainNow = await fetchChainUnixTime(connection);
      expect(chainNow).not.toBeNull();
      const form = validateCreateTenderForm(
        {
          ...CREATE_TENDER_DEFAULTS,
          title: "E2E: office IT support",
          requirements: "12 months of IT support",
          auditor: auditor.publicKey.toBase58(),
          maxAmount: "60,000",
          minTechnicalScore: "60",
          commitMinutes: "2",
          reviewMinutes: "1",
          revealMinutes: "1",
        },
        issuer.publicKey,
        chainNow!,
      );
      if (!form.ok) throw new Error(JSON.stringify(form.errors));
      const { instruction, tender } = createTenderIx(issuer.publicKey, form.params);
      await send(issuer, "create_tender", () => [instruction]);

      const created = await fetchTender(connection, tender);
      expect(created).toMatchObject({
        title: "E2E: office IT support",
        issuer: issuer.publicKey.toBase58(),
        auditor: auditor.publicKey.toBase58(),
        relayer: null,
        recordsOnly: true,
        mode: "LowestBidWins",
        maxAmount: 60_000n,
        minTechnicalScore: 60,
        status: "Active",
        commitDeadline: form.params.commitDeadline,
      });
      expect(getDevnetPhase(created!, chainNow!)).toBe("Commit");
      expect((await fetchAllTenders(connection)).some((t) => t.address === tender.toBase58())).toBe(true);

      // 2. Insiders cannot bid; refused in simulation before any wallet prompt.
      const insiderSeal = sealDevnetBid({
        tender: tender.toBase58(),
        tenderTitle: "x",
        bidder: issuer.publicKey.toBase58(),
        amount: 1n,
        currency: "USDC",
        proposalSummary: "x",
        technicalSummary: "x",
      });
      expect(
        await refused(issuer, "commit_bid", () => [
          commitBidIx({
            bidder: issuer.publicKey,
            tender,
            commitmentHex: insiderSeal.commitment,
            technicalHashHex: insiderSeal.technicalHash,
          }),
        ]),
      ).toBe("InsiderCannotBid");

      // 3. Three sealed bids (amount, offer and salt stay in the receipts).
      const offers = [
        { amount: 48_500n, score: 82 },
        { amount: 51_200n, score: 74 },
        { amount: 45_900n, score: 55 },
      ];
      const receipts: DevnetSealReceipt[] = [];
      for (const [index, bidder] of bidders.entries()) {
        const receipt = sealDevnetBid({
          tender: tender.toBase58(),
          tenderTitle: created!.title,
          bidder: bidder.publicKey.toBase58(),
          amount: offers[index].amount,
          currency: created!.currency,
          proposalSummary: `Offer ${index + 1}`,
          technicalSummary: `Dossier ${index + 1}`,
        });
        receipts.push(receipt);
        await send(bidder, "commit_bid", () => [
          commitBidIx({
            bidder: bidder.publicKey,
            tender,
            commitmentHex: receipt.commitment,
            technicalHashHex: receipt.technicalHash,
          }),
        ]);
        const onChain = await fetchBid(connection, tender, bidder.publicKey);
        expect(onChain?.status).toBe("Committed");
        expect(checkReceiptAgainstBid(receipt, onChain!)).toBe("match");
      }
      expect(
        await refused(bidders[0], "commit_bid", () => [
          commitBidIx({
            bidder: bidders[0].publicKey,
            tender,
            commitmentHex: receipts[1].commitment,
            technicalHashHex: receipts[1].technicalHash,
          }),
        ]),
      ).toBe("BidAlreadyCommitted");

      // 4. Blind technical scores: issuer proposes, auditor co-signs; a co-signed score is final.
      for (const [index, bidder] of bidders.entries()) {
        const evidenceHashHex = textHashHex(`Evaluation ${index + 1}`);
        const score = offers[index].score;
        await send(issuer, "propose_technical_score", () => [
          proposeTechnicalScoreIx({ issuer: issuer.publicKey, tender, bidder: bidder.publicKey, score, evidenceHashHex }),
        ]);
        await send(auditor, "confirm_technical_score", () => [
          confirmTechnicalScoreIx({ auditor: auditor.publicKey, tender, bidder: bidder.publicKey, score, evidenceHashHex }),
        ]);
      }
      expect(
        await refused(issuer, "propose_technical_score", () => [
          proposeTechnicalScoreIx({
            issuer: issuer.publicKey,
            tender,
            bidder: bidders[2].publicKey,
            score: 99,
            evidenceHashHex: textHashHex("raise it"),
          }),
        ]),
      ).toBe("TechnicalScoreAlreadyConfirmed");
      expect(
        await refused(helper, "propose_technical_score", () => [
          proposeTechnicalScoreIx({
            issuer: helper.publicKey,
            tender,
            bidder: bidders[1].publicKey,
            score: 1,
            evidenceHashHex: textHashHex("not the issuer"),
          }),
        ]),
      ).toBe("UnauthorizedIssuer");
      const revealOf = (index: number, signer: Keypair, salt = receipts[index].salt) => () => [
        revealBidIx({
          signer: signer.publicKey,
          bidder: bidders[index].publicKey,
          tender,
          amount: BigInt(receipts[index].amount),
          proposalHashHex: receipts[index].proposalHash,
          saltHex: salt,
        }),
      ];
      expect(await refused(bidders[0], "reveal_bid", revealOf(0, bidders[0]))).toBe("RevealNotOpen");

      // 5. Reveal window: own reveals, a permissionless reveal by a helper, and a wrong salt refused.
      await waitForChainTime(form.params.revealStart);
      expect(
        await refused(issuer, "propose_technical_score", () => [
          proposeTechnicalScoreIx({
            issuer: issuer.publicKey,
            tender,
            bidder: bidders[0].publicKey,
            score: 10,
            evidenceHashHex: textHashHex("too late"),
          }),
        ]),
      ).toBe("CannotScoreAfterRevealStart");
      // The same attempt sent without the pre-check lands as a failed transaction ("test the lock").
      let lateAttempt: DevnetTxError | null = null;
      try {
        await sendDevnetTransaction({
          connection,
          signer: signerOf(issuer),
          instructions: [
            proposeTechnicalScoreIx({
              issuer: issuer.publicKey,
              tender,
              bidder: bidders[2].publicKey,
              score: 100,
              evidenceHashHex: textHashHex("late"),
            }),
          ],
          instructionName: "propose_technical_score",
          skipSimulation: true,
        });
      } catch (err) {
        lateAttempt = err as DevnetTxError;
      }
      expect(lateAttempt).toBeInstanceOf(DevnetTxError);
      expect(lateAttempt!.stage).toBe("confirming");
      expect(lateAttempt!.signature).toBeTruthy();
      expect(lateAttempt!.info.name).toBe("CannotScoreAfterRevealStart");
      expect((await fetchBid(connection, tender, bidders[2].publicKey))?.techScore).toBe(55);
      expect(await refused(bidders[2], "reveal_bid", revealOf(2, bidders[2], "00".repeat(31) + "01"))).toBe(
        "CommitmentMismatch",
      );
      await send(bidders[0], "reveal_bid", revealOf(0, bidders[0]));
      await send(helper, "reveal_bid", revealOf(1, helper));
      await send(bidders[2], "reveal_bid", revealOf(2, bidders[2]));
      expect(await refused(helper, "finalize_tender", () => [finalizeTenderIx({ caller: helper.publicKey, tender })])).toBe(
        "RevealStillOpen",
      );

      // 6. Anyone finalizes after the deadline; the program's result is read back.
      await waitForChainTime(form.params.revealDeadline);
      await send(helper, "finalize_tender", () => [finalizeTenderIx({ caller: helper.publicKey, tender })]);
      const final = await fetchTender(connection, tender);
      expect(final).toMatchObject({
        status: "Finalized",
        commitCount: 3,
        revealedCount: 3,
        eligibleRevealedCount: 2,
        hasWinner: true,
        winner: bidders[0].publicKey.toBase58(),
        winningAmount: 48_500n,
        hasRunnerUp: true,
        runnerUpAmount: 51_200n,
        clearingAmount: 48_500n,
      });
      const bids = await fetchBidsForTender(connection, tender);
      expect(bids.map((b) => [b.status, b.techScored, b.techScore, b.meetsTechScore])).toEqual([
        ["Revealed", true, 82, true],
        ["Revealed", true, 74, true],
        ["Revealed", true, 55, false],
      ]);

      // 7. History, as shown on the tender page and in a wallet's history.
      const readAll = async (address: PublicKey, limit: number) => {
        for (let round = 0; round < 20; round++) {
          const { records, pending } = await fetchBidSealHistory(connection, address, { limit, budget: 50, gapMs: 0 });
          if (pending === 0) return records;
          await sleep(500);
        }
        throw new Error("history never finished loading");
      };
      const tenderHistory = await readAll(tender, 20);
      const labels = tenderHistory.map((r) => r.actions[0].instruction).sort();
      expect(labels).toEqual(
        [
          "commit_bid",
          "commit_bid",
          "commit_bid",
          "confirm_technical_score",
          "confirm_technical_score",
          "confirm_technical_score",
          "create_tender",
          "finalize_tender",
          "propose_technical_score",
          "propose_technical_score",
          "propose_technical_score",
          "propose_technical_score",
          "reveal_bid",
          "reveal_bid",
          "reveal_bid",
        ].sort(),
      );
      const failed = tenderHistory.filter((r) => !r.ok);
      expect(failed.map((r) => [r.signature, r.error?.name])).toEqual([
        [lateAttempt!.signature, "CannotScoreAfterRevealStart"],
      ]);
      const helperHistory = await readAll(helper.publicKey, 15);
      expect(helperHistory.map((r) => r.actions[0].instruction).sort()).toEqual(["finalize_tender", "reveal_bid"]);
      expect(helperHistory.find((r) => r.actions[0].instruction === "reveal_bid")?.actions[0].accounts.bidder).toBe(
        bidders[1].publicKey.toBase58(),
      );
    },
    8 * 60_000,
  );
});
