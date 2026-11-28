/** Display helpers for the devnet pages (bigint-safe; no float rounding of on-chain amounts). */

import type { BidMode } from "@/lib/crypto";

export function formatAmount(value: bigint): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return negative ? `-${grouped}` : grouped;
}

export function formatAmountWithCurrency(value: bigint, currency: string): string {
  return currency ? `${formatAmount(value)} ${currency}` : formatAmount(value);
}

export function shortAddress(address: string | null | undefined, chars = 4): string {
  if (!address) return "—";
  if (address.length <= chars * 2 + 1) return address;
  return `${address.slice(0, chars)}…${address.slice(-chars)}`;
}

const UTC_FORMAT = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
  hour12: false,
});

/** "Sun 29 Nov, 07:00 UTC" */
export function formatUtc(unixSec: number): string {
  return `${UTC_FORMAT.format(new Date(unixSec * 1000))} UTC`;
}

/** Local time in the viewer's browser, e.g. "Sun 29 Nov, 10:00". */
export function formatLocal(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function modeTitle(mode: BidMode): string {
  switch (mode) {
    case "LowestBidWins":
      return "Procurement · lowest price wins";
    case "HighestBidWins":
      return "Sealed auction · highest bid wins, pays own bid";
    case "VickreySecondPrice":
      return "Second-price (Vickrey) auction";
  }
}

export function modeExplainer(mode: BidMode): string {
  switch (mode) {
    case "LowestBidWins":
      return "The lowest eligible price wins and is paid its own price.";
    case "HighestBidWins":
      return "The highest eligible bid wins and pays its own bid.";
    case "VickreySecondPrice":
      return "The highest eligible bid wins but pays the second-highest eligible bid (or the reserve if it is the only one).";
  }
}

export function lamportsToSol(lamports: number): string {
  return (lamports / 1_000_000_000).toLocaleString("en-US", { maximumFractionDigits: 4 });
}
