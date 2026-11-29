import { Keypair } from "@solana/web3.js";

/**
 * Loads the relayer keypair from `RELAYER_SECRET_KEY` (a JSON array of 64 byte values).
 *
 * Errors never include the value. Before, a malformed secret reached the API response through
 * `JSON.parse`'s error message, which quotes part of its input (review finding S6).
 */
export function loadRelayerKeypair(raw: string | undefined = process.env.RELAYER_SECRET_KEY): Keypair {
  const value = raw?.trim();
  if (!value) {
    throw new Error("RELAYER_SECRET_KEY is not configured on this server.");
  }
  let bytes: Uint8Array | null = null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      Array.isArray(parsed) &&
      parsed.length === 64 &&
      parsed.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 255)
    ) {
      bytes = Uint8Array.from(parsed as number[]);
    }
  } catch {
    bytes = null;
  }
  if (!bytes) {
    throw new Error("RELAYER_SECRET_KEY is malformed: expected a JSON array of 64 numbers (value not shown).");
  }
  try {
    return Keypair.fromSecretKey(bytes);
  } catch {
    throw new Error("RELAYER_SECRET_KEY is not a valid Solana keypair (value not shown).");
  }
}
