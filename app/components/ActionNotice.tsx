"use client";

import { AlertTriangle, CheckCircle2, X } from "lucide-react";
import type { EngineFailure } from "@/lib/engine";

export interface Notice {
  tone: "ok" | "err";
  title: string;
  detail: string;
  /** Which part of the page the notice belongs to, so it renders next to the control that caused it. */
  where: string;
}

/** Turns a refused simulator action into an inline notice with an honest note about the program. */
export function noticeFromFailure(error: EngineFailure, where: string, hint?: string): Notice {
  const programNote = error.matchesProgramError
    ? " The BidSeal program has the same rule and error code."
    : error.code !== null
      ? " (Simulator-only check.)"
      : "";
  return {
    tone: "err",
    title: error.title,
    detail: `${error.message}${programNote}${hint ? ` ${hint}` : ""}`,
    where,
  };
}

export function ActionNotice({
  notice,
  where,
  onDismiss,
  className = "",
}: {
  notice: Notice | null;
  where: string;
  onDismiss?: () => void;
  className?: string;
}) {
  if (!notice || notice.where !== where) return null;
  const ok = notice.tone === "ok";
  return (
    <div
      role={ok ? "status" : "alert"}
      className={`animate-rise flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm ${
        ok ? "border-brand/30 bg-brand-soft text-brand-deep" : "border-danger/30 bg-danger-soft text-danger"
      } ${className}`}
    >
      {ok ? <CheckCircle2 className="mt-0.5 size-5 shrink-0" /> : <AlertTriangle className="mt-0.5 size-5 shrink-0" />}
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{notice.title}</p>
        <p className="mt-0.5 text-xs opacity-90">{notice.detail}</p>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="rounded-lg p-1 opacity-70 hover:bg-white/60 hover:opacity-100"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
