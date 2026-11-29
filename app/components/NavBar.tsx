"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  ChevronDown,
  Coins,
  LayoutDashboard,
  Lock,
  LogOut,
  RotateCcw,
  Users,
} from "lucide-react";
import { AuthModal, GoogleLogo } from "./AuthModal";
import { SIMULATOR_LABEL } from "./SimulatorNotice";
import { shortKey } from "@/lib/crypto";
import { useAuthSession } from "@/lib/session";
import { useBidSeal } from "@/lib/store-context";

/** Pages of the in-browser simulator (nothing on them is sent to Solana). */
const SIMULATOR_LINKS = [
  { href: "/simulator", label: "Tenders", match: ["/simulator", "/tender"] },
  { href: "/workspace", label: "Workspace", match: ["/workspace"] },
  { href: "/new", label: "Publish", match: ["/new"] },
  { href: "/awards", label: "Awards", match: ["/awards"] },
  { href: "/cheat", label: "Attack tests", match: ["/cheat"] },
];

const isUnder = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

type PageMode = "devnet" | "simulator" | "neutral";

function pageMode(pathname: string): PageMode {
  if (isUnder(pathname, "/devnet")) return "devnet";
  if (SIMULATOR_LINKS.some((link) => link.match.some((prefix) => isUnder(pathname, prefix)))) return "simulator";
  return "neutral";
}

