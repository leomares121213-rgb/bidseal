"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Award, CheckCircle2, Download, Lock, Printer } from "lucide-react";
import { analyzeBidIntegrity, buildAuditBundle } from "@/lib/analytics";
import { bidModeLabel, formatMoney, shortKey } from "@/lib/crypto";
import { BIDSEAL_PROGRAM_ID } from "@/lib/engine";
import { createQrSvgDataUrl } from "@/lib/qr";
import { useBidSeal } from "@/lib/store-context";

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function PrintableAwardCertificatePage() {
  const params = useParams<{ id: string }>();
  const { store, hydrated } = useBidSeal();
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const tender = store.tenders.find((t) => t.id === params.id);
  if (!tender) {
    return (
      <div className="rounded-3xl border border-line bg-card p-8 text-center">
        <p className="text-lg font-semibold">{hydrated ? "Certificate not found" : "Loading simulator…"}</p>
        <Link href="/awards" className="mt-4 inline-block text-sm font-semibold text-brand hover:underline">
          ← Back to awards
        </Link>
      </div>
    );
  }

  const bundle = buildAuditBundle(tender);
  const report = analyzeBidIntegrity(tender);
  const verifyUrl = origin ? `${origin}/tender/${tender.id}` : `/tender/${tender.id}`;
  const qrDataUrl = createQrSvgDataUrl(verifyUrl, 4, 2);

  const awardAmount =
    tender.mode === "VickreySecondPrice" && tender.clearingAmount !== undefined
      ? tender.clearingAmount
      : (tender.winningAmount ?? 0);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Top Action Bar (hidden when printing to PDF) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link href="/awards" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline">
          <ArrowLeft className="size-4" /> All awards
        </Link>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadJson(`bidseal-simulator-tender-${tender.id}.json`, bundle)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 py-2 text-xs font-semibold text-ink hover:border-slate-400"
          >
            <Download className="size-3.5 text-brand" /> Download JSON (OCDS-inspired)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Printer className="size-3.5 text-emerald-400" /> Print / save as PDF
          </button>
        </div>
      </div>

      {/* Printable certificate (simulator record) */}
      <article className="rounded-3xl border-2 border-slate-900 bg-white p-8 shadow-sm print:rounded-none print:border print:p-6 print:shadow-none sm:p-10">
        {/* Certificate Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-6">
          <div className="flex items-center gap-3">
            <span className="grid size-12 place-items-center rounded-2xl bg-slate-950 text-white">
              <Lock className="size-5 text-emerald-400" />
            </span>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-deep">
                BidSeal printable certificate
              </p>
              <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-slate-950">Sealed-bid tender record</h1>
              <p className="font-mono text-[11px] text-slate-600">
                Record {bundle.ocid} · rules from program {BIDSEAL_PROGRAM_ID}
              </p>
              <p className="mt-1 text-[11px] font-semibold text-amber-800">
                Simulator record: computed in a web browser, not read from Solana. Not an official document.
              </p>
            </div>
          </div>

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrDataUrl}
            alt="QR code linking to this tender in the simulator"
            className="size-24 rounded-xl border border-line bg-white p-1"
          />
        </div>

        {/* Tender & Governance Metadata */}
        <div className="mt-6 grid gap-4 sm:grid-cols-2 text-xs">
          <div className="rounded-2xl border border-line bg-paper/70 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Tender Identification</p>
            <p className="mt-1 text-base font-bold text-ink">{tender.title}</p>
            <p className="mt-1 text-muted">{bidModeLabel(tender.mode)}</p>
            <p className="mt-2 font-mono text-[11px] text-ink">Simulated tender address: {tender.address}</p>
          </div>

          <div className="rounded-2xl border border-line bg-paper/70 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Issuer and auditor</p>
            <p className="mt-1 font-semibold text-ink">Issuer: {tender.issuerName}</p>
            <p className="font-mono text-[10px] text-muted">{tender.issuer}</p>
            <p className="mt-2 font-semibold text-ink">Auditor: {tender.auditorName}</p>
            <p className="font-mono text-[10px] text-muted">{tender.auditor}</p>
          </div>
        </div>

        {/* Frozen Requirements Hash */}
        <div className="mt-4 rounded-2xl border border-line bg-paper/70 p-4 text-xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
            Specification fingerprint (SHA-256)
          </p>
          <code className="mt-1 block break-all font-mono text-xs font-semibold text-brand-deep">
            {tender.requirementsHash}
          </code>
        </div>

        {/* Award outcome */}
        {tender.hasWinner ? (
          <div className="mt-6 rounded-2xl border-2 border-brand bg-brand-soft/45 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-deep">
                  <CheckCircle2 className="size-4" /> Award computed by BidSeal&apos;s rules
                </span>
                <p className="mt-1 text-xl font-bold text-slate-950">{tender.winnerName}</p>
                <p className="font-mono text-xs text-slate-600">
                  Winner address: {tender.winner} · simulated commit slot #{tender.winningSlot}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-deep">
                  {tender.mode === "VickreySecondPrice" ? "Price paid (second-highest valid bid)" : "Winning bid"}
                </p>
                <p className="num text-3xl font-bold text-slate-950">
                  {formatMoney(awardAmount, tender.currency)}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-6 rounded-2xl border border-line bg-paper p-5 text-xs font-semibold text-muted">
            No eligible winner (status: {tender.status}).
          </div>
        )}

        {/* Sealed Commitments Ledger */}
        <div className="mt-6">
          <h2 className="text-sm font-bold uppercase tracking-wider text-ink">
            All sealed bids and technical scores ({tender.bids.length})
          </h2>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-300 text-muted">
                  <th className="py-2 pr-3 font-semibold">Supplier</th>
                  <th className="px-3 py-2 font-semibold">Commitment</th>
                  <th className="px-3 py-2 font-semibold">Technical score</th>
                  <th className="px-3 py-2 font-semibold">Revealed price</th>
                  <th className="py-2 pl-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {tender.bids.map((b) => (
                  <tr key={b.bidder}>
                    <td className="py-2.5 pr-3 font-semibold text-ink">
                      {b.bidderName}
                      <span className="block font-mono text-[10px] font-normal text-muted">
                        {shortKey(b.bidder, 6)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700">
                      {shortKey(b.commitment, 10)}
                    </td>
                    <td className="px-3 py-2.5">
                      {b.techScored && b.techScore !== undefined ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-ink">
                          <Award className="size-3 text-brand" /> {b.techScore}/100
                        </span>
                      ) : (
                        <span className="text-muted">N/A</span>
                      )}
                    </td>
                    <td className="num px-3 py-2.5 font-semibold text-ink">
                      {b.status === "Revealed" && b.revealedAmount !== undefined
                        ? formatMoney(b.revealedAmount, tender.currency)
                        : "Unrevealed"}
                    </td>
                    <td className="py-2.5 pl-3 font-semibold">
                      {tender.winner === b.bidder ? "★ WINNER" : b.status.toUpperCase()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Heuristic score + JSON hash footer */}
        <div className="mt-6 grid gap-3 border-t-2 border-slate-900 pt-5 text-xs sm:grid-cols-[auto_1fr] sm:items-center">
          <div className="rounded-xl bg-slate-950 px-4 py-2.5 text-white">
            <p className="text-[10px] uppercase tracking-wider text-emerald-400">Red-flag heuristic score</p>
            <p className="num text-lg font-bold">
              {report.integrityScore} / 100 ({report.riskLevel} RISK)
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
              SHA-256 of the JSON record (same tender state, same hash)
            </p>
            <code className="mt-0.5 block break-all font-mono text-[11px] font-semibold text-ink">
              {bundle.bundleSha256}
            </code>
          </div>
        </div>
      </article>
    </div>
  );
}
