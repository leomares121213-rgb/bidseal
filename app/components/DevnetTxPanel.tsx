"use client";

import { CheckCircle2, Loader2, X, XCircle } from "lucide-react";
import { useDevnet, type DevnetActionEntry } from "./DevnetProvider";
import { ExplorerTxLink } from "./DevnetUi";
import type { TxStage } from "@/lib/devnet/tx";

const STAGE_TEXT: Record<TxStage, string> = {
  simulating: "Checking with the program…",
  signing: "Waiting for your approval in Phantom…",
  sending: "Sending to devnet…",
  confirming: "Waiting for confirmation…",
  confirmed: "Confirmed",
  failed: "Failed",
};

function ActionRow({ entry, onDismiss }: { entry: DevnetActionEntry; onDismiss: () => void }) {
  const busy = entry.stage !== "confirmed" && entry.stage !== "failed";
  return (
    <li className="rounded-xl border border-line bg-white p-3 text-xs shadow-lg">
      <div className="flex items-start gap-2">
        {busy ? (
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-brand" aria-hidden />
        ) : entry.stage === "confirmed" ? (
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
        ) : (
          <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-semibold text-ink">{entry.label}</p>
          <p
            className={
              entry.stage === "confirmed"
                ? "font-semibold text-brand-deep"
                : entry.stage === "failed"
                  ? "font-semibold text-danger"
                  : "text-muted"
            }
          >
            {entry.stage === "failed" && entry.error ? entry.error.title : STAGE_TEXT[entry.stage]}
          </p>
          {entry.stage === "failed" && entry.error && (
            <p className="text-muted">
              {entry.error.detail}
              {entry.error.name ? <span className="ml-1 font-mono text-[10px]">({entry.error.name})</span> : null}
            </p>
          )}
          {entry.signature && (
            <p className="flex flex-wrap items-center gap-1 text-muted">
              Signature <ExplorerTxLink signature={entry.signature} />
            </p>
          )}
        </div>
        {!busy && (
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-md p-0.5 text-muted hover:bg-paper hover:text-ink"
            aria-label="Dismiss"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
      </div>
    </li>
  );
}

/** Floating status for the latest actions; every action shows its signature and Explorer link. */
export function DevnetTxToasts() {
  const { actions, dismissAction } = useDevnet();
  if (actions.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-40 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-96">
      <ul className="pointer-events-auto space-y-2" aria-live="polite">
        {actions.slice(0, 3).map((entry) => (
          <ActionRow key={entry.id} entry={entry} onDismiss={() => dismissAction(entry.id)} />
        ))}
      </ul>
    </div>
  );
}
