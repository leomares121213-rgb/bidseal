"use client";

import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  EyeOff,
  FileCheck2,
  Globe2,
  LayoutDashboard,
  Minus,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { GoogleLogo } from "@/components/AuthModal";
import { PhaseCountdown } from "@/components/Countdown";
import { bidModeShort, formatMoney, shortKey } from "@/lib/crypto";
import { getTenderPhase, type TenderPhase } from "@/lib/engine";
import { useAuthSession } from "@/lib/session";
import { useBidSeal } from "@/lib/store-context";

const PHASE_BADGE: Record<TenderPhase, { label: string; cls: string }> = {
  Commit: { label: "Sealed Commit Open", cls: "bg-brand-soft text-brand-deep border-brand/20" },
  TechnicalReview: { label: "Blind Tech Review", cls: "bg-gold-soft text-gold border-amber-300/60" },
  Reveal: { label: "Public Reveal Open", cls: "bg-blue-50 text-blue-900 border-blue-200" },
  Finalizable: { label: "Ready to Finalize", cls: "bg-purple-50 text-purple-900 border-purple-200" },
  Finalized: { label: "Finalized & Audited", cls: "bg-slate-900 text-white border-slate-900" },
  Cancelled: { label: "Cancelled (0 bids)", cls: "bg-danger-soft text-danger border-red-200" },
};

const PILLARS = [
  {
    icon: Globe2,
    title: "Google Onboarding (Pollar)",
    body: "Real corporate & public-sector suppliers sign in with Google via Pollar 0.12.0 — zero seed phrases, zero gas, and trustless USDC deposit boxes.",
  },
  {
    icon: EyeOff,
    title: "150-Byte Zero-Leak Seal",
    body: "Bid prices are SHA-256 sealed client-side with a 256-bit salt. Neither officers, Pollar, nor our relayer ever sees plaintext prices before Reveal.",
  },
  {
    icon: Users,
    title: "Blind Dual-Key QCBS Lock",
    body: "Issuer and Independent Auditor co-sign 0–100 technical scores BEFORE prices open. Post-reveal score rigging is permanently blocked on-chain.",
  },
  {
    icon: Scale,
    title: "Vickrey + OECD / OCDS",
    body: "Supports Reverse RFPs, First-Price, and Nobel-winning Vickrey 2nd-Price clearing — paired with automated OECD collusion flags and OCDS JSON exports.",
  },
];

const COMPARISON_ROWS: Array<{
  capability: string;
  legacy: "yes" | "partial" | "no";
  basicCommit: "yes" | "partial" | "no";
  bidseal: "yes" | "partial" | "no";
}> = [
  { capability: "Google Sign-In + gasless USDC bonds (no seed phrase for vendors)", legacy: "yes", basicCommit: "no", bidseal: "yes" },
  { capability: "Zero insider / DB-admin leak visibility (150-byte client seal)", legacy: "no", basicCommit: "yes", bidseal: "yes" },
  { capability: "Dual-signed blind technical scoring (0–100) locked before Reveal", legacy: "no", basicCommit: "no", bidseal: "yes" },
  { capability: "Nobel-winning Vickrey Second-Price clearing on-chain", legacy: "no", basicCommit: "partial", bidseal: "yes" },
  { capability: "Records-Only (fiat USD/EUR) + Slashable SPL Bond Escrow", legacy: "partial", basicCommit: "no", bidseal: "yes" },
  { capability: "Automated OECD bid-rigging statistical diagnostics", legacy: "no", basicCommit: "no", bidseal: "yes" },
  { capability: "Self-verifying OCDS 1.1.5 audit bundle + Solana Blinks", legacy: "partial", basicCommit: "no", bidseal: "yes" },
];

function StatusMark({ state }: { state: "yes" | "partial" | "no" }) {
  if (state === "yes") {
    return (
      <span className="inline-flex size-6 items-center justify-center rounded-full bg-brand-soft text-brand-deep">
        <Check className="size-3.5" />
      </span>
    );
  }
  if (state === "partial") {
    return (
      <span className="inline-flex size-6 items-center justify-center rounded-full bg-gold-soft text-gold">
        <Minus className="size-3.5" />
      </span>
    );
  }
  return (
    <span className="inline-flex size-6 items-center justify-center rounded-full bg-danger-soft text-danger">
      <X className="size-3.5" />
    </span>
  );
}

