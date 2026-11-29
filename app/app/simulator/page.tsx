"use client";

import Link from "next/link";
import { ArrowRight, Award, CheckCircle2, FileCheck2, ShieldAlert, ShieldCheck } from "lucide-react";
import { PhaseCountdown } from "@/components/Countdown";
import { SIMULATOR_LABEL, SimulatorBanner } from "@/components/SimulatorNotice";
import { bidModeShort, formatMoney, shortKey } from "@/lib/crypto";
import { getTenderPhase, type TenderPhase } from "@/lib/engine";
import { useAuthSession } from "@/lib/session";
import { useBidSeal } from "@/lib/store-context";

const PHASE_BADGE: Record<TenderPhase, { label: string; cls: string }> = {
  Commit: { label: "Sealed bids open", cls: "bg-brand-soft text-brand-deep border-brand/20" },
  TechnicalReview: { label: "Technical review", cls: "bg-gold-soft text-gold border-amber-300/60" },
  Reveal: { label: "Reveal open", cls: "bg-blue-50 text-blue-900 border-blue-200" },
  Finalizable: { label: "Ready to finalize", cls: "bg-purple-50 text-purple-900 border-purple-200" },
  Finalized: { label: "Finalized", cls: "bg-slate-900 text-white border-slate-900" },
  Cancelled: { label: "Cancelled (0 bids)", cls: "bg-danger-soft text-danger border-red-200" },
};

