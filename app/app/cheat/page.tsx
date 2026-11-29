"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { FlaskConical, Play, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { SimulatorBadge } from "@/components/SimulatorNotice";
import idlJson from "@/lib/idl/bidseal.json";
import { runAdversarialCheatSuite, type CheatScenarioResult } from "@/lib/engine";

const DISCRIMINATOR_MAP = new Map<string, string>(
  idlJson.instructions.map((ix) => [
    ix.name,
    `0x${ix.discriminator.map((b) => b.toString(16).padStart(2, "0")).join("")}`,
  ]),
);

export default function CheatArenaPage() {
  const [results, setResults] = useState<CheatScenarioResult[] | null>(null);
  const [running, setRunning] = useState(false);

  const previewScenarios = useMemo(
    () => runAdversarialCheatSuite().map((r) => ({ ...r, blocked: false, errorCode: "Not run yet" })),
    [],
  );

  function executeSuite() {
    setRunning(true);
    setTimeout(() => {
      setResults(runAdversarialCheatSuite());
      setRunning(false);
    }, 150);
  }

  const scenarios = results ?? previewScenarios;
  const total = scenarios.length;
  const refused = results ? results.filter((r) => r.blocked).length : 0;
  const withProgramTest = scenarios.filter((r) => r.programTest !== null).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-slate-800 bg-slate-950 p-6 text-white shadow-md sm:p-8">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/20 px-3 py-1 text-xs font-semibold text-red-200">
              <ShieldAlert className="size-3.5" /> Attack tests
            </span>
            <SimulatorBadge />
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Try {total} rigging attempts against BidSeal&apos;s rules</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            The button runs {total} attacks (self-bidding, late bids, price changes at reveal, re-scoring after prices
            open, and relayer overreach) against the <strong className="text-white">in-browser simulator</strong>, not
            against Solana. The simulator uses the program&apos;s rules and error codes. Separately, {withProgramTest} of the{" "}
            {total} refusals are asserted against the compiled program by the Rust tests in{" "}
            <code className="text-emerald-300">programs/bidseal/tests</code> (LiteSVM), named on each card.
          </p>
        </div>

        <button
          type="button"
          onClick={executeSuite}
          disabled={running}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-400 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-emerald-300 disabled:opacity-60"
        >
          <Play className="size-4" />
          {running ? `Running ${total} attacks…` : results ? `Run all ${total} again` : `Run all ${total} in the simulator`}
        </button>
      </div>

      {results && (
        <div
          role="status"
          className="animate-rise flex items-start gap-3 rounded-2xl border border-brand/30 bg-brand-soft px-5 py-4 text-sm text-brand-deep"
        >
          <ShieldCheck className="mt-0.5 size-5 shrink-0" />
          <p>
            <strong>
              {refused} / {total} attacks refused by BidSeal&apos;s rules
            </strong>{" "}
            (run here in the simulator; {withProgramTest} of them are also asserted on the compiled program by Rust
            tests). These are attacks the rules block. They do not cover the known limits below.
          </p>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {scenarios.map((item) => {
          const ran = results !== null;
          const disc = DISCRIMINATOR_MAP.get(item.instruction);
          return (
            <div
              key={item.id}
              className="flex min-w-0 flex-col justify-between rounded-3xl border border-line bg-card p-5 shadow-2xs wrap-anywhere"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-semibold text-ink">{item.title}</h2>
                  {ran ? (
                    item.blocked ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-semibold text-danger">
                        <XCircle className="size-3.5" /> REFUSED
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-gold-soft px-2.5 py-0.5 text-xs font-semibold text-gold">
                        NOT REFUSED
                      </span>
                    )
                  ) : (
                    <span className="rounded-full bg-paper px-2.5 py-0.5 text-xs font-medium text-muted">Ready</span>
                  )}
                </div>

                <p className="mt-2 text-xs leading-relaxed text-muted">{item.attackerStory}</p>

                <div className="mt-3 rounded-2xl border border-line/70 bg-paper p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted">
                    <span>
                      Instruction: <strong className="text-ink">{item.instruction}</strong>
                    </span>
                    {disc && <span title="8-byte instruction discriminator from the program's IDL">IDL disc: {disc}</span>}
                  </div>
                  {ran && (
                    <>
                      <p className="mt-1.5 font-mono text-xs font-semibold text-danger">{item.errorCode}</p>
                      <p className="mt-1 text-ink">{item.errorMessage}</p>
                    </>
                  )}
                </div>
              </div>

              <div className="mt-3 space-y-1.5 border-t border-line pt-3 text-xs">
                <p className="text-brand-deep">
                  <strong>Rule:</strong> {item.whyImpossible}
                </p>
                <p className="flex items-start gap-1.5 text-muted">
                  <FlaskConical className="mt-0.5 size-3.5 shrink-0 text-brand" />
                  {item.programTest ? (
                    <span>
                      Also asserted on the compiled program: <code className="text-ink">{item.programTest.test}</code>{" "}
                      in <code>{item.programTest.file}</code>
                    </span>
                  ) : (
                    <span>No Rust test asserts this exact case yet (simulator only).</span>
                  )}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <section className="rounded-3xl border border-line bg-card p-6 text-xs leading-relaxed text-muted shadow-xs">
        <h2 className="text-base font-semibold text-ink">What these tests do not cover</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <strong className="text-ink">Last look:</strong> one company can seal several prices from different keys and
            reveal only the one that just beats a rival. In bonded tenders each unopened bid burns its bond; records-only
            tenders make it free.
          </li>
          <li>
            <strong className="text-ink">Issuer and auditor together:</strong> if both collude they can co-sign any score
            or disqualification before reveal. Alone, neither can exclude a bid.
          </li>
          <li>
            <strong className="text-ink">Google (Pollar) bids:</strong> the relayer records the commitment for a Google
            bidder and the program cannot check it was passed through unchanged; USDC sent to a bond box that is never
            swept has no exit yet. That flow is a preview here and sends no payments.
          </li>
          <li>
            <strong className="text-ink">Cartels and spec-writing:</strong> nothing on-chain stops suppliers agreeing
            prices in advance, or an official writing the specification around one supplier.
          </li>
        </ul>
        <p className="mt-3">
          Full list in the README&apos;s &quot;Trust model and limits&quot;. For real transactions, see the{" "}
          <Link href="/devnet" className="font-semibold text-brand hover:underline">
            live devnet flow
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
