/**
 * Program-derived addresses used by the devnet flow.
 *   tender: ["tender", issuer, tender_id as u64 little-endian]
 *   bid:    ["bid", tender, bidder]
 */

import { PublicKey } from "@solana/web3.js";
import { u64ToLeBytes } from "@/lib/crypto";
import { DEVNET_PROGRAM_ID } from "./config";

const TENDER_SEED = new TextEncoder().encode("tender");
const BID_SEED = new TextEncoder().encode("bid");

export function findTenderPda(
  issuer: PublicKey,
  tenderId: bigint,
  programId: PublicKey = DEVNET_PROGRAM_ID,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [TENDER_SEED, issuer.toBytes(), u64ToLeBytes(tenderId)],
    programId,
  )[0];
}

export function findBidPda(
  tender: PublicKey,
  bidder: PublicKey,
  programId: PublicKey = DEVNET_PROGRAM_ID,
): PublicKey {
  return PublicKey.findProgramAddressSync([BID_SEED, tender.toBytes(), bidder.toBytes()], programId)[0];
}

/** Parses a base58 address; returns null instead of throwing on bad input. */
export function parsePublicKey(value: string | null | undefined): PublicKey | null {
  if (!value) return null;
  try {
    const trimmed = value.trim();
    const key = new PublicKey(trimmed);
    return key.toBase58() === trimmed ? key : null;
  } catch {
    return null;
  }
}

/** A tender id that is unique per issuer in practice: milliseconds * 1000 + random. */
export function newTenderId(nowMs: number = Date.now()): bigint {
  const random = BigInt(Math.floor(Math.random() * 1000));
  return BigInt(Math.floor(nowMs)) * 1000n + random;
}
