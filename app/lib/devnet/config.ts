/**
 * Live Solana devnet settings for the real BidSeal flow (Phantom, records-only tenders).
 *
 * Everything under `lib/devnet` talks to the deployed program. The in-browser simulator
 * (`lib/engine.ts`) is separate and never touches the chain.
 */

import { PublicKey } from "@solana/web3.js";
import { config } from "@/lib/config";

/** Genesis hash of Solana devnet. Used to refuse any other cluster. */
export const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

/** RPC used by the devnet pages. Falls back to the app-wide RPC (devnet by default). */
export const DEVNET_RPC_URL =
  process.env.NEXT_PUBLIC_DEVNET_RPC_URL?.trim() || config.rpcUrl || "https://api.devnet.solana.com";

export const DEVNET_PROGRAM_ID = new PublicKey(config.programId);

export const DEVNET_FAUCET_URL = "https://faucet.solana.com";

export const PHANTOM_DOWNLOAD_URL = "https://phantom.com/download";

const EXPLORER = "https://explorer.solana.com";

export function explorerTxUrl(signature: string): string {
  return `${EXPLORER}/tx/${signature}?cluster=devnet`;
}

export function explorerAddressUrl(address: string): string {
  return `${EXPLORER}/address/${address}?cluster=devnet`;
}

/** Rough rent + fee a bidder needs for one sealed bid (Bid account is ~283 bytes). */
export const APPROX_BID_COST_SOL = 0.003;

/** Rough rent + fee an issuer needs to publish one tender (Tender account is ~422 bytes). */
export const APPROX_TENDER_COST_SOL = 0.004;
