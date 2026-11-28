"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { CheckCircle2, Lock, Sparkles, Users, Wallet, X } from "lucide-react";
import type { DemoActor } from "@/lib/engine";
import { useAuthSession } from "@/lib/session";
import { useBidSeal } from "@/lib/store-context";

export function GoogleLogo({ className = "size-4" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className}>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.6 10.6 0 0 0 12 1 11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z"
      />
    </svg>
  );
}

export function AuthModal() {
  const {
    loginModalOpen,
    closeLoginModal,
    pollarLiveConfigured,
    phantomInstalled,
    walletConnecting,
    startGoogleSignIn,
    startPhantomConnect,
    selectJudgePersona,
  } = useAuthSession();
  const { store } = useBidSeal();

  const [email, setEmail] = useState("bids@aurora-systems.io");
  const [name, setName] = useState("Aurora Systems Ltd.");
  const [org, setOrg] = useState("Global Infrastructure Supplier");
  const [role, setRole] = useState<DemoActor["role"]>("vendor");
  const [showCustomForm, setShowCustomForm] = useState(false);

  if (!loginModalOpen) return null;

  function handlePreviewGoogleSubmit(e: FormEvent) {
    e.preventDefault();
    startGoogleSignIn({ email, name, org, role });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bidseal-auth-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
    >
      <div className="animate-rise relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-line bg-white p-6 shadow-2xl sm:p-7">
        <button
          type="button"
          onClick={closeLoginModal}
          aria-label="Close sign-in dialog"
          className="absolute right-4 top-4 rounded-xl p-2 text-muted hover:bg-paper hover:text-ink"
        >
          <X className="size-4" />
        </button>

        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-ink text-white">
            <Lock className="size-4 text-emerald-400" />
          </span>
          <div>
            <h2 id="bidseal-auth-title" className="text-lg font-semibold tracking-tight text-ink">
              Sign in to BidSeal
            </h2>
            <p className="text-xs text-muted">Simulator personas, a Google sign-in preview, or your Phantom wallet</p>
          </div>
        </div>

        {/* Google via Pollar: PREVIEW in BidSeal */}
        <div className="mt-5 rounded-2xl border border-brand/30 bg-brand-soft/45 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-deep">
              <Sparkles className="size-3.5" /> Google sign-in (preview)
            </span>
            <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-ink shadow-2xs">
              Pollar SDK 0.12.0 · preview
            </span>
          </div>

          {pollarLiveConfigured ? (
            <button
              type="button"
              onClick={() => startGoogleSignIn()}
              className="mt-3 flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
            >
              <span className="grid size-6 place-items-center rounded-md bg-white">
                <GoogleLogo />
              </span>
              Continue with Google (preview)
            </button>
          ) : (
            <div className="mt-3 space-y-2.5">
              <button
                type="button"
                onClick={() => startGoogleSignIn({ email, name, org, role })}
                className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
              >
                <span className="grid size-6 place-items-center rounded-md bg-white">
                  <GoogleLogo />
                </span>
                Preview Google sign-in as {name}
              </button>

              <button
                type="button"
                onClick={() => setShowCustomForm((v) => !v)}
                className="w-full text-center text-xs font-medium text-brand-deep hover:underline"
              >
                {showCustomForm ? "Hide preview profile" : "Change the preview email & organization…"}
              </button>

              {showCustomForm && (
                <form onSubmit={handlePreviewGoogleSubmit} className="space-y-2.5 rounded-xl bg-white p-3 text-xs border border-line">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-semibold text-muted">Work Email</span>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-line px-2.5 py-1.5 text-ink outline-none focus:border-brand"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-muted">Company / Agency Name</span>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-line px-2.5 py-1.5 text-ink outline-none focus:border-brand"
                      />
                    </label>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block">
                      <span className="font-semibold text-muted">Department / Bio</span>
                      <input
                        required
                        value={org}
                        onChange={(e) => setOrg(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-line px-2.5 py-1.5 text-ink outline-none focus:border-brand"
                      />
                    </label>
                    <label className="block">
                      <span className="font-semibold text-muted">Account Role</span>
                      <select
                        value={role}
                        onChange={(e) => setRole(e.target.value as DemoActor["role"])}
                        className="mt-1 w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-ink outline-none focus:border-brand"
                      >
                        <option value="vendor">Vendor / Supplier</option>
                        <option value="issuer">Procurement Issuer</option>
                        <option value="auditor">Independent Auditor</option>
                      </select>
                    </label>
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-brand py-2 font-semibold text-white hover:bg-brand-deep"
                  >
                    Create preview account
                  </button>
                </form>
              )}
            </div>
          )}

          <ul className="mt-3 space-y-1 text-xs text-slate-700">
            <li className="flex items-start gap-1.5">
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-brand" />
              {pollarLiveConfigured
                ? "Signs you in with Pollar and uses your Pollar address in the simulator. No transactions are sent."
                : "No Google login happens here: this creates a simulator account from the details above."}
            </li>
            <li className="flex items-start gap-1.5">
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-brand" />
              Bonds for Google bids are simulated; BidSeal never sends USDC from a Pollar wallet.
            </li>
          </ul>
        </div>

        {/* Phantom: self-custody (the live devnet flow signs with it) */}
        <div className="mt-3 space-y-1.5">
          <button
            type="button"
            disabled={walletConnecting}
            onClick={startPhantomConnect}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-slate-400 hover:bg-paper disabled:opacity-60"
          >
            <Wallet className="size-4 text-phantom" />
            {walletConnecting
              ? "Connecting Phantom…"
              : phantomInstalled
                ? "Connect Phantom (self-custody)"
                : "Phantom not detected: use a simulator wallet"}
          </button>
          <p className="text-center text-[11px] text-muted">
            {phantomInstalled ? (
              <>
                In the simulator your address is only an identity. The{" "}
                <Link href="/devnet" onClick={closeLoginModal} className="font-semibold text-brand hover:underline">
                  live devnet flow
                </Link>{" "}
                asks Phantom to sign real devnet transactions.
              </>
            ) : (
              <>
                For the live devnet flow,{" "}
                <a
                  href="https://phantom.com/download"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-brand hover:underline"
                >
                  install Phantom
                </a>{" "}
                and switch it to devnet.
              </>
            )}
          </p>
        </div>

        {/* Judge Multi-Party Persona Switcher */}
        <details className="mt-4 rounded-2xl border border-line bg-paper/70 p-3.5 text-xs">
          <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-ink [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-1.5">
              <Users className="size-3.5 text-brand" /> Simulator personas (issuer, auditor, suppliers)
            </span>
            <span className="text-muted">▾</span>
          </summary>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
            Act as any seeded participant to try issuer + auditor co-signing and supplier reveals. Simulator only:
          </p>
          <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
            {store.actors.slice(0, 6).map((actor) => (
              <button
                key={actor.id}
                type="button"
                onClick={() => selectJudgePersona(actor.id)}
                className="flex items-center justify-between rounded-xl border border-line bg-white px-3 py-2 text-left hover:border-brand"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">{actor.name}</span>
                  <span className="block truncate text-[10px] text-muted">{actor.role.toUpperCase()}</span>
                </span>
                <span className="ml-2 shrink-0 font-semibold text-brand">Use →</span>
              </button>
            ))}
          </div>
        </details>
      </div>
    </div>
  );
}
