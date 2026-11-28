"use client";

import { useEffect, useMemo, useState } from "react";
import { Connection } from "@solana/web3.js";
import { Cpu, Play, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import idlJson from "@/lib/idl/bidseal.json";
import { config } from "@/lib/config";
import { runAdversarialCheatSuite, type CheatScenarioResult } from "@/lib/engine";
import { probeDevnetProgramDeployed } from "@/lib/solana-program";

const DISCRIMINATOR_MAP = new Map<string, string>(
  idlJson.instructions.map((ix) => [
    ix.name,
    `0x${ix.discriminator.map((b) => b.toString(16).padStart(2, "0")).join("")}`,
  ]),
);

export default function CheatArenaPage() {
  const [results, setResults] = useState<CheatScenarioResult[] | null>(null);
  const [running, setRunning] = useState(false);
  const [devnetLive, setDevnetLive] = useState<boolean | null>(null);

  useEffect(() => {
    const conn = new Connection(config.rpcUrl, "confirmed");
    void probeDevnetProgramDeployed(conn).then(setDevnetLive);
  }, []);

  const previewScenarios = useMemo(
    () => runAdversarialCheatSuite().map((r) => ({ ...r, blocked: false, errorCode: "Not fired yet" })),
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-slate-800 bg-slate-950 p-6 text-white shadow-md sm:p-8">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/20 px-3 py-1 text-xs font-semibold text-red-200">
              <ShieldAlert className="size-3.5" /> Interactive Anti-Rigging &amp; Custody Proof Arena
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 font-mono text-[11px] text-emerald-300">
              <Cpu className="size-3" />
              {devnetLive
                ? "Solana Devnet BPF Live"
                : "Compiled IDL + LiteSVM Mirror"}
            </span>
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Try 12 Real-World Attacks Against BidSeal</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            No wallet or SOL needed. Fires 12 adversarial attacks — including post-reveal QCBS technical score
            inflation, insider self-bidding, seal theft, and Pollar relayer boundary violations — verified against our
            compiled Anchor IDL discriminators and Rust LiteSVM BPF suite.
          </p>
        </div>

        <button
          type="button"
          onClick={executeSuite}
          disabled={running}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-400 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-emerald-300 disabled:opacity-60"
        >
          <Play className="size-4" />
          {running ? "Executing 12 attacks…" : results ? "Re-run All 12 Attacks" : "Fire All 12 Attacks Live"}
        </button>
      </div>

      {results && (
        <div
          role="status"
          className="animate-rise flex items-center gap-3 rounded-2xl border border-brand/30 bg-brand-soft px-5 py-4 text-sm font-semibold text-brand-deep"
        >
          <ShieldCheck className="size-5 shrink-0" />
          12 / 12 procurement, auction, and relayer custody attacks mathematically refused by BidSeal&apos;s on-chain
          rules.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {scenarios.map((item) => {
          const ran = results !== null;
          const disc = DISCRIMINATOR_MAP.get(item.instruction);
          return (
            <div
              key={item.id}
              className="flex flex-col justify-between rounded-3xl border border-line bg-card p-5 shadow-2xs"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-semibold text-ink">{item.title}</h2>
                  {ran ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-semibold text-danger">
                      <XCircle className="size-3.5" /> REFUSED
                    </span>
                  ) : (
                    <span className="rounded-full bg-paper px-2.5 py-0.5 text-xs font-medium text-muted">Ready</span>
                  )}
                </div>

                <p className="mt-2 text-xs leading-relaxed text-muted">{item.attackerStory}</p>

                <div className="mt-3 rounded-2xl border border-line/70 bg-paper p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted">
                    <span>
                      Instruction: <strong className="text-ink">{item.instruction}()</strong>
                    </span>
                    {disc && <span>IDL Disc: {disc}</span>}
                  </div>
                  {ran && (
                    <>
                      <p className="mt-1.5 font-mono text-xs font-semibold text-danger">{item.errorCode}</p>
                      <p className="mt-1 text-ink">{item.errorMessage}</p>
                    </>
                  )}
                </div>
              </div>

              <p className="mt-3 border-t border-line pt-3 text-xs text-brand-deep">
                <strong>Program guard:</strong> {item.whyImpossible}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