export default function SimulatorHomePage() {
  const { store } = useBidSeal();
  const { auth, openLoginModal } = useAuthSession();
  const totalBids = store.tenders.reduce((sum, t) => sum + t.bids.length, 0);
  const finalizedCount = store.tenders.filter((t) => t.status === "Finalized").length;

  return (
    <div className="space-y-10">
      <SimulatorBanner detail="Try every role (issuer, auditor, suppliers), bid bonds and Vickrey auctions without a wallet. The rules and error codes mirror the BidSeal program; addresses, slots, balances and USDC are simulated, and there are no transaction signatures." />

      <section className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-gold">{SIMULATOR_LABEL}</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-ink">Simulator</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            The same tender rules as the program, run in this browser so you can play every role in a few minutes.
            For real transactions signed in Phantom, use the{" "}
            <Link href="/devnet" className="font-semibold text-brand hover:underline">
              live devnet flow
            </Link>
            .
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border border-line bg-card px-3 py-2">
            <p className="num text-lg font-bold text-ink">{store.tenders.length}</p>
            <p className="text-[10px] text-muted">tenders</p>
          </div>
          <div className="rounded-xl border border-line bg-card px-3 py-2">
            <p className="num text-lg font-bold text-ink">{totalBids}</p>
            <p className="text-[10px] text-muted">sealed bids</p>
          </div>
          <div className="rounded-xl border border-line bg-card px-3 py-2">
            <p className="num text-lg font-bold text-ink">{finalizedCount}</p>
            <p className="text-[10px] text-muted">finalized</p>
          </div>
        </div>
      </section>

      {/* Simulator tour */}
      <section className="rounded-3xl border border-line bg-card p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand">Tour · no wallet needed</p>
            <h2 className="mt-0.5 text-lg font-semibold text-ink">Three seeded tenders, three moments</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
            {!auth && (
              <button
                type="button"
                onClick={openLoginModal}
                className="rounded-xl bg-ink px-3 py-1.5 text-white hover:bg-slate-800"
              >
                Pick a simulator persona
              </button>
            )}
            <Link href="/cheat" className="inline-flex items-center gap-1 text-brand hover:underline">
              <ShieldAlert className="size-3.5" /> Attack tests
            </Link>
            <Link href="/awards" className="text-brand hover:underline">
              Printable certificates →
            </Link>
          </div>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <Link
            href="/tender/1"
            className="group rounded-2xl border border-line bg-paper/70 p-4 transition-all hover:border-brand hover:bg-white"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-gold-soft px-2 py-0.5 text-[11px] font-semibold text-gold">
                1 · Technical review
              </span>
              <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-ink">Co-sign scores, then try to change one</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Score suppliers while prices are sealed, click &ldquo;Act as issuer&rdquo;, fast-forward to reveal, then
              try to re-score: the rules refuse it with CannotScoreAfterRevealStart.
            </p>
          </Link>

          <Link
            href="/tender/2"
            className="group rounded-2xl border border-line bg-paper/70 p-4 transition-all hover:border-brand hover:bg-white"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand-deep">
                2 · Vickrey auction
              </span>
              <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-ink">Seal a bid; the winner pays the second price</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Add simulated USDC for the bond, seal a price, reveal, and see the highest bidder pay the second-highest
              valid bid.
            </p>
          </Link>

          <Link
            href="/tender/3"
            className="group rounded-2xl border border-line bg-paper/70 p-4 transition-all hover:border-brand hover:bg-white"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                3 · Finished tender
              </span>
              <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-ink">Check the result and export it</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              See revealed seals, red-flag heuristics (inspired by the OECD checklist) and an OCDS-inspired JSON
              export.
            </p>
          </Link>
        </div>
      </section>

      {/* Simulator tenders */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-ink">Simulator tenders</h2>
            <p className="mt-0.5 text-sm text-muted">{SIMULATOR_LABEL}. Tenders you create stay in this browser.</p>
          </div>
          <div className="flex items-center gap-4 text-xs font-semibold">
            <Link href="/verify" className="inline-flex items-center gap-1 text-muted hover:text-ink">
              <ShieldCheck className="size-3.5 text-brand" /> Seal verifier
            </Link>
            <Link href="/new" className="inline-flex items-center gap-1 text-brand hover:underline">
              <FileCheck2 className="size-3.5" /> Create a simulator tender
            </Link>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {store.tenders.map((t) => {
            const phase = getTenderPhase(t, store.nowSec);
            const badge = PHASE_BADGE[phase];
            return (
              <Link
                key={t.id}
                href={`/tender/${t.id}`}
                className="group flex flex-col justify-between rounded-3xl border border-line bg-card p-6 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-brand/45 hover:shadow-md"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="rounded-full border border-line bg-paper px-2.5 py-0.5 text-[11px] font-medium text-ink">
                      {bidModeShort(t.mode)}
                    </span>
                    {t.minTechnicalScore > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-900">
                        <Award className="size-3" /> Tech ≥ {t.minTechnicalScore}
                      </span>
                    )}
                    <PhaseCountdown tender={t} baseNowSec={store.nowSec} phase={phase} compact />
                  </div>

                  <h3 className="mt-3.5 text-lg font-semibold tracking-tight text-ink group-hover:text-brand">
                    {t.title}
                  </h3>
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">{t.description}</p>

                  <dl className="mt-4 grid grid-cols-2 gap-2.5 rounded-2xl border border-line/80 bg-paper/70 p-3.5 text-xs">
                    <div>
                      <dt className="text-[11px] text-muted">Bond</dt>
                      <dd className="mt-0.5 font-semibold text-ink">
                        {t.bondAmount > 0 ? `${formatMoney(t.bondAmount, t.currency)} (simulated)` : `Records only (${t.currency})`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-muted">Sealed bids</dt>
                      <dd className="num mt-0.5 font-semibold text-ink">{t.bids.length}</dd>
                    </div>
                    <div className="col-span-2 border-t border-line pt-2">
                      <dt className="text-[11px] text-muted">Specification SHA-256</dt>
                      <dd className="font-mono text-[11px] text-ink">{shortKey(t.requirementsHash, 11)}</dd>
                    </div>
                  </dl>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-line pt-4 text-xs">
                  {t.hasWinner && t.winningAmount ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-brand-deep">
                      <CheckCircle2 className="size-4" />
                      {t.mode === "VickreySecondPrice" && t.clearingAmount
                        ? `Pays: ${formatMoney(t.clearingAmount, t.currency)}`
                        : `Winning bid: ${formatMoney(t.winningAmount, t.currency)}`}
                    </span>
                  ) : (
                    <span className="truncate text-muted">{t.issuerName}</span>
                  )}
                  <span className="shrink-0 font-semibold text-brand">Open →</span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
