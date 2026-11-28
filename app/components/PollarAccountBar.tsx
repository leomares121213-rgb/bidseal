"use client";

/**
 * Native Pollar SDK 0.12.0 wallet controls (`@pollar/react`) for Google-authenticated users:
 * Balance, Receive QR, Payment History, and Active Sessions.
 */

import "@pollar/react/styles.css";
import { Component, type ReactNode } from "react";
import { History, QrCode, Smartphone, Wallet } from "lucide-react";
import { usePollar } from "@pollar/react";

interface ModalShortcut {
  key: string;
  label: string;
  sub: string;
  open: unknown;
  Icon: typeof Wallet;
}

function PollarShortcutsInner() {
  const pollar = usePollar();
  const items: ModalShortcut[] = [
    {
      key: "balance",
      label: "Pollar Balance",
      sub: "USDC & gasless account",
      open: pollar.openWalletBalanceModal,
      Icon: Wallet,
    },
    {
      key: "receive",
      label: "Fund via QR",
      sub: "Deposit USDC to bid",
      open: pollar.openReceiveModal,
      Icon: QrCode,
    },
    {
      key: "history",
      label: "Bond Transfers",
      sub: "Escrow & refund log",
      open: pollar.openTxHistoryModal,
      Icon: History,
    },
    {
      key: "sessions",
      label: "Trusted Devices",
      sub: "Active Google sessions",
      open: pollar.openSessionsModal,
      Icon: Smartphone,
    },
  ];

  const available = items.filter(
    (x): x is ModalShortcut & { open: () => void } => typeof x.open === "function",
  );
  if (available.length === 0) return null;

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-block size-2 rounded-full bg-emerald-500" />
          <h2 className="text-sm font-semibold text-ink">Pollar Embedded Solana Wallet</h2>
        </div>
        <span className="text-xs text-muted">Google Sign-In · Zero Seed Phrase · Gas Sponsored</span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {available.map(({ key, label, sub, open, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => open()}
            className="flex items-center gap-2.5 rounded-xl border border-line bg-paper/60 px-3 py-2.5 text-left transition-colors hover:border-brand/40 hover:bg-white"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-deep">
              <Icon className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-semibold text-ink">{label}</span>
              <span className="block truncate text-[11px] text-muted">{sub}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

class SafePollarBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

export function PollarAccountBar() {
  return (
    <SafePollarBoundary>
      <PollarShortcutsInner />
    </SafePollarBoundary>
  );
}
