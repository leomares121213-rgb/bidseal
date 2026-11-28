import Link from "next/link";
import { MonitorSmartphone } from "lucide-react";

/** The one sentence every simulator surface must show. */
export const SIMULATOR_LABEL = "Simulator: runs in your browser, nothing is sent to Solana";

/** Small pill for page headers. */
export function SimulatorBadge({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-gold-soft px-3 py-1 text-xs font-semibold text-amber-950 ${className}`}
    >
      <MonitorSmartphone className="size-3.5" /> {SIMULATOR_LABEL}
    </span>
  );
}

/** Full-width explanation with a pointer to the live devnet flow. */
export function SimulatorBanner({ detail }: { detail?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-gold-soft/70 px-4 py-3 text-xs text-amber-950">
      <p className="flex items-start gap-2">
        <MonitorSmartphone className="mt-0.5 size-4 shrink-0" />
        <span>
          <strong>{SIMULATOR_LABEL}.</strong>{" "}
          {detail ??
            "Addresses, slots, balances and USDC here are simulated, and there are no transaction signatures. The rules mirror the BidSeal program."}
        </span>
      </p>
      <Link
        href="/devnet"
        className="shrink-0 rounded-xl bg-ink px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
      >
        Live devnet flow (Phantom) →
      </Link>
    </div>
  );
}
