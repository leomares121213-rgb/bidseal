"use client";

/** Small presentational pieces shared by the live devnet pages. */

import { useState, type ReactNode } from "react";
import { Check, Copy, ExternalLink, Timer } from "lucide-react";
import { explorerAddressUrl, explorerTxUrl } from "@/lib/devnet/config";
import { formatDuration, PHASE_LABELS, type DevnetPhase } from "@/lib/devnet/phase";
import { formatLocal, formatUtc, shortAddress } from "@/lib/devnet/format";

export function DevnetCard({
  title,
  subtitle,
  children,
  className = "",
  action,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <section className={`rounded-2xl border border-line bg-card p-4 shadow-2xs sm:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function ExplorerTxLink({ signature, label }: { signature: string; label?: string }) {
  return (
    <a
      href={explorerTxUrl(signature)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-mono text-xs font-medium text-brand-deep underline decoration-brand/30 underline-offset-2 hover:decoration-brand"
    >
      {label ?? shortAddress(signature, 6)}
      <ExternalLink className="size-3" aria-hidden />
      <span className="sr-only">(opens Solana Explorer)</span>
    </a>
  );
}

export function ExplorerAddressLink({
  address,
  label,
  chars = 4,
}: {
  address: string;
  label?: string;
  chars?: number;
}) {
  return (
    <a
      href={explorerAddressUrl(address)}
      target="_blank"
      rel="noopener noreferrer"
      title={address}
      className="inline-flex items-center gap-1 font-mono text-xs text-ink underline decoration-slate-300 underline-offset-2 hover:decoration-slate-500"
    >
      {label ?? shortAddress(address, chars)}
      <ExternalLink className="size-3 text-muted" aria-hidden />
      <span className="sr-only">(opens Solana Explorer)</span>
    </a>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard
          ?.writeText(value)
          .then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1_500);
          })
          .catch(() => {});
      }}
      className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-1.5 py-0.5 text-[11px] font-medium text-muted hover:border-slate-400 hover:text-ink"
      aria-label={`${label}: ${value}`}
    >
      {copied ? <Check className="size-3 text-brand" /> : <Copy className="size-3" />}
      {copied ? "Copied" : label}
    </button>
  );
}

const PHASE_STYLES: Record<DevnetPhase, string> = {
  Commit: "border-brand/30 bg-brand-soft text-brand-deep",
  Review: "border-amber-300 bg-gold-soft text-gold",
  Reveal: "border-sky-300 bg-sky-50 text-sky-800",
  Finalizable: "border-violet-300 bg-violet-50 text-violet-800",
  Finalized: "border-slate-300 bg-slate-100 text-slate-700",
  Cancelled: "border-red-200 bg-danger-soft text-danger",
};

export function PhaseBadge({ phase }: { phase: DevnetPhase }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${PHASE_STYLES[phase]}`}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {PHASE_LABELS[phase]}
    </span>
  );
}

export function Countdown({ target, now, prefix }: { target: number; now: number | null; prefix?: string }) {
  if (now === null) return null;
  const remaining = target - now;
  return (
    <span className="num inline-flex items-center gap-1 font-mono text-xs text-ink">
      <Timer className="size-3 text-brand" aria-hidden />
      {prefix ? `${prefix} ` : ""}
      {remaining > 0 ? `in ${formatDuration(remaining)}` : "now"}
    </span>
  );
}

/** Shows local time with UTC in a tooltip-free second line (judges are in many time zones). */
export function TimeStamp({ unix }: { unix: number }) {
  return (
    <span className="num">
      <span className="text-ink" suppressHydrationWarning>
        {formatLocal(unix)}
      </span>
      <span className="ml-1 text-[11px] text-muted">({formatUtc(unix)})</span>
    </span>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-xs font-semibold text-ink">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export const inputClass =
  "w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink shadow-2xs outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:bg-paper disabled:text-muted";

export const primaryButtonClass =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300";

export const secondaryButtonClass =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-50";
