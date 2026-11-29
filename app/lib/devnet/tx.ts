/**
 * Send pipeline for wallet-signed devnet transactions:
 *   1. build a legacy transaction with a fresh blockhash,
 *   2. simulate it first (no wallet prompt if the program would reject it),
 *   3. ask the wallet to sign only (Phantom never broadcasts, so its selected network
 *      cannot send it to the wrong cluster),
 *   4. broadcast through our devnet RPC and poll until "confirmed" (no WebSocket needed).
 */

import {
  Transaction,
  VersionedTransaction,
  type Connection,
  type PublicKey,
  type TransactionInstruction,
} from "@solana/web3.js";
import bs58 from "bs58";
import { decodeDevnetError, type DevnetErrorInfo } from "./errors";

export type TxStage = "simulating" | "signing" | "sending" | "confirming" | "confirmed" | "failed";

export interface DevnetSigner {
  publicKey: PublicKey;
  signTransaction?: (tx: Transaction) => Promise<Transaction>;
  /** Fallback for wallets without signTransaction. */
  sendTransaction?: (tx: Transaction, connection: Connection, options?: { skipPreflight?: boolean }) => Promise<string>;
}

export class DevnetTxError extends Error {
  readonly info: DevnetErrorInfo;
  readonly signature?: string;
  readonly logs?: string[];
  readonly stage: TxStage;

  constructor(info: DevnetErrorInfo, stage: TxStage, signature?: string, logs?: string[]) {
    super(`${info.title}: ${info.detail}`);
    this.name = "DevnetTxError";
    this.info = info;
    this.stage = stage;
    this.signature = signature;
    this.logs = logs;
  }
}

export interface SendOptions {
  connection: Connection;
  signer: DevnetSigner;
  instructions: TransactionInstruction[];
  /** IDL name of the main instruction, used for clearer error text. */
  instructionName?: string;
  onStage?: (stage: TxStage, detail?: { signature?: string }) => void;
  /** Total time to wait for confirmation. */
  timeoutMs?: number;
  /**
   * Send without the simulation pre-check, so a transaction the program refuses still lands
   * (failed, fee paid) and the refusal is recorded on devnet. Used only to demonstrate a rule.
   */
  skipSimulation?: boolean;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function simulateInstructions(
  connection: Connection,
  feePayer: PublicKey,
  instructions: TransactionInstruction[],
  blockhash: string,
): Promise<{ err: unknown; logs: string[] | null; unitsConsumed?: number }> {
  const tx = new Transaction({ feePayer, recentBlockhash: blockhash }).add(...instructions);
  const versioned = new VersionedTransaction(tx.compileMessage());
  const result = await connection.simulateTransaction(versioned, {
    sigVerify: false,
    replaceRecentBlockhash: true,
    commitment: "confirmed",
  });
  return { err: result.value.err, logs: result.value.logs ?? null, unitsConsumed: result.value.unitsConsumed };
}

/** Polls signature status until confirmed/finalized, failed, expired or timed out. Rebroadcasts while waiting. */
export async function waitForConfirmation(
  connection: Connection,
  signature: string,
  options: { lastValidBlockHeight?: number; rawTransaction?: Uint8Array; timeoutMs?: number } = {},
): Promise<{ err: unknown; slot: number }> {
  const deadline = Date.now() + (options.timeoutMs ?? 90_000);
  let round = 0;
  while (Date.now() < deadline) {
    const { value } = await connection.getSignatureStatuses([signature], { searchTransactionHistory: false });
    const status = value[0];
    if (status) {
      if (status.err) return { err: status.err, slot: status.slot };
      if (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized") {
        return { err: null, slot: status.slot };
      }
    }
    round += 1;
    if (options.rawTransaction && round % 3 === 0) {
      connection.sendRawTransaction(options.rawTransaction, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
    }
    if (options.lastValidBlockHeight !== undefined && round % 5 === 0) {
      const height = await connection.getBlockHeight("confirmed");
      if (height > options.lastValidBlockHeight) {
        // One last look before declaring it expired.
        const last = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
        const final = last.value[0];
        if (final?.err) return { err: final.err, slot: final.slot };
        if (final && final.confirmationStatus !== "processed") return { err: null, slot: final.slot };
        throw new Error("TransactionExpired: block height exceeded before confirmation");
      }
    }
    await sleep(1_000);
  }
  throw new Error("Timed out waiting for confirmation. Check the signature on Explorer before retrying.");
}

async function fetchLogs(connection: Connection, signature: string): Promise<string[] | undefined> {
  try {
    const tx = await connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    return tx?.meta?.logMessages ?? undefined;
  } catch {
    return undefined;
  }
}

/** Signs with the wallet, sends to devnet and waits for "confirmed". Returns the signature. */
export async function sendDevnetTransaction(options: SendOptions): Promise<{ signature: string; slot: number }> {
  const { connection, signer, instructions, instructionName, onStage } = options;
  let stage: TxStage = "simulating";
  let signature: string | undefined;

  try {
    onStage?.("simulating");
    const latest = await connection.getLatestBlockhash("confirmed");
    if (!options.skipSimulation) {
      const simulation = await simulateInstructions(connection, signer.publicKey, instructions, latest.blockhash);
      if (simulation.err) {
        const info = decodeDevnetError(new Error("Simulation failed"), {
          transactionError: simulation.err,
          logs: simulation.logs,
          instruction: instructionName,
        });
        throw new DevnetTxError(info, "simulating", undefined, simulation.logs ?? undefined);
      }
    }

    const tx = new Transaction({
      feePayer: signer.publicKey,
      blockhash: latest.blockhash,
      lastValidBlockHeight: latest.lastValidBlockHeight,
    }).add(...instructions);

    stage = "signing";
    onStage?.("signing");
    let raw: Uint8Array | undefined;
    if (signer.signTransaction) {
      const signed = await signer.signTransaction(tx);
      const first = signed.signatures[0]?.signature;
      if (!first) throw new Error("The wallet returned an unsigned transaction.");
      signature = bs58.encode(first);
      raw = signed.serialize();
      stage = "sending";
      onStage?.("sending", { signature });
      await connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 3 });
    } else if (signer.sendTransaction) {
      stage = "sending";
      onStage?.("sending");
      signature = await signer.sendTransaction(tx, connection, { skipPreflight: true });
    } else {
      throw new Error("This wallet cannot sign transactions.");
    }

    stage = "confirming";
    onStage?.("confirming", { signature });
    const result = await waitForConfirmation(connection, signature, {
      lastValidBlockHeight: latest.lastValidBlockHeight,
      rawTransaction: raw,
      timeoutMs: options.timeoutMs,
    });
    if (result.err) {
      const logs = await fetchLogs(connection, signature);
      const info = decodeDevnetError(new Error("Transaction failed"), {
        transactionError: result.err,
        logs,
        instruction: instructionName,
      });
      throw new DevnetTxError(info, "confirming", signature, logs);
    }
    onStage?.("confirmed", { signature });
    return { signature, slot: result.slot };
  } catch (err) {
    onStage?.("failed", { signature });
    if (err instanceof DevnetTxError) throw err;
    throw new DevnetTxError(decodeDevnetError(err, { instruction: instructionName }), stage, signature);
  }
}
