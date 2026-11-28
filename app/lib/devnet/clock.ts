/**
 * Cluster time. The program checks deadlines against `Clock::unix_timestamp`, which can
 * differ from the browser clock, so phases are computed from the Clock sysvar.
 */

import { SYSVAR_CLOCK_PUBKEY, type Connection } from "@solana/web3.js";

/** Clock sysvar layout: slot u64 | epoch_start_timestamp i64 | epoch u64 | leader_schedule_epoch u64 | unix_timestamp i64. */
export const CLOCK_UNIX_TIMESTAMP_OFFSET = 32;

export function decodeClockUnixTimestamp(data: Uint8Array): number {
  if (data.length < CLOCK_UNIX_TIMESTAMP_OFFSET + 8) throw new Error("Clock sysvar data is too short.");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return Number(view.getBigInt64(CLOCK_UNIX_TIMESTAMP_OFFSET, true));
}

/** Current cluster unix time in seconds, or null if the RPC could not be read. */
export async function fetchChainUnixTime(connection: Connection): Promise<number | null> {
  try {
    const info = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY, "confirmed");
    if (!info) return null;
    return decodeClockUnixTimestamp(info.data);
  } catch {
    return null;
  }
}

/** Offset to add to the browser clock (seconds) to estimate cluster time. */
export function clockOffsetSec(chainUnix: number, localMs: number = Date.now()): number {
  return chainUnix - Math.floor(localMs / 1000);
}
