"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Award, Check, CheckCircle2, Copy, Download, Printer, Scale, Share2, ShieldCheck } from "lucide-react";
import { analyzeBidIntegrity, buildAuditBundle } from "@/lib/analytics";
import { bidModeShort, formatMoney, shortKey } from "@/lib/crypto";
import type { TenderRecord } from "@/lib/engine";
import { createQrSvgDataUrl } from "@/lib/qr";

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function AwardProofCard({ tender }: { tender: TenderRecord }) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const report = analyzeBidIntegrity(tender);
  const awardAmount =
    tender.mode === "VickreySecondPrice" && tender.clearingAmount !== undefined
      ? tender.clearingAmount
      : (tender.winningAmount ?? 0);

  const winnerBid = tender.bids.find((b) => b.bidder === tender.winner);
  const url = origin ? `${origin}/tender/${tender.id}` : `/tender/${tender.id}`;
  const qr = createQrSvgDataUrl(url, 3, 2);
  const shareText = `BidSeal simulator: ${tender.winnerName} won "${tender.title}" at ${formatMoney(awardAmount, tender.currency)} (sealed bids, co-signed technical scores; simulated in the browser, not on Solana).`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <article className="flex flex-col justify-between rounded-3xl border border-line bg-card p-6 shadow-xs">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-deep">
            <CheckCircle2 className="size-3.5" /> Award computed by BidSeal&apos;s rules (simulator)
          </span>
          <span className="rounded-full border border-line bg-paper px-2.5 py-0.5 text-xs font-medium text-muted">
            {bidModeShort(tender.mode)} · heuristic score {report.integrityScore}/100
          </span>
        </div>

        <h3 className="mt-3 text-xl font-semibold tracking-tight text-ink">{tender.title}</h3>
        <p className="mt-1 text-xs text-muted">
          Issued by <strong className="text-ink">{tender.issuerName}</strong> · Scores co-signed by{" "}
          <strong className="text-ink">{tender.auditorName}</strong>
        </p>

        <div className="mt-4 grid gap-4 rounded-2xl border border-brand/20 bg-brand-soft/35 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-deep">
              {tender.mode === "VickreySecondPrice" ? "Price paid (second-highest valid bid)" : "Winning bid"}
            </p>
            <p className="num mt-0.5 text-3xl font-bold text-ink">{formatMoney(awardAmount, tender.currency)}</p>
            <p className="mt-1 text-xs font-medium text-slate-700">
              Winner: <strong>{tender.winnerName}</strong> ({shortKey(tender.winner ?? "", 5)})
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
              {winnerBid?.techScored && winnerBid.techScore !== undefined && (
                <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-semibold text-ink shadow-2xs">
                  <Award className="size-3 text-brand" /> Technical score: {winnerBid.techScore}/100
                </span>
              )}
              {report.stats.savingsVsCeiling !== null && report.stats.savingsVsCeiling > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-semibold text-brand-deep shadow-2xs">
                  {formatMoney(report.stats.savingsVsCeiling, tender.currency)} below the ceiling
                </span>
              )}
              {report.stats.vickreyBidderSavings !== null && report.stats.vickreyBidderSavings > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-semibold text-brand-deep shadow-2xs">
                  <Scale className="size-3" /> Bid minus price paid: {formatMoney(report.stats.vickreyBidderSavings, tender.currency)}
                </span>
              )}
            </div>
          </div>

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qr}
            alt="QR code linking to this tender in the simulator"
            className="hidden size-20 rounded-xl border border-line bg-white p-1 sm:block"
          />
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-paper p-2.5">
            <dt className="text-muted">Specification SHA-256</dt>
            <dd className="mt-0.5 font-mono text-[11px] text-ink">{shortKey(tender.requirementsHash, 9)}</dd>
          </div>
          <div className="rounded-xl bg-paper p-2.5">
            <dt className="text-muted">Winning seal</dt>
            <dd className="num mt-0.5 font-mono text-[11px] text-ink">
              Simulated slot #{tender.winningSlot} · {tender.bids.length} bids
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-xs">
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/tender/${tender.id}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-3.5 py-2 font-semibold text-white hover:bg-slate-800"
          >
            <ShieldCheck className="size-3.5 text-emerald-400" /> Inspect
          </Link>
          <Link
            href={`/awards/${tender.id}`}
            className="inline-flex items-center gap-1 rounded-xl border border-line bg-white px-3 py-2 font-semibold text-ink hover:border-slate-400"
          >
            <Printer className="size-3.5 text-brand" /> Printable certificate
          </Link>
          <button
            type="button"
            onClick={() => downloadJson(`bidseal-simulator-tender-${tender.id}.json`, buildAuditBundle(tender))}
            className="inline-flex items-center gap-1 rounded-xl border border-line bg-white px-3 py-2 font-semibold text-ink hover:border-slate-400"
          >
            <Download className="size-3.5 text-brand" /> JSON (OCDS-inspired)
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void copyLink()}
            className="inline-flex items-center gap-1 rounded-xl border border-line bg-white px-2.5 py-2 font-medium text-ink hover:border-slate-400"
          >
            {copied ? <Check className="size-3.5 text-brand" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <a
            href={`https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(url)}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Share this simulated award on X"
            className="inline-flex items-center gap-1 rounded-xl border border-line bg-white px-2.5 py-2 font-medium text-ink hover:border-slate-400"
          >
            <Share2 className="size-3.5" /> X
          </a>
        </div>
      </div>
    </article>
  );
}
