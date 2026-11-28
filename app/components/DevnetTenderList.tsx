"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Loader2, Plus, RefreshCw, Users } from "lucide-react";
import { useChainNow, useDevnet } from "./DevnetProvider";
import { Countdown, DevnetCard, ExplorerAddressLink, PhaseBadge, TimeStamp, secondaryButtonClass } from "./DevnetUi";
import { fetchAllTenders, type DevnetTender } from "@/lib/devnet/accounts";
import { decodeDevnetError } from "@/lib/devnet/errors";
import { modeTitle } from "@/lib/devnet/format";
import { getDevnetPhase, nextDeadline, type DevnetPhase } from "@/lib/devnet/phase";

const PHASE_RANK: Record<DevnetPhase, number> = {
  Commit: 0,
  Review: 1,
  Reveal: 2,
  Finalizable: 3,
  Finalized: 4,
  Cancelled: 5,
};

function sortTenders(tenders: DevnetTender[], now: number): DevnetTender[] {
  return [...tenders].sort((a, b) => {
    const pa = getDevnetPhase(a, now);
    const pb = getDevnetPhase(b, now);
    if (PHASE_RANK[pa] !== PHASE_RANK[pb]) return PHASE_RANK[pa] - PHASE_RANK[pb];
    if (pa === "Finalized" || pa === "Cancelled") return b.revealDeadline - a.revealDeadline;
    const na = nextDeadline(a, now)?.at ?? a.revealDeadline;
    const nb = nextDeadline(b, now)?.at ?? b.revealDeadline;
    return na - nb;
  });
}

export function DevnetTenderList() {
  const { connection, program, address, chainVersion } = useDevnet();
  const now = useChainNow();
  const [tenders, setTenders] = useState<DevnetTender[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<"open" | "all">("all");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const list = await fetchAllTenders(connection);
        if (cancelled) return;
        setTenders(list);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(decodeDevnetError(err).detail);
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    };
    void load();
    const id = window.setInterval(() => void load(), 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [connection, chainVersion, reloadKey]);

  const visible = useMemo(() => {
    if (!tenders || now === null) return [];
    const sorted = sortTenders(tenders, now);
    return filter === "open" ? sorted.filter((t) => getDevnetPhase(t, now) === "Commit") : sorted;
  }, [tenders, now, filter]);

  const openCount = tenders && now !== null ? tenders.filter((t) => getDevnetPhase(t, now) === "Commit").length : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Tenders on Solana devnet</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Every row is a Tender account read from the BidSeal program on devnet. Prices are published only as SHA-256
            fingerprints until each bidder reveals their own bid. Anyone can browse; bidding needs Phantom on devnet.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setRefreshing(true);
              setReloadKey((k) => k + 1);
            }}
            className={secondaryButtonClass}
          >
            {refreshing ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />}
            Refresh
          </button>
          <Link
            href="/devnet/new"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="size-3.5" aria-hidden /> Create a tender
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs" role="tablist" aria-label="Filter tenders">
        {(
          [
            ["all", `All (${tenders?.length ?? 0})`],
            ["open", `Open for bids (${openCount})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            onClick={() => setFilter(key)}
            className={`rounded-full border px-3 py-1 font-semibold ${
              filter === key ? "border-ink bg-ink text-white" : "border-line bg-white text-muted hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {program.status === "bad" && (
        <DevnetCard>
          <p className="text-sm text-ink">
            The BidSeal program is not deployed on devnet yet, so there are no live tenders. The simulator still works
            in your browser.
          </p>
        </DevnetCard>
      )}

      {error && (
        <DevnetCard>
          <p className="text-sm font-medium text-danger" role="alert">
            Could not load tenders: {error}
          </p>
        </DevnetCard>
      )}

      {tenders === null && !error ? (
        <DevnetCard>
          <p className="inline-flex items-center gap-2 text-sm text-muted">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Reading tenders from devnet…
          </p>
        </DevnetCard>
      ) : visible.length === 0 && !error ? (
        <DevnetCard>
          <p className="text-sm text-muted">
            {filter === "open" ? "No tender is open for bids right now." : "No tenders on devnet yet."}{" "}
            <Link href="/devnet/new" className="font-semibold text-brand-deep underline underline-offset-2">
              Create one with Phantom
            </Link>
            .
          </p>
        </DevnetCard>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {visible.map((tender) => {
            const phase = getDevnetPhase(tender, now ?? 0);
            const next = now !== null ? nextDeadline(tender, now) : null;
            const role =
              address === tender.issuer ? "You are the issuer" : address === tender.auditor ? "You are the auditor" : null;
            return (
              <li key={tender.address}>
                <article className="flex h-full flex-col rounded-2xl border border-line bg-card p-4 shadow-2xs transition hover:border-slate-300">
                  <div className="flex flex-wrap items-center gap-2">
                    <PhaseBadge phase={phase} />
                    {!tender.recordsOnly && (
                      <span className="rounded-full border border-amber-300 bg-gold-soft px-2 py-0.5 text-[11px] font-semibold text-gold">
                        Bonded (not supported here)
                      </span>
                    )}
                    {role && (
                      <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800">
                        {role}
                      </span>
                    )}
                  </div>
                  <h2 className="mt-2 text-base font-semibold leading-snug text-ink">
                    <Link href={`/devnet/${tender.address}`} className="hover:underline">
                      {tender.title}
                    </Link>
                  </h2>
                  <p className="text-xs text-muted">
                    {modeTitle(tender.mode)} · amounts in {tender.currency}
                    {tender.minTechnicalScore > 0 ? ` · min. technical score ${tender.minTechnicalScore}` : ""}
                  </p>

                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                    <div>
                      <dt className="text-muted">Sealed bids</dt>
                      <dd className="num inline-flex items-center gap-1 font-semibold text-ink">
                        <Users className="size-3.5 text-muted" aria-hidden />
                        {tender.commitCount}
                        {tender.revealedCount > 0 ? ` · ${tender.revealedCount} revealed` : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">{next ? next.label : "Reveal closed"}</dt>
                      <dd>{next ? <Countdown target={next.at} now={now} /> : <TimeStamp unix={tender.revealDeadline} />}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-muted">Bidding closes</dt>
                      <dd>
                        <TimeStamp unix={tender.commitDeadline} />
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-muted">Reveal window</dt>
                      <dd>
                        <TimeStamp unix={tender.revealStart} /> → <TimeStamp unix={tender.revealDeadline} />
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
                    <span className="text-[11px] text-muted">
                      Tender account <ExplorerAddressLink address={tender.address} />
                    </span>
                    <Link
                      href={`/devnet/${tender.address}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-deep hover:underline"
                    >
                      {phase === "Commit" ? "Bid with Phantom" : "Open"} <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
