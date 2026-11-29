"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Award, Gavel, Info, Loader2, RefreshCw } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { DevnetTenderActivity, DevnetWalletHistory } from "./DevnetActivity";
import { DevnetBidPanel } from "./DevnetBidPanel";
import { useChainNow, useDevnet } from "./DevnetProvider";
import { DevnetScorePanel } from "./DevnetScorePanel";
import {
  CopyButton,
  Countdown,
  DevnetCard,
  ExplorerAddressLink,
  PhaseBadge,
  TimeStamp,
  primaryButtonClass,
  secondaryButtonClass,
} from "./DevnetUi";
import { fetchBidsForTender, fetchTender, type DevnetBid, type DevnetTender } from "@/lib/devnet/accounts";
import { decodeDevnetError } from "@/lib/devnet/errors";
import { formatAmountWithCurrency, modeExplainer, modeTitle } from "@/lib/devnet/format";
import { finalizeTenderIx, markUnrevealedIx } from "@/lib/devnet/instructions";
import { buildTimeline, canFinalize, getDevnetPhase, nextDeadline, PHASE_HINTS } from "@/lib/devnet/phase";

interface LoadState {
  loaded: boolean;
  tender: DevnetTender | null;
  bids: DevnetBid[];
  error: string | null;
}

function bidStatusText(bid: DevnetBid, tender: DevnetTender): string {
  switch (bid.status) {
    case "Committed":
      return "Sealed";
    case "Revealed":
      return `Revealed ${formatAmountWithCurrency(bid.revealedAmount, tender.currency)}`;
    case "Disqualified":
      return "Disqualified before reveal";
    case "Forfeited":
      return "Never revealed";
  }
}

function eligibilityText(bid: DevnetBid): string | null {
  if (bid.status !== "Revealed") return null;
  if (bid.meetsBounds && bid.meetsTechScore) return "Eligible";
  if (!bid.meetsBounds && !bid.meetsTechScore) return "Not eligible: outside the price bounds and co-signed score below the minimum";
  return bid.meetsBounds ? "Not eligible: co-signed technical score below the minimum" : "Not eligible: outside the price bounds";
}

