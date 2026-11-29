import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { DEVNET_PROGRAM_ID } from "./config";
import { PROGRAM_ERROR_TEXT, decodeDevnetError } from "./errors";
import { extractBidSealActions } from "./history";
import { DEVNET_IDL, idlErrorByName } from "./idl";
import { commitBidIx } from "./instructions";
import { findTenderPda } from "./pda";

const code = (name: string) => {
  const found = idlErrorByName(name);
  if (!found) throw new Error(`IDL has no error ${name}`);
  return found.code;
};

describe("plain-language error decoding", () => {
  it("decodes program errors from simulation results by name", () => {
    const info = decodeDevnetError(new Error("Simulation failed"), {
      transactionError: { InstructionError: [0, { Custom: code("CommitWindowClosed") }] },
    });
    expect(info).toMatchObject({ kind: "program", name: "CommitWindowClosed" });
    expect(info.detail).toMatch(/Bidding has closed/);
  });

  it("decodes Anchor log lines and hex codes from send errors", () => {
    const fromLogs = decodeDevnetError(new Error("failed"), {
      logs: [
        `Program log: AnchorError occurred. Error Code: InsiderCannotBid. Error Number: ${code("InsiderCannotBid")}. Error Message: Insiders cannot bid.`,
      ],
    });
    expect(fromLogs.name).toBe("InsiderCannotBid");
    expect(fromLogs.detail).toMatch(/cannot bid on their own tender/);

    const hex = code("CommitmentMismatch").toString(16);
    const fromMessage = decodeDevnetError(
      new Error(`Transaction simulation failed: Error processing Instruction 0: custom program error: 0x${hex}`),
    );
    expect(fromMessage.name).toBe("CommitmentMismatch");
    expect(fromMessage.detail).toMatch(/receipt/);
  });

  it("explains Anchor framework errors", () => {
    const info = decodeDevnetError(new Error("x"), { transactionError: { InstructionError: [0, { Custom: 3012 }] } });
    expect(info).toMatchObject({ kind: "anchor", name: "AccountNotInitialized" });
  });

  it("recognises a second bid from the same wallet (BidAlreadyCommitted)", () => {
    const info = decodeDevnetError(new Error("x"), {
      transactionError: { InstructionError: [0, { Custom: code("BidAlreadyCommitted") }] },
      instruction: "commit_bid",
    });
    expect(info).toMatchObject({ kind: "program", name: "BidAlreadyCommitted" });
    expect(info.detail).toMatch(/already has a sealed bid/);
  });

  it("recognises an existing tender id (system program 'already in use')", () => {
    const info = decodeDevnetError(new Error("x"), {
      transactionError: { InstructionError: [0, { Custom: 0 }] },
      logs: [
        "Allocate: account Address { address: abc, base: None } already in use",
        "Program 11111111111111111111111111111111 failed: custom program error: 0x0",
      ],
      instruction: "create_tender",
    });
    expect(info.detail).toMatch(/already exists for this issuer/);
  });

  it("explains the codes added by the security fixes", () => {
    const final = decodeDevnetError(new Error("x"), {
      transactionError: { InstructionError: [0, { Custom: code("TechnicalScoreAlreadyConfirmed") }] },
    });
    expect(final.detail).toMatch(/co-signed score is final/);
    const window = decodeDevnetError(new Error("x"), {
      transactionError: { InstructionError: [0, { Custom: code("InvalidWindowLength") }] },
    });
    expect(window.detail).toMatch(/at least 60 seconds/);
  });

  it("has plain-language text for every error in the IDL", () => {
    const missing = (DEVNET_IDL.errors ?? []).filter((e) => !PROGRAM_ERROR_TEXT[e.name]).map((e) => e.name);
    expect(missing).toEqual([]);
  });

  it("handles wallet rejection, missing SOL, expiry and rate limits", () => {
    const rejected = Object.assign(new Error("User rejected the request."), { name: "WalletSignTransactionError" });
    expect(decodeDevnetError(rejected).kind).toBe("wallet");
    expect(decodeDevnetError(new Error("Simulation failed"), { transactionError: "AccountNotFound" }).kind).toBe("funds");
    expect(decodeDevnetError(new Error("TransactionExpired: block height exceeded")).kind).toBe("network");
    expect(decodeDevnetError(new Error("429 Too Many Requests")).title).toMatch(/busy/);
    expect(decodeDevnetError("weird").kind).toBe("unknown");
  });
});

describe("history labelling", () => {
  it("labels BidSeal instructions in a parsed transaction and names their accounts", () => {
    const bidder = Keypair.generate().publicKey;
    const tender = findTenderPda(Keypair.generate().publicKey, 7n);
    const ix = commitBidIx({ bidder, tender, commitmentHex: "11".repeat(32), technicalHashHex: "22".repeat(32) });
    const parsedTx = {
      transaction: {
        message: {
          instructions: [
            { programId: new PublicKey("ComputeBudget111111111111111111111111111111"), accounts: [], data: "3" },
            { programId: DEVNET_PROGRAM_ID, accounts: ix.keys.map((k) => k.pubkey), data: bs58.encode(ix.data) },
          ],
        },
      },
    } as unknown as Parameters<typeof extractBidSealActions>[0];
    const actions = extractBidSealActions(parsedTx);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ instruction: "commit_bid", label: "Commit sealed bid" });
    expect(actions[0].accounts.tender).toBe(tender.toBase58());
    expect(actions[0].accounts.bidder).toBe(bidder.toBase58());
  });
});
