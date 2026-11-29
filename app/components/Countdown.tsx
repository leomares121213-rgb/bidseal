"use client";

import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import type { TenderPhase, TenderRecord } from "@/lib/engine";

function formatRemaining(sec: number): string {
  if (sec <= 0) return " Window complete";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

export function PhaseCountdown({
  tender,
  baseNowSec,
  phase,
  compact = false,
}: {
  tender: TenderRecord;
  baseNowSec: number;
  phase: TenderPhase;
  compact?: boolean;
}) {
  // Seconds since the simulator clock last moved. Derived from a keyed tick so a new
  // baseNowSec (or status) restarts it at 0 without setting state inside the effect.
  const tickKey = `${baseNowSec}:${tender.status}`;
  const [tick, setTick] = useState({ key: tickKey, elapsed: 0 });
  const elapsed = tick.key === tickKey ? tick.elapsed : 0;

  useEffect(() => {
    if (tender.status !== "Active") return;
    const key = `${baseNowSec}:${tender.status}`;
    const id = window.setInterval(() => {
      setTick((prev) => ({ key, elapsed: prev.key === key ? prev.elapsed + 1 : 1 }));
    }, 1000);
    return () => window.clearInterval(id);
  }, [baseNowSec, tender.status]);

  if (phase === "Finalized" || phase === "Cancelled" || phase === "Finalizable") {
    return null;
  }

  const targetSec =
    phase === "Commit"
      ? tender.commitDeadline
      : phase === "TechnicalReview"
        ? tender.revealStart
        : tender.revealDeadline;

  const labelPrefix =
    phase === "Commit"
      ? "Commit closes in"
      : phase === "TechnicalReview"
        ? "Blind scores lock in"
        : "Reveal closes in";

  const remaining = Math.max(0, targetSec - (baseNowSec + elapsed));

  if (compact) {
    return (
      <span className="num inline-flex items-center gap-1 rounded-full border border-line bg-paper px-2 py-0.5 font-mono text-[11px] font-medium text-ink">
        <Timer className="size-3 text-brand" />
        {formatRemaining(remaining)}
      </span>
    );
  }

  return (
    <div className="num inline-flex items-center gap-1.5 rounded-xl border border-brand/25 bg-brand-soft/60 px-3 py-1.5 text-xs font-semibold text-brand-deep">
      <Timer className="size-3.5" />
      <span>{labelPrefix}:</span>
      <span className="font-mono">{formatRemaining(remaining)}</span>
    </div>
  );
}