export function DevnetTenderRoom({ tenderAddress }: { tenderAddress: string }) {
  const { connection, address, publicKey, chainVersion, runAction } = useDevnet();
  const now = useChainNow();
  const tenderKey = useMemo(() => new PublicKey(tenderAddress), [tenderAddress]);
  const [state, setState] = useState<LoadState>({ loaded: false, tender: null, bids: [], error: null });
  const [reloadKey, setReloadKey] = useState(0);
  const [finalizing, setFinalizing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [tender, bids] = await Promise.all([
          fetchTender(connection, tenderKey),
          fetchBidsForTender(connection, tenderKey),
        ]);
        if (!cancelled) setState({ loaded: true, tender, bids, error: null });
      } catch (err) {
        if (!cancelled) setState((prev) => ({ ...prev, loaded: true, error: decodeDevnetError(err).detail }));
      }
    };
    void load();
    const id = window.setInterval(() => void load(), 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [connection, tenderKey, chainVersion, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  const { tender, bids } = state;
  const myBid = useMemo(() => (address ? (bids.find((b) => b.bidder === address) ?? null) : null), [bids, address]);

  if (!state.loaded) {
    return (
      <DevnetCard>
        <p className="inline-flex items-center gap-2 text-sm text-muted">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Reading the tender from devnet…
        </p>
      </DevnetCard>
    );
  }

  if (!tender) {
    return (
      <DevnetCard>
        <p className="text-sm font-semibold text-ink">No BidSeal tender at this address on devnet.</p>
        {state.error && <p className="mt-1 text-xs text-danger">{state.error}</p>}
        <p className="mt-1 text-xs text-muted">
          Address <ExplorerAddressLink address={tenderAddress} chars={8} />
        </p>
        <Link href="/devnet" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-deep hover:underline">
          <ArrowLeft className="size-4" aria-hidden /> All devnet tenders
        </Link>
      </DevnetCard>
    );
  }

  const phase = getDevnetPhase(tender, now ?? 0);
  const timeline = buildTimeline(tender, now ?? 0);
  const next = now !== null ? nextDeadline(tender, now) : null;
  const role = address === tender.issuer ? "issuer" : address === tender.auditor ? "auditor" : null;
  const finalizable = now !== null && canFinalize(tender, now);
  const unrevealedAfterFinal = tender.status === "Finalized" ? bids.filter((b) => b.status === "Committed") : [];
  const winnerIsYou = tender.winner !== null && tender.winner === address;

  async function finalize() {
    if (!publicKey || !tender) return;
    setFinalizing(true);
    const signature = await runAction({
      label: "Finalize tender",
      instructionName: "finalize_tender",
      build: () => [finalizeTenderIx({ caller: publicKey, tender: tenderKey })],
    });
    setFinalizing(false);
    if (signature) reload();
  }

  async function markUnrevealed(bid: DevnetBid) {
    if (!publicKey) return;
    const signature = await runAction({
      label: "Mark bid as never revealed",
      instructionName: "mark_unrevealed",
      build: () => [markUnrevealedIx({ caller: publicKey, tender: tenderKey, bidder: new PublicKey(bid.bidder) })],
    });
    if (signature) reload();
  }

  return (
    <div className="space-y-4">
      <Link href="/devnet" className="inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden /> All devnet tenders
      </Link>

      {/* Header */}
      <DevnetCard>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <PhaseBadge phase={phase} />
              <span className="rounded-full border border-line bg-paper px-2 py-0.5 text-[11px] font-semibold text-muted">
                {tender.recordsOnly ? "Records-only: no tokens move" : "Bonded tender (deposits not supported in this app)"}
              </span>
              {role && (
                <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800">
                  You are the {role}
                </span>
              )}
            </div>
            <h1 className="text-xl font-semibold leading-snug tracking-tight text-ink sm:text-2xl">{tender.title}</h1>
            <p className="text-sm text-muted">
              {modeTitle(tender.mode)}. {modeExplainer(tender.mode)}
            </p>
          </div>
          <button type="button" onClick={reload} className={secondaryButtonClass}>
            <RefreshCw className="size-3.5" aria-hidden /> Refresh
          </button>
        </div>

        <dl className="mt-4 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <dt className="text-muted">Tender account</dt>
            <dd className="flex items-center gap-1.5">
              <ExplorerAddressLink address={tender.address} chars={6} />
              <CopyButton value={tender.address} />
            </dd>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <dt className="text-muted">Amounts in</dt>
            <dd className="font-semibold text-ink">{tender.currency}</dd>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <dt className="text-muted">Issuer</dt>
            <dd>
              <ExplorerAddressLink address={tender.issuer} />
            </dd>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <dt className="text-muted">Auditor</dt>
            <dd>
              <ExplorerAddressLink address={tender.auditor} />
            </dd>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <dt className="text-muted">Price bounds</dt>
            <dd className="text-ink">
              {tender.minAmount > 0n ? `min ${formatAmountWithCurrency(tender.minAmount, tender.currency)}` : "no minimum"}
              {" · "}
              {tender.maxAmount > 0n ? `max ${formatAmountWithCurrency(tender.maxAmount, tender.currency)}` : "no maximum"}
            </dd>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <dt className="text-muted">Minimum technical score</dt>
            <dd className="text-ink">{tender.minTechnicalScore > 0 ? tender.minTechnicalScore : "none"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-muted">Requirements fingerprint (SHA-256)</dt>
            <dd className="break-all font-mono text-[11px] text-ink">{tender.requirementsHashHex}</dd>
          </div>
        </dl>
      </DevnetCard>

      {/* Timeline */}
      <DevnetCard title="Timeline" subtitle={PHASE_HINTS[phase]}>
        <ol className="grid gap-2 sm:grid-cols-4">
          {timeline.map((step) => (
            <li
              key={step.key}
              className={`rounded-xl border p-3 text-xs ${
                step.state === "current"
                  ? "border-brand bg-brand-soft"
                  : step.state === "done"
                    ? "border-line bg-paper text-muted"
                    : "border-line bg-white"
              }`}
            >
              <p className="font-semibold text-ink">{step.title}</p>
              <p className="mt-1 text-muted">
                {step.key === "Finalize" ? "From" : "Until"} <TimeStamp unix={step.endsAt} />
              </p>
              {step.state === "current" && next && step.key !== "Finalize" && (
                <p className="mt-1">
                  <Countdown target={next.at} now={now} prefix={next.label} />
                </p>
              )}
            </li>
          ))}
        </ol>
        <p className="mt-2 text-[11px] text-muted">
          Deadlines are enforced by the program using the Solana cluster clock, which can differ from your device by a
          few seconds.
        </p>
      </DevnetCard>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="min-w-0 space-y-4 wrap-anywhere">
          {(role === null || myBid) && <DevnetBidPanel tender={tender} myBid={myBid} now={now} onChanged={reload} />}
          {role && <DevnetScorePanel role={role} tender={tender} bids={bids} now={now} onChanged={reload} />}
          {role && !myBid && (
            <p className="text-xs text-muted">
              Insiders cannot bid from this wallet. Switch Phantom to another account to try the bidder side.
            </p>
          )}
        </div>

        <div className="min-w-0 space-y-4 wrap-anywhere">
          {/* Result */}
          <DevnetCard title={tender.status === "Finalized" ? "Result (final, recorded on devnet)" : "Result"}>
            {tender.status === "Finalized" ? (
              tender.hasWinner && tender.winner ? (
                <div className="space-y-2 text-sm">
                  <p className="inline-flex items-center gap-2 font-semibold text-ink">
                    <Award className="size-4 text-brand" aria-hidden /> Winner{" "}
                    <ExplorerAddressLink address={tender.winner} chars={6} />
                    {winnerIsYou && <span className="rounded bg-brand-soft px-1.5 text-[11px] text-brand-deep">you</span>}
                  </p>
                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <dt className="text-muted">Winning bid</dt>
                    <dd className="num font-semibold text-ink">
                      {formatAmountWithCurrency(tender.winningAmount, tender.currency)}
                    </dd>
                    <dt className="text-muted">Clearing amount</dt>
                    <dd className="num font-semibold text-ink">
                      {formatAmountWithCurrency(tender.clearingAmount, tender.currency)}
                    </dd>
                    <dt className="text-muted">Runner-up bid</dt>
                    <dd className="num text-ink">
                      {tender.hasRunnerUp ? formatAmountWithCurrency(tender.runnerUpAmount, tender.currency) : "none"}
                    </dd>
                    <dt className="text-muted">Bids</dt>
                    <dd className="text-ink">
                      {tender.commitCount} sealed · {tender.revealedCount} revealed · {tender.eligibleRevealedCount} eligible
                    </dd>
                  </dl>
                  <p className="text-[11px] text-muted">
                    Computed by the program from the revealed bids. Records-only: this is a record of the award, not a
                    payment.
                  </p>
                </div>
              ) : (
                <p className="text-sm text-muted">
                  Finalized with no winner: no eligible bid was revealed ({tender.commitCount} sealed,{" "}
                  {tender.revealedCount} revealed).
                </p>
              )
            ) : phase === "Reveal" || phase === "Finalizable" ? (
              <div className="space-y-2 text-xs">
                {tender.hasWinner && tender.winner ? (
                  <p className="text-ink">
                    Provisional leader <ExplorerAddressLink address={tender.winner} /> with{" "}
                    <strong className="num">{formatAmountWithCurrency(tender.winningAmount, tender.currency)}</strong>
                    {tender.mode === "VickreySecondPrice" && (
                      <> (would pay {formatAmountWithCurrency(tender.clearingAmount, tender.currency)})</>
                    )}
                    . It can change until the reveal window closes.
                  </p>
                ) : (
                  <p className="text-muted">No eligible bid revealed yet.</p>
                )}
                <p className="text-muted">
                  {tender.revealedCount} of {tender.commitCount} sealed bids revealed.
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted">
                {tender.status === "Cancelled"
                  ? "Cancelled before any bid."
                  : "Prices are still sealed. Results appear as bidders reveal."}
              </p>
            )}

            {finalizable && (
              <div className="mt-3 space-y-1.5 border-t border-line pt-3">
                <button
                  type="button"
                  className={primaryButtonClass}
                  disabled={!publicKey || finalizing}
                  onClick={() => void finalize()}
                >
                  <Gavel className="size-4" aria-hidden />
                  {finalizing ? "Working…" : "Finalize tender"}
                </button>
                <p className="text-[11px] text-muted">
                  {publicKey
                    ? "Anyone can finalize once the reveal window has closed. It records the result permanently."
                    : "Connect Phantom to finalize. Anyone can do it once the reveal window has closed."}
                </p>
              </div>
            )}
          </DevnetCard>

          {/* Bids */}
          <DevnetCard title={`Sealed bids (${bids.length})`} subtitle="Read from the Bid accounts on devnet.">
            {bids.length === 0 ? (
              <p className="text-xs text-muted">No bids yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {bids.map((bid) => (
                  <li key={bid.address} className="space-y-0.5 py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <ExplorerAddressLink address={bid.bidder} />
                        {bid.bidder === address && (
                          <span className="rounded bg-violet-50 px-1.5 text-[10px] font-semibold text-violet-800">you</span>
                        )}
                        {bid.managed && (
                          <span className="rounded bg-paper px-1.5 text-[10px] font-semibold text-muted">relayer bid</span>
                        )}
                      </span>
                      <span className={bid.status === "Revealed" ? "num font-semibold text-ink" : "text-muted"}>
                        {bidStatusText(bid, tender)}
                      </span>
                    </div>
                    <p className="text-muted">
                      Committed <TimeStamp unix={bid.committedAt} />
                      {bid.techScored
                        ? ` · score ${bid.techScore} (co-signed)`
                        : bid.techScoreProposed
                          ? ` · score ${bid.proposedTechScore} proposed`
                          : ""}
                    </p>
                    {eligibilityText(bid) && <p className="text-muted">{eligibilityText(bid)}</p>}
                    <p className="truncate font-mono text-[10px] text-slate-400" title={bid.commitmentHex}>
                      seal {bid.commitmentHex}
                    </p>
                    {unrevealedAfterFinal.includes(bid) && publicKey && (
                      <button
                        type="button"
                        className={`${secondaryButtonClass} mt-1`}
                        onClick={() => void markUnrevealed(bid)}
                      >
                        Mark as never revealed
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </DevnetCard>
        </div>
      </div>

      {/* Honest limits */}
      <DevnetCard
        title={
          <span className="inline-flex items-center gap-1.5">
            <Info className="size-4 text-muted" aria-hidden /> What this proves, and what it does not
          </span>
        }
      >
        <ul className="list-disc space-y-1.5 pl-5 text-xs text-muted">
          <li>
            On devnet: the tender&apos;s rules and deadlines, each bid&apos;s SHA-256 seal and technical fingerprint,
            co-signed scores, every reveal, and the result computed by the program. Nobody can change a seal or a
            locked score afterwards.
          </li>
          <li>
            Not on-chain: prices until their bidder reveals them, receipts (price and salt), and the texts behind each
            fingerprint. Prices are hidden by a hash with a random salt, not encrypted; a lost receipt means the bid can
            never be revealed.
          </li>
          <li>
            Reveals are optional and one at a time, so a bidder who controls several wallets can open only the most
            useful price after seeing others (a &quot;last look&quot;). Records-only tenders have no deposit to
            discourage this.
          </li>
          <li>The issuer and auditor wallets cannot bid; other wallets they control can.</li>
          {tender.minTechnicalScore > 0 && (
            <li>
              A score counts only when both the issuer and the auditor sign it, and only a co-signed score below the
              minimum excludes a bid, so neither can exclude a bidder alone. Acting together, they can co-sign any
              score before the reveal.
            </li>
          )}
          <li>This is a test network: devnet SOL and these records have no monetary value.</li>
        </ul>
      </DevnetCard>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <DevnetTenderActivity tenderAddress={tender.address} />
        <DevnetWalletHistory />
      </div>
    </div>
  );
}
