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
import { pollarConfigured } from "@/lib/config";
import { shortKey } from "@/lib/crypto";
import { useAuthSession } from "@/lib/session";
import { useBidSeal } from "@/lib/store-context";

const NAV_LINKS = [
  { href: "/", label: "Tenders" },
  { href: "/workspace", label: "Workspace" },
  { href: "/awards", label: "Awards" },
  { href: "/new", label: "Publish" },
  { href: "/cheat", label: "Security (12)" },
  { href: "/verify", label: "Verifier" },
];

export function NavBar() {
  const pathname = usePathname();
  const { store, activeActor, resetDemo } = useBidSeal();
  const { auth, openLoginModal, selectJudgePersona, claimTestUsdc, signOut } = useAuthSession();
  const [menuOpen, setMenuOpen] = useState(false);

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
      {/* Persistent Honest Mode Strip (Astra UX Rule #1) */}
      <div className="no-print border-b border-slate-800 bg-slate-950 px-4 py-1.5 text-center text-[11px] text-slate-300">
        <span className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            {pollarConfigured ? "Solana Devnet · Pollar Test Mode" : "Interactive Preview · Solana Devnet Spec"}
          </span>
          <span className="text-slate-500">·</span>
          <span>Test USDC carries no real monetary value.</span>
          <span className="hidden text-slate-500 sm:inline">·</span>
          <span className="hidden sm:inline">
            Google sign-in &amp; gasless bid bonds powered by <strong className="text-white">Pollar 0.12.0</strong>
          </span>
        </span>
      </div>

      <header className="no-print sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-6">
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
                <p className="hidden text-[11px] text-muted sm:block">Tamper-proof procurement &amp; Vickrey auctions</p>
              </div>
            </Link>

            <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-0.5">
              {NAV_LINKS.map((item) => {
                const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition-colors ${
                      active ? "bg-ink text-white" : "text-muted hover:bg-paper hover:text-ink"
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.href === "/workspace" && pendingAuditorItems > 0 && (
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
            </nav>
          </div>

          {/* Right Auth & Account Bar */}
          <div className="flex items-center gap-2">
            {!auth ? (
              <>
                <button
                  type="button"
                  onClick={openLoginModal}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-ink px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
                >
                  <span className="grid size-5 place-items-center rounded bg-white">
                    <GoogleLogo className="size-3.5" />
                  </span>
                  <span>Sign in with Google</span>
                </button>
                <button
                  type="button"
                  onClick={resetDemo}
                  title="Reset demo state"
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
                    <Coins className="size-3.5" /> Get Free Test USDC
                  </button>
                ) : (
                  <span className="num hidden rounded-xl border border-line bg-paper px-3 py-2 text-xs font-semibold text-ink sm:inline-block">
                    {activeActor.usdcBalance.toLocaleString("en-US")} USDC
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
                          ? "Pollar Gasless"
                          : auth.method === "phantom"
                            ? "Phantom"
                            : "Demo Persona"}
                      </p>
                    </div>

                    <div className="mt-2 space-y-1">
                      <Link
                        href="/workspace"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-2.5 py-2 font-medium text-ink hover:bg-paper"
                      >
                        <LayoutDashboard className="size-3.5 text-brand" /> My Workspace &amp; Vaulted Receipts
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          claimTestUsdc(1_500);
                          setMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-ink hover:bg-paper"
                      >
                        <Coins className="size-3.5 text-brand" /> Faucet: +1,500 Test USDC
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          openLoginModal();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left font-medium text-ink hover:bg-paper"
                      >
                        <Users className="size-3.5 text-brand" /> Switch Account / Judge Persona…
                      </button>
                    </div>

                    <div className="mt-2 border-t border-line pt-2">
                      <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted">
                        Quick Role Switch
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
                        <RotateCcw className="size-3.5" /> Reset Demo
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
        </div>
      </header>

      <AuthModal />
    </>
  );
}
