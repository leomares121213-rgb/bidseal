"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, CircleCheck, Droplets, Loader2, LogOut, Radio, Wallet } from "lucide-react";
import { useDevnet } from "./DevnetProvider";
import { CopyButton, ExplorerAddressLink, ExplorerTxLink, secondaryButtonClass } from "./DevnetUi";
import { APPROX_BID_COST_SOL, DEVNET_FAUCET_URL, DEVNET_PROGRAM_ID } from "@/lib/devnet/config";
import { decodeDevnetError } from "@/lib/devnet/errors";
import { lamportsToSol } from "@/lib/devnet/format";

const TABS = [
  { href: "/devnet", label: "Live tenders" },
  { href: "/devnet/new", label: "Create a tender" },
];

function StatusDot({ status }: { status: "checking" | "ok" | "bad" | "error" }) {
  if (status === "checking") return <Loader2 className="size-3.5 animate-spin text-muted" aria-hidden />;
  if (status === "ok") return <CircleCheck className="size-3.5 text-brand" aria-hidden />;
  return <AlertTriangle className="size-3.5 text-danger" aria-hidden />;
}

export function DevnetWalletBar() {
  const pathname = usePathname();
  const {
    cluster,
    program,
    address,
    connected,
    connecting,
    walletName,
    walletsReady,
    detectedWallets,
    phantomInstalled,
    connectWallet,
    disconnectWallet,
    walletError,
    balanceLamports,
    requestAirdrop,
  } = useDevnet();
  const [airdrop, setAirdrop] = useState<{ state: "idle" | "busy" | "done" | "error"; text?: string; sig?: string }>({
    state: "idle",
  });

  const lowBalance = balanceLamports !== null && balanceLamports < APPROX_BID_COST_SOL * 2 * 1_000_000_000;
  const otherWallets = detectedWallets.filter((w) => w.name !== "Phantom");

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-emerald-900/20 bg-slate-950 p-4 text-slate-200 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-white">
              <Radio className="size-4 text-emerald-400" aria-hidden />
              Live on Solana devnet
            </p>
            <p className="max-w-xl text-xs leading-relaxed text-slate-300">
              These pages send real transactions to the BidSeal program on devnet, a public test network. Devnet SOL is
              free and has no value. Tenders created and bid on here are records-only: no tokens or deposits move.
            </p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-300">
              <li className="inline-flex items-center gap-1.5">
                <StatusDot status={cluster.status} />
                {cluster.status === "ok"
                  ? "RPC is devnet (genesis hash checked)"
                  : cluster.status === "checking"
                    ? "Checking cluster…"
                    : (cluster.detail ?? "Cluster check failed")}
              </li>
              <li className="inline-flex items-center gap-1.5">
                <StatusDot status={program.status} />
                {program.status === "ok" ? (
                  <span className="inline-flex items-center gap-1">
                    Program deployed:
                    <a
                      className="font-mono text-emerald-300 underline underline-offset-2"
                      href={`https://explorer.solana.com/address/${DEVNET_PROGRAM_ID.toBase58()}?cluster=devnet`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {DEVNET_PROGRAM_ID.toBase58().slice(0, 6)}…
                    </a>
                  </span>
                ) : program.status === "checking" ? (
                  "Checking program…"
                ) : (
                  (program.detail ?? "Program check failed")
                )}
              </li>
            </ul>
          </div>

          <div className="flex min-w-0 flex-col items-stretch gap-2 sm:items-end">
            {connected && address ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2">
                <Wallet className="size-4 text-violet-300" aria-hidden />
                <span className="text-xs text-slate-300">{walletName ?? "Wallet"}</span>
                <span className="font-mono text-xs text-white">
                  {address.slice(0, 4)}…{address.slice(-4)}
                </span>
                <CopyButton value={address} label="Copy" />
                <span className="num text-xs font-semibold text-emerald-300">
                  {balanceLamports === null ? "…" : `${lamportsToSol(balanceLamports)} SOL`}
                </span>
                <button
                  type="button"
                  onClick={disconnectWallet}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  <LogOut className="size-3" aria-hidden /> Disconnect
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => connectWallet("Phantom")}
                  disabled={connecting || !walletsReady}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-phantom px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-violet-700 disabled:opacity-60"
                >
                  {connecting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Wallet className="size-4" aria-hidden />}
                  {/* Same text on the server and in the hydration render; wallets are known only after it. */}
                  {!walletsReady || phantomInstalled ? (connecting ? "Connecting…" : "Connect Phantom") : "Install Phantom"}
                </button>
                {otherWallets.map((w) => (
                  <button
                    key={w.name}
                    type="button"
                    onClick={() => connectWallet(w.name)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-700 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500"
                  >
                    {w.name}
                  </button>
                ))}
              </div>
            )}
            <p className="max-w-xs text-[11px] text-slate-300 sm:text-right">
              <span className="font-semibold text-white">Switch Phantom to devnet</span> so its preview matches: Settings
              → Developer Settings → Testnet Mode on → Solana Devnet. BidSeal sends every transaction to devnet only.
            </p>
            {walletError && (
              <p className="text-[11px] font-medium text-red-300" role="alert">
                {walletError}
              </p>
            )}
          </div>
        </div>

        {connected && lowBalance && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
            <Droplets className="size-4 shrink-0" aria-hidden />
            <span>
              You need a little devnet SOL (about {APPROX_BID_COST_SOL} SOL per bid for account rent and fees).
            </span>
            <a
              href={DEVNET_FAUCET_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-white underline underline-offset-2"
            >
              Open the devnet faucet
            </a>
            <button
              type="button"
              disabled={airdrop.state === "busy"}
              onClick={() => {
                setAirdrop({ state: "busy" });
                requestAirdrop()
                  .then((sig) => setAirdrop({ state: "done", sig }))
                  .catch((err: unknown) =>
                    setAirdrop({
                      state: "error",
                      text: `Airdrop refused (${decodeDevnetError(err).detail}). The public faucet is often rate-limited; use the faucet link.`,
                    }),
                  );
              }}
              className="rounded-lg border border-amber-200/40 px-2 py-1 font-semibold text-white hover:bg-amber-400/20 disabled:opacity-60"
            >
              {airdrop.state === "busy" ? "Requesting…" : "Try a 0.5 SOL airdrop"}
            </button>
            {airdrop.state === "done" && airdrop.sig && (
              <span className="inline-flex items-center gap-1">
                Airdrop confirmed: <ExplorerTxLink signature={airdrop.sig} />
              </span>
            )}
            {airdrop.state === "error" && <span className="text-red-200">{airdrop.text}</span>}
          </div>
        )}
      </div>

      <nav aria-label="Devnet pages" className="flex flex-wrap items-center gap-1.5">
        {TABS.map((tab) => {
          const active = tab.href === "/devnet" ? pathname === "/devnet" : pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`rounded-xl px-3 py-1.5 text-sm font-medium ${
                active ? "bg-ink text-white" : "text-muted hover:bg-white hover:text-ink"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
        <Link href="/simulator" className={`${secondaryButtonClass} ml-auto`}>
          Simulator (runs in your browser, nothing on-chain)
        </Link>
        {address && (
          <span className="hidden text-[11px] text-muted md:inline">
            Your wallet on Explorer: <ExplorerAddressLink address={address} />
          </span>
        )}
      </nav>
    </div>
  );
}
