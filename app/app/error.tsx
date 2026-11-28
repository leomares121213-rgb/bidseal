"use client"; // Error boundaries must be Client Components

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { clearBidSealBrowserState } from "@/components/ErrorRecovery";

export default function RouteError({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const message = error instanceof Error ? error.message : String(error);
  const tryAgain = retry ?? reset;

  return (
    <div role="alert" className="mx-auto max-w-xl rounded-3xl border border-danger/30 bg-card p-8 text-center shadow-xs">
      <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-danger-soft text-danger">
        <AlertTriangle className="size-6" />
      </span>
      <h1 className="mt-4 text-xl font-semibold text-ink">Something went wrong on this page</h1>
      <p className="mt-2 text-sm text-muted">
        Nothing was sent anywhere. If this happened in the simulator, resetting its saved browser data usually fixes it.
      </p>
      {message && (
        <p className="mt-3 break-words rounded-xl bg-paper px-3 py-2 font-mono text-[11px] text-muted">{message}</p>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-sm">
        {tryAgain && (
          <button
            type="button"
            onClick={() => tryAgain()}
            className="rounded-xl bg-ink px-4 py-2 font-semibold text-white hover:bg-slate-800"
          >
            Try again
          </button>
        )}
        <button
          type="button"
          onClick={clearBidSealBrowserState}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-4 py-2 font-semibold text-ink hover:border-slate-400"
        >
          <RotateCcw className="size-4" /> Reset simulator data
        </button>
        <Link href="/" className="rounded-xl px-4 py-2 font-semibold text-brand hover:underline">
          Home
        </Link>
      </div>
    </div>
  );
}
