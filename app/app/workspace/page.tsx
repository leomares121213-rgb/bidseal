"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Coins,
  Download,
  FileCheck2,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { ActionNotice, noticeFromFailure, type Notice } from "@/components/ActionNotice";
import { GoogleLogo } from "@/components/AuthModal";
import { PollarAccountBar } from "@/components/PollarAccountBar";
import { SimulatorBanner } from "@/components/SimulatorNotice";
import { pollarConfigured } from "@/lib/config";
import { formatMoney, shortKey } from "@/lib/crypto";
import { claimBondAction, getTenderPhase } from "@/lib/engine";
import { useAuthSession } from "@/lib/session";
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

export default function WorkspacePage() {
  const { store, activeActor, runAction } = useBidSeal();
  const { auth, openLoginModal, startPhantomConnect, claimTestUsdc } = useAuthSession();
  const [notice, setNotice] = useState<Notice | null>(null);

  if (!auth) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <div className="rounded-3xl border border-line bg-card p-8 text-center shadow-xs">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-ink text-white">
            <Lock className="size-5 text-emerald-400" />
          </span>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-ink">Sign in to your simulator workspace</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            See your sealed bids, download your plain-text seal receipts, reclaim simulated bonds, and co-sign technical
            scores. Everything here runs in your browser; nothing is sent to Solana.
          </p>

          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={openLoginModal}
              className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <span className="grid size-6 place-items-center rounded bg-white">
                <GoogleLogo />
              </span>
              Sign in (personas, Google preview{pollarConfigured ? " via Pollar" : ""})
            </button>
            <button
              type="button"
              onClick={startPhantomConnect}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-5 py-2.5 text-sm font-semibold text-ink hover:border-slate-400"
            >
              <Wallet className="size-4 text-phantom" /> Connect Phantom (simulator identity)
            </button>
          </div>

          <p className="mt-4 text-xs text-muted">
            Here your Phantom address is only a simulator identity and nothing is signed. To sign real devnet
            transactions, use the{" "}
            <Link href="/devnet" className="font-semibold text-brand hover:underline">
              live devnet flow
            </Link>
            . Google sign-in is a preview in BidSeal: it creates a simulator account and never sends tokens.
          </p>
        </div>
      </div>
    );
  }

  const myBids = store.tenders.flatMap((t) =>
    t.bids
      .filter((b) => b.bidder === activeActor.pubkey)
      .map((bid) => ({ tender: t, bid, phase: getTenderPhase(t, store.nowSec) })),
  );

  const lockedBondTotal = myBids.reduce(
    (sum, { bid }) => (bid.bondLocked > 0 && !bid.bondSettled && bid.status !== "Forfeited" ? sum + bid.bondLocked : sum),
    0,
  );

  const pendingAuditorTasks = store.tenders.flatMap((t) =>
    t.bids
      .filter(
        (b) =>
          b.status === "Committed" &&
          ((b.techScoreProposed && !b.techScored) || b.disqualificationProposed),
      )
      .map((bid) => ({ tender: t, bid })),
  );

  const managedTenders = store.tenders.filter(
    (t) => t.issuer === activeActor.pubkey || t.auditor === activeActor.pubkey,
  );

  const needsOnboarding = activeActor.usdcBalance === 0 && myBids.length === 0;

  return (
    <div className="space-y-6">
      <SimulatorBanner />

      {/* Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-line bg-card p-6 shadow-xs">
        <div className="flex items-center gap-3.5">
          <span className="grid size-12 place-items-center rounded-2xl bg-brand-soft font-bold text-brand-deep">
            {auth.method === "pollar" ? <GoogleLogo className="size-5" /> : auth.displayName.charAt(0)}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-ink">{activeActor.name}</h1>
              <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-deep">
                {auth.method === "pollar"
                  ? "Google preview"
                  : auth.method === "phantom"
                    ? "Phantom address (simulator identity)"
                    : `Simulator persona · ${activeActor.role.toUpperCase()}`}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted">
              {auth.email ?? activeActor.org} · Address{" "}
              <code className="font-mono text-ink">{shortKey(activeActor.pubkey, 8)}</code>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => claimTestUsdc(1_500)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-brand/30 bg-brand-soft px-3.5 py-2 text-xs font-semibold text-brand-deep hover:bg-emerald-100"
          >
            <Coins className="size-3.5" /> +1,500 simulated USDC
          </button>
          <Link
            href="/new"
            className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Create a tender <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>

      {/* Quick start: add simulated USDC before the first bonded bid */}
      {needsOnboarding && (
        <section className="rounded-3xl border border-brand/30 bg-brand-soft/45 p-6">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-deep">
            <Sparkles className="size-4" /> Quick start (simulator)
          </div>
          <h2 className="mt-1 text-lg font-semibold text-ink">Seal your first bid in about 30 seconds</h2>

          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className="rounded-2xl border border-brand/25 bg-white p-4 text-xs">
              <span className="inline-flex items-center gap-1 font-semibold text-brand-deep">
                <CheckCircle2 className="size-4" /> Step 1 · Account ready
              </span>
              <p className="mt-1 text-muted">
                Signed in as <strong>{activeActor.name}</strong> (simulator account).
              </p>
            </div>

            <div className="rounded-2xl border border-brand bg-white p-4 text-xs shadow-xs">
              <p className="font-semibold text-ink">Step 2 · Add simulated USDC</p>
              <p className="mt-1 text-muted">Add 1,500 simulated USDC to cover the bid bond. These are not real tokens.</p>
              <button
                type="button"
                onClick={() => claimTestUsdc(1_500)}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 font-semibold text-white hover:bg-brand-deep"
              >
                <Coins className="size-3.5" /> Add 1,500 simulated USDC
              </button>
            </div>

            <div className="rounded-2xl border border-line bg-white p-4 text-xs">
              <p className="font-semibold text-ink">Step 3 · Seal a Vickrey bid</p>
              <p className="mt-1 text-muted">Open the 5G spectrum Vickrey auction (#2) and seal a secret price.</p>
              <Link
                href="/tender/2"
                className="mt-2.5 inline-flex items-center gap-1 font-semibold text-brand hover:underline"
              >
                Open Tender #2 <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Pollar's own wallet modals (only when Pollar keys are configured; no payments are sent) */}
      {pollarConfigured && auth.method === "pollar" && <PollarAccountBar />}

      {/* 4 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-card p-5 shadow-2xs">
          <p className="text-xs font-medium text-muted">Simulated USDC balance</p>
          <p className="num mt-1.5 text-2xl font-bold text-ink">
            {activeActor.usdcBalance.toLocaleString("en-US")} <span className="text-sm font-medium text-muted">sim USDC</span>
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-card p-5 shadow-2xs">
          <p className="text-xs font-medium text-muted">My sealed bids</p>
          <p className="num mt-1.5 text-2xl font-bold text-ink">{myBids.length}</p>
        </div>
        <div className="rounded-2xl border border-line bg-card p-5 shadow-2xs">
          <p className="text-xs font-medium text-muted">Bonds locked (simulated)</p>
          <p className="num mt-1.5 text-2xl font-bold text-brand-deep">
            {lockedBondTotal.toLocaleString("en-US")} <span className="text-sm font-medium text-muted">sim USDC</span>
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-card p-5 shadow-2xs">
          <p className="text-xs font-medium text-muted">Waiting for the auditor</p>
          <p className="num mt-1.5 text-2xl font-bold text-ink">{pendingAuditorTasks.length}</p>
        </div>
      </div>

      {/* Pending Auditor Inbox */}
      {pendingAuditorTasks.length > 0 && (
        <section className="rounded-3xl border border-amber-300 bg-gold-soft/55 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gold">
                <Award className="size-3.5" /> Auditor inbox
              </span>
              <h2 className="mt-0.5 text-lg font-semibold text-ink">
                Proposals waiting for the auditor&apos;s co-signature
              </h2>
            </div>
          </div>

          <div className="mt-3 grid gap-2.5">
            {pendingAuditorTasks.map(({ tender, bid }) => (
              <div
                key={`${tender.id}:${bid.bidder}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/70 bg-white px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-ink">
                    {tender.title} · Vendor: <span className="text-brand-deep">{bid.bidderName}</span>
                  </p>
                  <p className="mt-0.5 text-muted">
                    {bid.techScoreProposed && !bid.techScored
                      ? `Proposed technical score: ${bid.proposedTechScore}/100 (prices still sealed)`
                      : `Proposed disqualification: ${bid.disqualificationReason}`}
                  </p>
                </div>
                <Link
                  href={`/tender/${tender.id}`}
                  className="inline-flex items-center gap-1 rounded-xl bg-ink px-3.5 py-2 font-semibold text-white hover:bg-slate-800"
                >
                  Review &amp; co-sign <ArrowRight className="size-3.5" />
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* My Sealed Bids & Local Secret Vault */}
      <section className="rounded-3xl border border-line bg-card p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
              <KeyRound className="size-4 text-brand" /> My sealed bids &amp; seal receipts
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Your receipts (price + 256-bit salt) are stored unencrypted in this browser&apos;s localStorage and in the
              file you downloaded. Anyone with the receipt can see your price, so keep it private until reveal.
            </p>
          </div>
          <Link href="/tender/2" className="text-xs font-semibold text-brand hover:underline">
            Browse open tenders →
          </Link>
        </div>

        {myBids.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-line bg-paper p-6 text-center text-xs text-muted">
            You haven&apos;t submitted a sealed bid under <strong>{activeActor.name}</strong> yet.{" "}
            <Link href="/tender/2" className="font-semibold text-brand hover:underline">
              Open Tender #2 (5G Spectrum Vickrey Auction)
            </Link>{" "}
            to seal one now.
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {myBids.map(({ tender, bid, phase }) => {
              const receipt = store.localReceipts[`${tender.address}:${bid.bidder}`];
              const canClaimBond =
                tender.bondAmount > 0 &&
                !bid.bondSettled &&
                (bid.status === "Disqualified" || (phase === "Finalized" && bid.status === "Revealed"));

              return (
                <div
                  key={`${tender.id}:${bid.bidder}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper/60 p-4 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/tender/${tender.id}`} className="text-sm font-semibold text-ink hover:text-brand">
                        {tender.title}
                      </Link>
                      <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-ink border border-line">
                        {bid.status === "Committed" ? "Sealed" : bid.status}
                      </span>
                      {bid.managed && (
                        <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand-deep">
                          Google preview
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-muted">
                      Commitment: {shortKey(bid.commitment, 12)} · simulated slot #{bid.committedSlot}
                      {receipt && bid.status === "Committed" && (
                        <span className="ml-2 font-sans text-ink">
                          · Your sealed price (only you see this): <strong>{formatMoney(Number(receipt.amount), tender.currency)}</strong>
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {phase === "Reveal" && bid.status === "Committed" && (
                      <Link
                        href={`/tender/${tender.id}`}
                        className="inline-flex items-center gap-1 rounded-xl bg-brand px-3.5 py-2 font-semibold text-white hover:bg-brand-deep"
                      >
                        Reveal my bid →
                      </Link>
                    )}
                    {canClaimBond && (
                      <button
                        type="button"
                        onClick={() => {
                          const where = `ws:${tender.id}:${bid.bidder}`;
                          const outcome = runAction((prev) =>
                            claimBondAction(prev, { tenderId: tender.id, bidderPubkey: bid.bidder }),
                          );
                          setNotice(
                            outcome.ok
                              ? {
                                  tone: "ok",
                                  where,
                                  title: "Bond refunded (simulated)",
                                  detail: `${formatMoney(bid.bondLocked, tender.currency)} returned to your simulator balance.`,
                                }
                              : noticeFromFailure(outcome.error, where),
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-brand px-3.5 py-2 font-semibold text-white hover:bg-brand-deep"
                      >
                        <ShieldCheck className="size-3.5" /> Refund {formatMoney(bid.bondLocked, tender.currency)}
                      </button>
                    )}
                    {receipt && (
                      <button
                        type="button"
                        onClick={() => downloadJson(`bidseal-seal-tender-${tender.id}.json`, receipt)}
                        className="inline-flex items-center gap-1 rounded-xl border border-line bg-white px-3 py-2 font-semibold text-ink hover:border-slate-400"
                      >
                        <Download className="size-3.5" /> Download receipt
                      </button>
                    )}
                    <Link
                      href={`/tender/${tender.id}`}
                      className="rounded-xl border border-line bg-white px-3 py-2 font-semibold text-ink hover:border-slate-400"
                    >
                      Open tender
                    </Link>
                  </div>
                  <ActionNotice
                    notice={notice}
                    where={`ws:${tender.id}:${bid.bidder}`}
                    onDismiss={() => setNotice(null)}
                    className="w-full"
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Tenders Managed by Current User */}
      {managedTenders.length > 0 && (
        <section className="rounded-3xl border border-line bg-card p-6 shadow-xs">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
            <FileCheck2 className="size-4 text-brand" /> Tenders where I am issuer or auditor ({managedTenders.length})
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {managedTenders.map((t) => {
              const phase = getTenderPhase(t, store.nowSec);
              const myRole = t.issuer === activeActor.pubkey ? "Issuer" : "Auditor";
              return (
                <Link
                  key={t.id}
                  href={`/tender/${t.id}`}
                  className="flex items-center justify-between rounded-2xl border border-line bg-paper/60 p-4 text-xs hover:border-brand"
                >
                  <div className="min-w-0 pr-3">
                    <span className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold uppercase text-brand-deep border border-line">
                      {myRole} · {phase}
                    </span>
                    <p className="mt-1.5 truncate text-sm font-semibold text-ink">{t.title}</p>
                    <p className="mt-0.5 text-muted">{t.bids.length} sealed bids</p>
                  </div>
                  <ArrowRight className="size-4 shrink-0 text-brand" />
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
