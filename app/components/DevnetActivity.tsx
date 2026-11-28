"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { useDevnet } from "./DevnetProvider";
import { DevnetCard, ExplorerAddressLink, ExplorerTxLink, TimeStamp, secondaryButtonClass } from "./DevnetUi";
import { decodeDevnetError } from "@/lib/devnet/errors";
import { shortAddress } from "@/lib/devnet/format";
import { fetchBidSealHistory, type BidSealTxRecord } from "@/lib/devnet/history";

function useHistory(address: string | null, limit: number) {
  const { connection, chainVersion } = useDevnet();
  const [records, setRecords] = useState<BidSealTxRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    const load = async () => {
      try {
        const list = await fetchBidSealHistory(connection, new PublicKey(address), { limit });
        if (cancelled) return;
        setRecords(list);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(decodeDevnetError(err).detail);
      }
    };
    // Give the RPC a moment to index a just-confirmed transaction.
    const timer = window.setTimeout(() => void load(), chainVersion > 0 ? 1_500 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [address, connection, chainVersion, limit, reloadKey]);

  return { records: address ? records : null, error, reload: () => setReloadKey((k) => k + 1) };
}

function RecordList({ records, showTender }: { records: BidSealTxRecord[]; showTender: boolean }) {
  return (
    <ol className="divide-y divide-line">
      {records.map((record) => (
        <li key={record.signature} className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs">
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-ink">
              {record.actions.map((a) => a.label).join(" + ")}
              {!record.ok && <span className="ml-2 rounded bg-danger-soft px-1.5 py-0.5 text-[10px] text-danger">Failed</span>}
              {record.ok && (
                <span className="ml-2 rounded bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand-deep">Confirmed</span>
              )}
            </p>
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
  const { records, error, reload } = useHistory(tenderAddress, 30);
  return (
    <DevnetCard
      title="On-chain activity for this tender"
      subtitle="Read from devnet: the latest 30 transactions that touched the tender account."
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
      ) : records.length === 0 ? (
        <p className="text-xs text-muted">No transactions found yet.</p>
      ) : (
        <RecordList records={records} showTender={false} />
      )}
    </DevnetCard>
  );
}

/** The connected wallet's BidSeal transactions (newest first), read from devnet. */
export function DevnetWalletHistory() {
  const { address } = useDevnet();
  const { records, error, reload } = useHistory(address, 25);
  if (!address) return null;
  return (
    <DevnetCard
      title="Your BidSeal transactions"
      subtitle={
        <>
          From devnet, for wallet <ExplorerAddressLink address={address} /> (latest 25 transactions, BidSeal ones shown).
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
      ) : records.length === 0 ? (
        <p className="text-xs text-muted">No BidSeal transactions from this wallet yet.</p>
      ) : (
        <RecordList records={records} showTender />
      )}
    </DevnetCard>
  );
}
