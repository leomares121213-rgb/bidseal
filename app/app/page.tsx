"use client";

import Link from "next/link";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  EyeOff,
  FileCheck2,
  Gavel,
  MonitorSmartphone,
  Radio,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  Users,
} from "lucide-react";
import { PhaseCountdown } from "@/components/Countdown";
import { SIMULATOR_LABEL } from "@/components/SimulatorNotice";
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

const RULES = [
  {
    icon: EyeOff,
    title: "Prices sealed in the browser",
    body: "The bidder's browser publishes only a 32-byte SHA-256 hash of tender, bidder, price, proposal hash and a random 256-bit salt. The price stays private until the bidder reveals it.",
  },
  {
    icon: Users,
    title: "Scores locked before prices open",
    body: "A technical score counts only when the issuer and a separate auditor both sign it. A co-signed score is final, and no score can be proposed or confirmed once reveal starts.",
  },
  {
    icon: Gavel,
    title: "The award follows the rules",
    body: "Each reveal must match its seal. The program picks the winner (lowest price, highest price, or Vickrey: highest bid pays the second-highest) and anyone can finalize after the deadline.",
  },
  {
    icon: ShieldCheck,
    title: "Anyone can check it",
    body: "The seals, co-signed scores and award can be recomputed by anyone, without trusting whoever ran the tender. That, not secrecy alone, is why it runs on Solana.",
  },
];

const LIMITS = [
  "If the issuer and auditor collude, they can co-sign any score or disqualification before reveal. (Neither can exclude a bid alone: only a score both sign below the minimum does.)",
  "Reveals happen one by one, so a company with several sealed bids can open only the one that just wins (a “last look”).",
  "Nothing stops suppliers from agreeing prices in advance, or an official from writing the specification around one supplier.",
  "Google sign-in (Pollar) is a preview: a relayer would record those bids and could alter their commitment, so it is not live here.",
];

export default function HomePage() {
  const { store } = useBidSeal();
  const { auth, openLoginModal } = useAuthSession();
  const totalBids = store.tenders.reduce((sum, t) => sum + t.bids.length, 0);
  const finalizedCount = store.tenders.filter((t) => t.status === "Finalized").length;

  return (
    <div className="space-y-12">
      {/* Hero */}
      <section className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 p-7 text-white shadow-lg sm:p-11">
        <div className="grid gap-10 lg:grid-cols-[1.3fr_1fr] lg:items-center">
          <div>
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1 text-xs font-medium text-slate-300">
              <span className="font-semibold text-emerald-400">Anchor program</span>
              <span>16 instructions · Solana devnet</span>
            </div>

            <h1 className="mt-5 text-3xl font-semibold leading-[1.12] tracking-tight sm:text-5xl">
              Tenders with sealed prices and scores locked before opening.
            </h1>

            <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
              In a tender, the classic ways to steer a contract are leaking rivals&apos; prices before the deadline and
              changing technical scores once prices are known. BidSeal seals each price in the bidder&apos;s browser and
              locks co-signed technical scores before any price opens.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href="/devnet"
                className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
              >
                <Radio className="size-4" /> Live on devnet (Phantom)
              </Link>
              <Link
                href="/tender/1"
                className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/15"
              >
                <MonitorSmartphone className="size-4" /> Open the simulator <ArrowRight className="size-4" />
              </Link>
              <Link
                href="/cheat"
                className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-white/15 px-4 py-3 text-sm font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
              >
                <ShieldAlert className="size-4 text-emerald-400" /> 12 attack tests
              </Link>
            </div>
          </div>

          {/* Two modes, stated plainly */}
          <div className="space-y-3">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/40 p-4 text-xs leading-relaxed text-emerald-50">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <Radio className="size-4 text-emerald-400" /> Live devnet flow
              </p>
              <p className="mt-1">
                Connect Phantom on devnet and sign real transactions to the BidSeal program. Records-only tenders: no
                tokens move, and devnet SOL has no monetary value.
              </p>
            </div>
            <div className="rounded-2xl border border-amber-300/40 bg-amber-950/30 p-4 text-xs leading-relaxed text-amber-50">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <MonitorSmartphone className="size-4 text-amber-300" /> {SIMULATOR_LABEL}
              </p>
              <p className="mt-1">
                Try every role (issuer, auditor, suppliers), bonds and Vickrey auctions without a wallet. Same rules and
                error codes as the program; balances, addresses and slots are simulated.
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-white/10 bg-slate-900/80 p-2">
                  <p className="num text-lg font-bold text-white">{store.tenders.length}</p>
                  <p className="text-[10px] text-slate-400">tenders</p>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-900/80 p-2">
                  <p className="num text-lg font-bold text-white">{totalBids}</p>
                  <p className="text-[10px] text-slate-400">sealed bids</p>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-900/80 p-2">
                  <p className="num text-lg font-bold text-white">{finalizedCount}</p>
                  <p className="text-[10px] text-slate-400">finalized</p>
                </div>
              </div>
              {!auth && (
                <button
                  type="button"
                  onClick={openLoginModal}
                  className="mt-3 w-full rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-slate-100"
                >
                  Pick a simulator persona
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* What the program enforces */}
      <section>
        <h2 className="text-lg font-semibold text-ink">What the program enforces</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {RULES.map((p) => {
            const Icon = p.icon;
            return (
              <div key={p.title} className="rounded-2xl border border-line bg-card p-5 shadow-2xs">
                <span className="grid size-9 place-items-center rounded-xl bg-brand-soft text-brand-deep">
                  <Icon className="size-4" />
                </span>
                <h3 className="mt-3.5 text-sm font-semibold text-ink">{p.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted">{p.body}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Known limits */}
      <section className="rounded-3xl border border-amber-300 bg-gold-soft/50 p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
          <TriangleAlert className="size-5 text-gold" /> What it does not prevent
        </h2>
        <ul className="mt-3 grid gap-2 text-xs leading-relaxed text-amber-950 md:grid-cols-2">
          {LIMITS.map((l) => (
            <li key={l} className="rounded-xl bg-white/70 px-3 py-2">
              {l}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-amber-950">The README has the full trust model and the open review findings.</p>
      </section>

      {/* Simulator tour */}
      <section className="rounded-3xl border border-line bg-card p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand">Simulator tour · no wallet needed</p>
            <h2 className="mt-0.5 text-lg font-semibold text-ink">Three seeded tenders, three moments</h2>
          </div>
          <Link href="/awards" className="text-xs font-semibold text-brand hover:underline">
            Printable certificates →
          </Link>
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
              Score suppliers while prices are sealed, fast-forward to reveal, then try to re-score: the rules refuse
              it with CannotScoreAfterRevealStart.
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
              <FileCheck2 className="size-3.5" /> Create a tender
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