export function NavBar() {
  const pathname = usePathname();
  const { store, activeActor, resetDemo } = useBidSeal();
  const { auth, openLoginModal, selectJudgePersona, claimTestUsdc, signOut } = useAuthSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const mode = pageMode(pathname);
  const onDevnet = mode === "devnet";

  // Count pending blind scores / disqualifications awaiting Auditor co-signature
  const pendingAuditorItems = store.tenders.reduce(
    (acc, t) =>
      acc +
      t.bids.filter(
        (b) =>
          b.status === "Committed" &&
          ((b.techScoreProposed && !b.techScored) || b.disqualificationProposed),
      ).length,
    0,
  );

  return (
    <>
      {/* Persistent mode strip: says plainly whether this page touches Solana */}
      <div className="no-print border-b border-slate-800 bg-slate-950 px-4 py-1.5 text-center text-[11px] text-slate-300">
        {onDevnet ? (
          <span className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              Live on Solana devnet
            </span>
            <span className="text-slate-500">·</span>
            <span>Transactions are signed in your Phantom wallet. Devnet SOL has no monetary value.</span>
          </span>
        ) : mode === "simulator" ? (
          <span className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
              <span className="size-1.5 rounded-full bg-amber-300" />
              {SIMULATOR_LABEL}
            </span>
            <span className="hidden text-slate-500 sm:inline">·</span>
            <span className="hidden sm:inline">Balances and USDC are simulated. Google sign-in is a preview.</span>
            <Link href="/devnet" className="font-semibold text-emerald-400 hover:underline">
              Try the live devnet flow →
            </Link>
          </span>
        ) : (
          <span className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              Live devnet pages: real transactions you sign in Phantom
            </span>
            <span className="text-slate-500">·</span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
              <span className="size-1.5 rounded-full bg-amber-300" />
              Simulator pages: run in your browser, nothing is sent to Solana
            </span>
          </span>
        )}
      </div>

      <header className="no-print sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-xl bg-ink text-white shadow-xs">
                <Lock className="size-4 text-emerald-400" />
              </span>
              <div>
                <div className="flex items-center gap-1.5 font-semibold tracking-tight text-ink">
                  <span className="text-base">BidSeal</span>
                  <span className="rounded-md border border-brand/25 bg-brand-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand-deep">
                    v2
                  </span>
                </div>
              </div>
            </Link>

            <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-1">
              <Link
                href="/devnet"
                aria-current={onDevnet ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold transition-colors ${
                  onDevnet
                    ? "bg-emerald-600 text-white"
                    : "border border-emerald-600/30 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                }`}
              >
                <span className={`size-1.5 rounded-full ${onDevnet ? "bg-white" : "bg-emerald-500"}`} />
                Live on devnet
              </Link>
              <span className="ml-2 mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-gold">Simulator</span>
              {SIMULATOR_LINKS.map((item) => {
                const active = item.match.some((prefix) => isUnder(pathname, prefix));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-medium transition-colors ${
                      active ? "bg-ink text-white" : "text-muted hover:bg-paper hover:text-ink"
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.href === "/workspace" && mode === "simulator" && pendingAuditorItems > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                          active ? "bg-emerald-400 text-slate-950" : "bg-brand-soft text-brand-deep"
                        }`}
                      >
                        {pendingAuditorItems}
                      </span>
                    )}
                  </Link>
                );
              })}
              <span aria-hidden className="mx-1 h-4 w-px bg-line" />
              <Link
                href="/verify"
                aria-current={isUnder(pathname, "/verify") ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-medium transition-colors ${
                  isUnder(pathname, "/verify") ? "bg-ink text-white" : "text-muted hover:bg-paper hover:text-ink"
                }`}
              >
                Verifier
              </Link>
            </nav>
          </div>

          {/* Simulator account bar: only on simulator pages. /devnet pages use the Phantom wallet bar. */}
          {mode === "simulator" && (
            <div className="flex items-center gap-2">
              {!auth ? (
                <>
                  <button
                    type="button"
                    onClick={openLoginModal}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-ink px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
                  >
                    <Users className="size-4" />
                    <span>Sign in (simulator)</span>
                  </button>
                  <button
                    type="button"
                    onClick={resetDemo}
                    title="Reset the simulator"
                    aria-label="Reset the simulator"
                    className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-line bg-white px-2.5 py-2 text-xs font-medium text-muted hover:border-slate-400 hover:text-ink"
                  >
                    <RotateCcw className="size-3.5" />
                  </button>
                </>
              ) : (
                <div className="relative flex items-center gap-2">
                  {activeActor.usdcBalance === 0 ? (
                    <button
                      type="button"
                      onClick={() => claimTestUsdc(1_500)}
                      className="hidden items-center gap-1 rounded-xl border border-brand/30 bg-brand-soft px-3 py-2 text-xs font-semibold text-brand-deep hover:bg-emerald-100 sm:inline-flex"
                    >
                      <Coins className="size-3.5" /> Add simulated USDC
                    </button>
                  ) : (
                    <span className="num hidden rounded-xl border border-line bg-paper px-3 py-2 text-xs font-semibold text-ink sm:inline-block">
                      {activeActor.usdcBalance.toLocaleString("en-US")} sim USDC
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => setMenuOpen((v) => !v)}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-line bg-white px-3 py-1.5 text-xs shadow-2xs hover:border-slate-400"
                  >
                    <span className="grid size-6 place-items-center rounded-lg bg-brand-soft font-semibold text-brand-deep">
                      {auth.method === "pollar" ? <GoogleLogo className="size-3.5" /> : auth.displayName.charAt(0)}
                    </span>
                    <span className="max-w-[140px] truncate text-left font-semibold text-ink">{auth.displayName}</span>
                    <span className="hidden rounded bg-paper px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted md:inline">
                      {activeActor.role}
                    </span>
                    <ChevronDown className="size-3.5 text-muted" />
                  </button>

                  {menuOpen && (
                    <div
                      onMouseLeave={() => setMenuOpen(false)}
                      className="absolute right-0 top-12 z-40 w-72 rounded-2xl border border-line bg-white p-3 text-xs shadow-xl"
                    >
                      <div className="border-b border-line pb-2.5">
                        <p className="font-semibold text-ink">{auth.displayName}</p>
                        <p className="truncate text-[11px] text-muted">{auth.email ?? auth.org}</p>
                        <p className="mt-1 font-mono text-[10px] text-slate-500">
                          Solana: {shortKey(auth.address, 6)} ·{" "}
                          {auth.method === "pollar"
                            ? "Google preview"
                            : auth.method === "phantom"
                              ? "Phantom"
                              : "Simulator persona"}
                        </p>
                      </div>

                      <div className="mt-2 space-y-1">
                        <Link
                          href="/workspace"
                          onClick={() => setMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-2.5 py-2 font-medium text-ink hover:bg-paper"
                        >
                          <LayoutDashboard className="size-3.5 text-brand" /> My workspace &amp; seal receipts
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            claimTestUsdc(1_500);
                            setMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-ink hover:bg-paper"
                        >
                          <Coins className="size-3.5 text-brand" /> +1,500 simulated USDC (not real)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            openLoginModal();
                          }}
                          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-ink hover:bg-paper"
                        >
                          <Users className="size-3.5 text-brand" /> Switch account or persona…
                        </button>
                      </div>

                      <div className="mt-2 border-t border-line pt-2">
                        <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted">
                          Simulator personas
                        </p>
                        <div className="mt-1 grid grid-cols-2 gap-1">
                          {store.actors.slice(1, 5).map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => {
                                selectJudgePersona(a.id);
                                setMenuOpen(false);
                              }}
                              className={`truncate rounded-lg px-2 py-1 text-left text-[11px] font-medium ${
                                activeActor.id === a.id
                                  ? "bg-brand-soft font-semibold text-brand-deep"
                                  : "text-muted hover:bg-paper hover:text-ink"
                              }`}
                            >
                              {a.name}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            resetDemo();
                            setMenuOpen(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-muted hover:bg-paper hover:text-ink"
                        >
                          <RotateCcw className="size-3.5" /> Reset simulator
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            signOut();
                            setMenuOpen(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-semibold text-danger hover:bg-danger-soft"
                        >
                          <LogOut className="size-3.5" /> Sign out
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      <AuthModal />
    </>
  );
}