export default function HomePage() {
  const { store } = useBidSeal();
  const { auth, openLoginModal } = useAuthSession();
  const totalBids = store.tenders.reduce((sum, t) => sum + t.bids.length, 0);
  const finalizedCount = store.tenders.filter((t) => t.status === "Finalized").length;

  return (
    <div className="space-y-12">
      {/* Clean Institutional SaaS Hero */}
      <section className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 p-7 text-white shadow-lg sm:p-11">
        <div className="grid gap-10 lg:grid-cols-[1.3fr_1fr] lg:items-center">
          <div>
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1 text-xs font-medium text-slate-300">
              <span className="font-semibold text-emerald-400">World Bank &amp; OECD:</span>
              <span>\$13T global procurement · ~\$2T/yr lost to bid rigging</span>
            </div>

            <h1 className="mt-5 text-3xl font-semibold leading-[1.12] tracking-tight sm:text-5xl">
              Sealed-bid procurement where insiders have nothing to leak.
            </h1>

            <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
              Suppliers sign in with <strong className="text-white">Google (via Pollar)</strong> or Phantom — no seed
              phrases, no gas fees. Bids seal locally in 150-byte SHA-256 commitments, blind technical scores lock on
              Solana before prices open, and anyone can verify the winning award in one click.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              {!auth ? (
                <button
                  type="button"
                  onClick={openLoginModal}
                  className="inline-flex min-h-12 items-center gap-2.5 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-slate-950 shadow-sm transition-colors hover:bg-slate-100"
                >
                  <GoogleLogo className="size-4" />
                  Continue with Google
                </button>
              ) : (
                <Link
                  href="/workspace"
                  className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
                >
                  <LayoutDashboard className="size-4" /> Open My Workspace
                </Link>
              )}

              <Link
                href="/new"
                className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/15"
              >
                Publish Tender <ArrowRight className="size-4" />
              </Link>

              <Link
                href="/cheat"
                className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-white/15 px-4 py-3 text-sm font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
              >
                <ShieldAlert className="size-4 text-emerald-400" /> 12-Attack Security Proof
              </Link>
            </div>
          </div>

          {/* Right Metric Card */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-xs">
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5 text-xs">
              <span className="font-semibold text-white">Live Protocol Telemetry</span>
              <span className="font-mono text-emerald-400">16 Anchor Instructions</span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/10 bg-slate-900/80 p-3.5">
                <p className="text-[11px] text-slate-400">Active &amp; Audited Rooms</p>
                <p className="num mt-1 text-2xl font-bold text-white">{store.tenders.length}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-900/80 p-3.5">
                <p className="text-[11px] text-slate-400">Sealed Commitments</p>
                <p className="num mt-1 text-2xl font-bold text-white">{totalBids}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-900/80 p-3.5">
                <p className="text-[11px] text-slate-400">Rigging Attacks Refused</p>
                <p className="num mt-1 text-2xl font-bold text-emerald-400">12 / 12</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-900/80 p-3.5">
                <p className="text-[11px] text-slate-400">Verified Award Proofs</p>
                <p className="num mt-1 text-2xl font-bold text-white">{finalizedCount}</p>
              </div>
            </div>

            <div className="mt-3.5 rounded-xl border border-emerald-500/25 bg-emerald-950/40 p-3 text-xs leading-relaxed text-emerald-100">
              <strong className="text-white">Dual-Mode Architecture:</strong> Run{" "}
              <span className="underline">Records-Only</span> for fiat USD/EUR contracts (zero token custody) or{" "}
              <span className="underline">Gasless USDC Escrow</span> via Pollar deposit boxes.
            </div>
          </div>
        </div>
      </section>

      {/* 4 Core Guarantees */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PILLARS.map((p) => {
          const Icon = p.icon;
          return (
            <div key={p.title} className="rounded-2xl border border-line bg-card p-5 shadow-2xs">
              <span className="grid size-9 place-items-center rounded-xl bg-brand-soft text-brand-deep">
                <Icon className="size-4" />
              </span>
              <h2 className="mt-3.5 text-sm font-semibold text-ink">{p.title}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">{p.body}</p>
            </div>
          );
        })}
      </section>

      {/* Guided 60-Second Walkthrough */}
      <section className="rounded-3xl border border-line bg-card p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand">60-Second Interactive Tour</p>
            <h2 className="mt-0.5 text-lg font-semibold text-ink">Test the complete lifecycle without installing a wallet</h2>
          </div>
          <Link href="/awards" className="text-xs font-semibold text-brand hover:underline">
            View Verified Award Certificates →
          </Link>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <Link
            href="/tender/1"
            className="group rounded-2xl border border-line bg-paper/70 p-4 transition-all hover:border-brand hover:bg-white"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-gold-soft px-2 py-0.5 text-[11px] font-semibold text-gold">
                1 · Blind QCBS Review
              </span>
              <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-ink">Co-sign 0–100 technical scores</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Score vendors while prices stay 100% sealed, then try post-reveal score inflation and watch Anchor refuse it.
            </p>
          </Link>

          <Link
            href="/tender/2"
            className="group rounded-2xl border border-line bg-paper/70 p-4 transition-all hover:border-brand hover:bg-white"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand-deep">
                2 · Pollar + Vickrey Auction
              </span>
              <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-ink">Seal a gasless bid &amp; pay #2 price</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Sign in with Google, claim free test USDC, seal a bid into your personal <code>bond_box</code> PDA, and clear at the runner-up bid.
            </p>
          </Link>

          <Link
            href="/tender/3"
            className="group rounded-2xl border border-line bg-paper/70 p-4 transition-all hover:border-brand hover:bg-white"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                3 · OECD + OCDS + Blinks
              </span>
              <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand" />
            </div>
            <p className="mt-2.5 text-sm font-semibold text-ink">Inspect collusion flags &amp; export OCDS</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Audit OECD bid-rigging diagnostics, scan the Solana Action Blink QR, and download a signed OCDS 1.1.5 bundle.
            </p>
          </Link>
        </div>
      </section>

      {/* Active Tenders Marketplace */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-ink">Open Tenders &amp; Sealed Auctions</h2>
            <p className="mt-0.5 text-sm text-muted">
              Click any tender room to seal a bid, verify SHA-256 commitments, or inspect its Solana Action card.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-semibold">
            <Link href="/verify" className="inline-flex items-center gap-1 text-muted hover:text-ink">
              <ShieldCheck className="size-3.5 text-brand" /> Standalone Verifier
            </Link>
            <Link href="/new" className="inline-flex items-center gap-1 text-brand hover:underline">
              <FileCheck2 className="size-3.5" /> Publish New Tender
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
                      <dt className="text-[11px] text-muted">Escrow / Bond</dt>
                      <dd className="mt-0.5 font-semibold text-ink">
                        {t.bondAmount > 0 ? `${formatMoney(t.bondAmount, t.currency)} bond` : `Records-Only (${t.currency})`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-muted">Sealed Commitments</dt>
                      <dd className="num mt-0.5 font-semibold text-ink">{t.bids.length} bids</dd>
                    </div>
                    <div className="col-span-2 border-t border-line pt-2">
                      <dt className="text-[11px] text-muted">Frozen Spec SHA-256</dt>
                      <dd className="font-mono text-[11px] text-ink">{shortKey(t.requirementsHash, 11)}</dd>
                    </div>
                  </dl>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-line pt-4 text-xs">
                  {t.hasWinner && t.winningAmount ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-brand-deep">
                      <CheckCircle2 className="size-4" />
                      {t.mode === "VickreySecondPrice" && t.clearingAmount
                        ? `Clears: ${formatMoney(t.clearingAmount, t.currency)}`
                        : `Award: ${formatMoney(t.winningAmount, t.currency)}`}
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

      {/* Architecture Comparison Matrix */}
      <section className="rounded-3xl border border-line bg-card p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-brand">
              <Activity className="size-3.5" /> Competitive Differentiation
            </span>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Why BidSeal Wins Over Prior Art</h2>
          </div>
          <p className="text-xs text-muted">
            Web2 UX convenience (Pollar Google Login) + Solana cryptographic guarantees.
          </p>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-3 pr-4 font-semibold">Capability</th>
                <th className="px-4 py-3 text-center font-semibold">Web2 Suites (Ariba / Bonfire)</th>
                <th className="px-4 py-3 text-center font-semibold">Basic Web3 Commit-Reveal</th>
                <th className="rounded-t-xl bg-brand-soft/60 px-4 py-3 text-center font-semibold text-brand-deep">
                  BidSeal + Pollar (Solana)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.capability}>
                  <td className="py-3 pr-4 font-medium text-ink">{row.capability}</td>
                  <td className="px-4 py-3 text-center">
                    <StatusMark state={row.legacy} />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <StatusMark state={row.basicCommit} />
                  </td>
                  <td className="bg-brand-soft/30 px-4 py-3 text-center">
                    <StatusMark state={row.bidseal} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
