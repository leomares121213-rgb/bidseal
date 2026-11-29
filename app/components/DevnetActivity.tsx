"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { useDevnet } from "./DevnetProvider";
import { DevnetCard, ExplorerAddressLink, ExplorerTxLink, TimeStamp, secondaryButtonClass } from "./DevnetUi";
import { decodeDevnetError } from "@/lib/devnet/errors";
import { shortAddress } from "@/lib/devnet/format";
import {
  historyFromCache,
  listSignatures,
  pendingSignatures,
  readTransactionDetails,
  type BidSealTxRecord,
  type SignatureRow,
} from "@/lib/devnet/history";

interface HistoryState {
  address: string | null;
  records: BidSealTxRecord[] | null;
  pending: number;
  /** True when reading stopped with transactions still pending (refresh continues). */
  stalled: boolean;
  error: string | null;
}

/** Most rounds of paced reads per load (each round reads up to 5 transactions). */
const MAX_ROUNDS = 15;
/** Pause after the RPC answers "too many requests". */
const RATE_LIMIT_PAUSE_MS = 6_000;

function useHistory(address: string | null, limit: number) {
  const { connection, chainVersion } = useDevnet();
  const [state, setState] = useState<HistoryState>({
    address: null,
    records: null,
    pending: 0,
    stalled: false,
    error: null,
  });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    let timer: number | undefined;
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, ms);
      });

    const run = async () => {
      // Give the RPC a moment to index a just-confirmed transaction.
      if (chainVersion > 0) await wait(1_500);
      if (cancelled) return;
      let rows: SignatureRow[];
      try {
        rows = await listSignatures(connection, new PublicKey(address), limit);
      } catch (err) {
        if (!cancelled) setState((prev) => ({ ...prev, address, error: decodeDevnetError(err).detail }));
        return;
      }
      // Show what is already known, then read the rest a few at a time (the public RPC allows
      // about 10 transaction reads per 10 seconds); what is loaded stays on screen meanwhile.
      for (let round = 0; !cancelled; round++) {
        const { records, pending } = historyFromCache(rows);
        const stalled = pending > 0 && round >= MAX_ROUNDS;
        setState({ address, records, pending, stalled, error: null });
        if (pending === 0 || stalled) return;
        const { rateLimited } = await readTransactionDetails(connection, pendingSignatures(rows), { budget: 5 });
        if (rateLimited && !cancelled) await wait(RATE_LIMIT_PAUSE_MS);
      }
    };
    void run();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [address, connection, chainVersion, limit, reloadKey]);

  const current = state.address === address;
  return {
    records: address && current ? state.records : null,
    pending: current ? state.pending : 0,
    stalled: current && state.stalled,
    error: current ? state.error : null,
    reload: () => setReloadKey((k) => k + 1),
  };
}

function PendingNote({ pending, stalled }: { pending: number; stalled: boolean }) {
  if (pending <= 0) return null;
  if (stalled) {
    return (
      <p className="mt-2 text-[11px] text-muted">
        {pending} more transaction{pending === 1 ? "" : "s"} could not be read yet: the public devnet RPC is limiting
        requests. Refresh to continue.
      </p>
    );
  }
  return (
    <p className="mt-2 inline-flex items-center gap-2 text-[11px] text-muted">
      <Loader2 className="size-3 animate-spin" aria-hidden />
      Reading {pending} more transaction{pending === 1 ? "" : "s"} from devnet (the public RPC allows about 10 reads
      per 10 seconds)…
    </p>
  );
}

function RecordList({ records, showTender }: { records: BidSealTxRecord[]; showTender: boolean }) {
  return (
    <ol className="divide-y divide-line">
      {records.map((record) => (
        <li key={record.signature} className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs">
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-ink">
              {record.actions.map((a) => a.label).join(" + ")}
              {!record.ok && (
                <span className="ml-2 rounded bg-danger-soft px-1.5 py-0.5 text-[10px] text-danger">
                  Failed (rejected, nothing changed)
                </span>
              )}
              {record.ok && (
                <span className="ml-2 rounded bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand-deep">Confirmed</span>
              )}
            </p>
            {!record.ok && record.error && (
              <p className="text-danger">
                {record.error.detail}
                {record.error.name ? <span className="ml-1 font-mono text-[10px]">({record.error.name})</span> : null}
              </p>
            )}
            <p className="text-muted">
              {record.blockTime ? <TimeStamp unix={record.blockTime} /> : `slot ${record.slot}`}
              {record.feePayer && (
                <>
                  {" · signed by "}
                  <ExplorerAddressLink address={record.feePayer} />
                </>
              )}
              {showTender && record.actions[0]?.accounts.tender && (
                <>
                  {" · "}
                  <Link
                    href={`/devnet/${record.actions[0].accounts.tender}`}
                    className="font-mono text-brand-deep underline underline-offset-2"
                  >
                    tender {shortAddress(record.actions[0].accounts.tender)}
                  </Link>
                </>
              )}
            </p>
          </div>
          <ExplorerTxLink signature={record.signature} />
        </li>
      ))}
    </ol>
  );
}

/** Every BidSeal transaction that touched this tender account, read from devnet. */
export function DevnetTenderActivity({ tenderAddress }: { tenderAddress: string }) {
  const { records, pending, stalled, error, reload } = useHistory(tenderAddress, 20);
  return (
    <DevnetCard
      title="On-chain activity for this tender"
      subtitle="Read from devnet: the latest 20 transactions that touched the tender account, including rejected attempts."
      action={
        <button type="button" className={secondaryButtonClass} onClick={reload}>
          <RefreshCw className="size-3.5" aria-hidden /> Refresh
        </button>
      }
    >
      {error ? (
        <p className="text-xs text-danger">{error}</p>
      ) : records === null ? (
        <p className="inline-flex items-center gap-2 text-xs text-muted">
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Loading…
        </p>
      ) : records.length === 0 && pending === 0 ? (
        <p className="text-xs text-muted">No transactions found yet.</p>
      ) : (
        <RecordList records={records} showTender={false} />
      )}
      <PendingNote pending={pending} stalled={stalled} />
    </DevnetCard>
  );
}

/** The connected wallet's BidSeal transactions (newest first), read from devnet. */
export function DevnetWalletHistory() {
  const { address } = useDevnet();
  const { records, pending, stalled, error, reload } = useHistory(address, 15);
  if (!address) return null;
  return (
    <DevnetCard
      title="Your BidSeal transactions"
      subtitle={
        <>
          From devnet, for wallet <ExplorerAddressLink address={address} /> (its latest 15 transactions; BidSeal ones
          shown).
        </>
      }
      action={
        <button type="button" className={secondaryButtonClass} onClick={reload}>
          <RefreshCw className="size-3.5" aria-hidden /> Refresh
        </button>
      }
    >
      {error ? (
        <p className="text-xs text-danger">{error}</p>
      ) : records === null ? (
        <p className="inline-flex items-center gap-2 text-xs text-muted">
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Loading…
        </p>
      ) : records.length === 0 && pending === 0 ? (
        <p className="text-xs text-muted">No BidSeal transactions from this wallet yet.</p>
      ) : (
        <RecordList records={records} showTender />
      )}
      <PendingNote pending={pending} stalled={stalled} />
    </DevnetCard>
  );
}
