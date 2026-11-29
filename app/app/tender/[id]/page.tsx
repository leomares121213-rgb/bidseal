"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  ArrowLeft,
  Award,
  Ban,
  Clock,
  Coins,
  Download,
  EyeOff,
  FastForward,
  FileCheck2,
  Gavel,
  KeyRound,
  Lock,
  Scale,
  ShieldCheck,
  Sparkles,
  Unlock,
  Upload,
  UserRound,
} from "lucide-react";
import { ActionNotice, noticeFromFailure, type Notice } from "@/components/ActionNotice";
import { AwardProofCard } from "@/components/AwardProofCard";
import { PhaseCountdown } from "@/components/Countdown";
import { SimulatorBadge, SimulatorBanner } from "@/components/SimulatorNotice";
import { TenderShareBlink } from "@/components/TenderShareBlink";
import { analyzeBidIntegrity, buildAuditBundle } from "@/lib/analytics";
import {
  bidModeLabel,
  computeBidCommitmentHex,
  formatMoney,
  generateSaltHex,
  hashFileBytes,
  parseSealReceipt,
  sha256Hex,
  shortKey,
  type SealReceipt,
} from "@/lib/crypto";
import {
  canJumpToPhase,
  cancelTenderAction,
  claimBondAction,
  commitBidAction,
  confirmDisqualificationAction,
  confirmTechnicalScoreAction,
  finalizeTenderAction,
  forfeitOrSlashAction,
  getTenderPhase,
  jumpToPhase,
  proposeDisqualificationAction,
  proposeTechnicalScoreAction,
  revealBidAction,
  type BidRecord,
  type BidSealStore,
  type EngineFailure,
  type PhaseJumpTarget,
  type TenderPhase,
} from "@/lib/engine";
import { useAuthSession } from "@/lib/session";
import { useBidSeal } from "@/lib/store-context";

const STEPS: { key: TenderPhase; title: string; sub: string }[] = [
  { key: "Commit", title: "1. Sealed bids", sub: "Price sealed with SHA-256 in the browser" },
  { key: "TechnicalReview", title: "2. Technical review", sub: "Issuer + auditor co-sign scores" },
  { key: "Reveal", title: "3. Reveal", sub: "Each bidder opens its own seal" },
  { key: "Finalized", title: "4. Finalized", sub: "Award, bonds and JSON export" },
];

const CLOCK_TARGETS: { target: PhaseJumpTarget; label: string }[] = [
  { target: "TechnicalReview", label: "Technical review" },
  { target: "Reveal", label: "Reveal" },
  { target: "Finalizable", label: "End reveal" },
];

function phaseIndex(phase: TenderPhase): number {
  if (phase === "Commit") return 0;
  if (phase === "TechnicalReview") return 1;
  if (phase === "Reveal") return 2;
  return 3;
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** The seal is computed during render, so it must never throw (e.g. an amount above u64). */
function safeCommitment(params: Parameters<typeof computeBidCommitmentHex>[0]): string | null {
  try {
    return computeBidCommitmentHex(params);
  } catch {
    return null;
  }
}

export default function TenderRoomPage() {
  const params = useParams<{ id: string }>();
  const { store, hydrated, activeActor, runAction } = useBidSeal();
  const { auth, openLoginModal, selectJudgePersona, claimTestUsdc } = useAuthSession();
  const tender = store.tenders.find((t) => t.id === params.id);

  // Commit composer state
  const [bidAmount, setBidAmount] = useState("132000");
  const [proposalSummary, setProposalSummary] = useState(
    "Full turnkey delivery with 5-year SLA and performance guarantee.",
  );
  const [proposalFileHash, setProposalFileHash] = useState<{ name: string; hashHex: string } | null>(null);
  const [technicalSummary, setTechnicalSummary] = useState(
    "ISO-9001 & ISO-27001 certified, 5 global enterprise references.",
  );
  const [saltHex, setSaltHex] = useState(() => generateSaltHex());

  // Technical scoring & disqualification state
  const [scoreInputs, setScoreInputs] = useState<Record<string, string>>({});
  const [scoreNote, setScoreNote] = useState("Independent technical rubric evaluation (architecture, SLA, compliance).");
  const [dqReason, setDqReason] = useState(
    "Missing mandatory ISO-27001 certification and verified deployment references.",
  );

  // Reveal amount (a bidder can change it to see the seal refuse a different price)
  const [revealAmountOverride, setRevealAmountOverride] = useState<Record<string, string>>({});

  // One inline message at a time, shown next to the control that caused it
  const [notice, setNotice] = useState<Notice | null>(null);

  if (!tender) {
    return (
      <div className="rounded-3xl border border-line bg-card p-8 text-center">
        <p className="text-lg font-semibold">{hydrated ? "Tender not found" : "Loading simulator…"}</p>
        {hydrated && (
          <p className="mt-1 text-sm text-muted">
            Simulator tenders live in this browser only. A tender created in another browser is not here.
          </p>
        )}
        <Link href="/simulator" className="mt-4 inline-block text-sm font-semibold text-brand hover:underline">
          ← Back to simulator tenders
        </Link>
      </div>
    );
  }

  const phase = getTenderPhase(tender, store.nowSec);
  const stepIdx = phaseIndex(phase);
  const isIssuer = activeActor.pubkey === tender.issuer;
  const isAuditor = activeActor.pubkey === tender.auditor;
  const isGooglePreview = auth?.method === "pollar";
  const integrity = analyzeBidIntegrity(tender);
  const needsBondFunds = tender.bondAmount > 0 && activeActor.usdcBalance < tender.bondAmount;
  const dismiss = () => setNotice(null);

  /**
   * Runs one simulator action. On refusal it shows the error inline at `where` and returns false;
   * callers only perform their own side effects (downloads, resets) when it returns true.
   */
  function act(
    where: string,
    success: { title: string; detail: string },
    fn: (prev: BidSealStore) => BidSealStore,
    hintFor?: (error: EngineFailure) => string | undefined,
  ): boolean {
    const outcome = runAction(fn);
    if (!outcome.ok) {
      setNotice(noticeFromFailure(outcome.error, where, hintFor?.(outcome.error)));
      return false;
    }
    setNotice({ tone: "ok", where, ...success });
    return true;
  }

  const parsedBidAmount =
    /^\d{1,19}$/.test(bidAmount.trim()) && Number(bidAmount) > 0 ? BigInt(bidAmount.trim()) : null;
  const liveProposalHash =
    proposalFileHash?.hashHex ?? (proposalSummary.trim() ? sha256Hex(proposalSummary.trim()) : "");
  const liveTechnicalHash = technicalSummary.trim() ? sha256Hex(technicalSummary.trim()) : "";
  const liveCommitment =
    parsedBidAmount && liveProposalHash && saltHex.length === 64
      ? safeCommitment({
          tender: tender.address,
          bidder: activeActor.pubkey,
          amount: parsedBidAmount,
          proposalHashHex: liveProposalHash,
          saltHex,
        })
      : null;

  async function handleProposalFile(file: File | undefined) {
    if (!file) return;
    const hashed = await hashFileBytes(file);
    setProposalFileHash({ name: hashed.name, hashHex: hashed.hashHex });
    setProposalSummary(`Local file "${hashed.name}" (${hashed.sizeBytes.toLocaleString("en-US")} B) hashed in this browser`);
  }

  function handleExportJson(where: string) {
    if (!tender) return;
    const bundle = buildAuditBundle(tender);
    downloadJson(`bidseal-simulator-tender-${tender.id}.json`, bundle);
    setNotice({
      tone: "ok",
      where,
      title: "JSON record downloaded (OCDS-inspired)",
      detail: `bidseal-simulator-tender-${tender.id}.json · SHA-256 of its contents ${bundle.bundleSha256.slice(0, 16)}…. It is a simulator record, not a validated OCDS release.`,
    });
  }

  function handleCommitBid() {
    if (!tender || !parsedBidAmount || !liveCommitment) return;

    const receipt: SealReceipt = {
      version: "bidseal-seal-v1",
      tender: tender.address,
      tenderTitle: tender.title,
      bidder: activeActor.pubkey,
      bidderLabel: activeActor.name,
      amount: parsedBidAmount.toString(),
      currency: tender.currency,
      proposalSummary: proposalSummary.trim(),
      proposalHash: liveProposalHash,
      technicalSummary: technicalSummary.trim(),
      technicalHash: liveTechnicalHash,
      salt: saltHex,
      commitment: liveCommitment,
      sealedAtIso: new Date().toISOString(),
    };

    const ok = act(
      "commit",
      {
        title: isGooglePreview ? "Sealed bid recorded (Google preview, simulator)" : "Sealed bid recorded (simulator)",
        detail: `Only the hash ${liveCommitment.slice(0, 16)}… is public. Your receipt (amount + salt) was downloaded: keep it to reveal.${
          tender.bondAmount > 0 ? " The bond is simulated; no USDC moved." : ""
        }`,
      },
      (prev) =>
        commitBidAction(prev, {
          tenderId: tender.id,
          bidderPubkey: activeActor.pubkey,
          commitment: liveCommitment,
          technicalHash: liveTechnicalHash,
          technicalSummary: technicalSummary.trim(),
          managed: isGooglePreview,
          // Google preview: the bond box is simulated as funded; no Pollar payment is ever sent.
          bondBoxSwept: true,
          receipt,
        }),
    );
    if (!ok) return;
    downloadJson(`bidseal-seal-tender-${tender.id}-${activeActor.id}.json`, receipt);
    setSaltHex(generateSaltHex());
    setProposalFileHash(null);
  }

  function handleRevealForBid(bid: BidRecord, amountText: string) {
    if (!tender) return;
    const where = `bid:${bid.bidder}`;
    const receipt = store.localReceipts[`${tender.address}:${bid.bidder}`];
    if (!receipt) {
      setNotice({
        tone: "err",
        where,
        title: "No seal receipt in this browser",
        detail: "Upload this bidder's .json seal receipt with “Reveal from receipt file”.",
      });
      return;
    }
    const amt = Number(amountText);
    act(
      where,
      {
        title: `Seal opened: ${formatMoney(amt, tender.currency)}`,
        detail: `The 150-byte seal matched ${bid.bidderName}'s commitment.`,
      },
      (prev) =>
        revealBidAction(prev, {
          tenderId: tender.id,
          bidderPubkey: bid.bidder,
          amount: amt,
          proposalHash: receipt.proposalHash,
          proposalSummary: receipt.proposalSummary,
          salt: receipt.salt,
        }),
    );
  }

  function handleRevealFromFile(raw: string) {
    if (!tender) return;
    act(
      "reveal-upload",
      {
        title: "Receipt matched: bid revealed",
        detail:
          "The uploaded receipt reproduced the stored commitment. Like the program, anyone holding a receipt can open that bid, but only exactly as it was sealed.",
      },
      (prev) => {
        const r = parseSealReceipt(raw);
        return revealBidAction(prev, {
          tenderId: tender.id,
          bidderPubkey: r.bidder,
          amount: Number(r.amount),
          proposalHash: r.proposalHash,
          proposalSummary: r.proposalSummary,
          salt: r.salt,
        });
      },
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/simulator" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline">
          <ArrowLeft className="size-4" /> All simulator tenders
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExportJson("top")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink shadow-2xs hover:border-brand"
          >
            <Download className="size-3.5 text-brand" /> Export JSON (OCDS-inspired)
          </button>

          {/* Simulator clock: fast-forward only, like Solana's clock */}
          {tender.status === "Active" && (
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-white px-2.5 py-1 text-xs shadow-2xs">
              <Clock className="size-3.5 text-brand" />
              <span className="px-1 font-medium text-muted">Simulator clock, fast-forward to:</span>
              {CLOCK_TARGETS.map(({ target, label }) => {
                const allowed = canJumpToPhase(store, tender.id, target);
                return (
                  <button
                    key={target}
                    type="button"
                    disabled={!allowed}
                    title={allowed ? undefined : "Already in or past this phase (time only moves forward)"}
                    onClick={() =>
                      act(
                        "top",
                        {
                          title: `Clock moved forward: ${label}`,
                          detail:
                            "Simulator only, and it moves every tender's clock. On Solana, phases follow the cluster clock and cannot be skipped.",
                        },
                        (prev) => jumpToPhase(prev, tender.id, target),
                      )
                    }
                    className="rounded-lg px-2.5 py-1 font-semibold text-muted transition-colors hover:bg-paper hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <SimulatorBanner />

      <ActionNotice notice={notice} where="top" onDismiss={dismiss} />

      {/* Header Card */}
      <section className="rounded-3xl border border-line bg-card p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-brand-soft px-2.5 py-0.5 font-semibold text-brand-deep">
                Tender #{tender.tenderId}
              </span>
              <span className="rounded-full border border-line bg-paper px-2.5 py-0.5 font-semibold text-ink">
                {bidModeLabel(tender.mode)}
              </span>
              {tender.minTechnicalScore > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 font-semibold text-blue-900">
                  <Award className="size-3.5" /> Minimum technical score {tender.minTechnicalScore}/100
                </span>
              )}
              <span className="rounded-full bg-gold-soft px-2.5 py-0.5 font-semibold text-gold">
                {tender.bondAmount > 0
                  ? `Simulated bond: ${formatMoney(tender.bondAmount, tender.currency)}`
                  : `Records only (${tender.currency})`}
              </span>
            </div>

            <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-4xl">{tender.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">{tender.description}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <PhaseCountdown tender={tender} baseNowSec={store.nowSec} phase={phase} />
              <SimulatorBadge />
            </div>
          </div>

          <div className="flex flex-col items-end gap-2">
            {phase === "Finalizable" && (
              <button
                type="button"
                onClick={() =>
                  act(
                    "header",
                    {
                      title: "Tender finalized (simulator)",
                      detail:
                        "Winner and price computed by BidSeal's rules. On Solana, anyone can send finalize_tender after the reveal deadline.",
                    },
                    (prev) => finalizeTenderAction(prev, { tenderId: tender.id, callerPubkey: activeActor.pubkey }),
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white hover:bg-brand-deep"
              >
                <Gavel className="size-4" /> Finalize tender (anyone can)
              </button>
            )}

            {tender.status === "Active" && (
              <button
                type="button"
                onClick={() =>
                  act(
                    "header",
                    { title: "Tender cancelled (it had no bids)", detail: "Cancelling is only allowed before the first bid." },
                    (prev) => cancelTenderAction(prev, { tenderId: tender.id, callerPubkey: activeActor.pubkey }),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-danger/30 bg-white px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger-soft"
              >
                <Ban className="size-3.5" /> Try to cancel tender
              </button>
            )}
          </div>
        </div>

        <ActionNotice notice={notice} where="header" onDismiss={dismiss} className="mt-4" />

        {/* 4-Phase Stepper */}
        <ol className="mt-6 grid gap-3 sm:grid-cols-4">
          {STEPS.map((s, idx) => {
            const active = idx === stepIdx && phase !== "Cancelled";
            const done = idx < stepIdx || phase === "Finalized";
            return (
              <li
                key={s.key}
                className={`rounded-2xl border p-3.5 text-xs ${
                  active
                    ? "border-brand bg-brand-soft/60"
                    : done
                      ? "border-line bg-paper"
                      : "border-line/70 bg-white opacity-70"
                }`}
              >
                <p className={`font-semibold ${active ? "text-brand-deep" : "text-ink"}`}>{s.title}</p>
                <p className="mt-0.5 text-[11px] text-muted">{s.sub}</p>
              </li>
            );
          })}
        </ol>

        {/* Winner & clearing price */}
        {tender.hasWinner && tender.winningAmount !== undefined && (
          <div className="mt-6 rounded-2xl bg-slate-950 px-5 py-4 text-white">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Sparkles className="size-6 shrink-0 text-emerald-400" />
                <div>
                  <p className="text-xs uppercase tracking-wider text-emerald-400">
                    {tender.status === "Finalized" ? "Winner (BidSeal's rules, simulated)" : "Current leader (simulated)"}
                  </p>
                  <p className="text-lg font-semibold">
                    {tender.winnerName} ·{" "}
                    <span className="num text-amber-300">{formatMoney(tender.winningAmount, tender.currency)}</span>
                  </p>
                </div>
              </div>
              <p className="font-mono text-xs text-slate-400">
                Simulated commit slot #{tender.winningSlot} · {shortKey(tender.winner ?? "", 6)}
              </p>
            </div>

            {tender.mode === "VickreySecondPrice" && tender.clearingAmount !== undefined && (
              <div className="mt-3 grid gap-2 rounded-xl border border-white/10 bg-white/5 p-3 text-xs sm:grid-cols-3">
                <div>
                  <p className="text-slate-400">Winning bid</p>
                  <p className="num text-base font-semibold">{formatMoney(tender.winningAmount, tender.currency)}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-amber-300">
                    <Scale className="size-3.5" /> Price paid (second-highest valid bid)
                  </p>
                  <p className="num text-base font-semibold text-amber-300">
                    {formatMoney(tender.clearingAmount, tender.currency)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Winning bid minus price paid</p>
                  <p className="num text-base font-semibold text-emerald-400">
                    {formatMoney(Math.max(0, tender.winningAmount - tender.clearingAmount), tender.currency)}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Published requirements */}
        <div className="mt-6 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div className="rounded-2xl border border-line bg-paper/70 p-4">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              <FileCheck2 className="size-4 text-brand" /> Published specification and its SHA-256 fingerprint
            </p>
            <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-ink">
              {tender.requirementsText}
            </pre>
            <p className="mt-3 rounded-xl border border-line bg-white px-3 py-2 font-mono text-[11px] text-muted">
              SHA-256: <span className="break-all text-brand-deep">{tender.requirementsHash}</span>
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-line bg-paper/70 p-4 text-xs">
            <div>
              <dt className="text-muted">Issuer</dt>
              <dd className="mt-0.5 font-semibold text-ink">{tender.issuerName}</dd>
              <dd className="font-mono text-[10px] text-muted">{shortKey(tender.issuer)}</dd>
            </div>
            <div>
              <dt className="text-muted">Auditor (co-signs scores)</dt>
              <dd className="mt-0.5 font-semibold text-ink">{tender.auditorName}</dd>
              <dd className="font-mono text-[10px] text-muted">{shortKey(tender.auditor)}</dd>
            </div>
            <div>
              <dt className="text-muted">Allowed range</dt>
              <dd className="num mt-0.5 font-semibold text-ink">
                {tender.minAmount > 0 ? formatMoney(tender.minAmount, tender.currency) : "No floor"} –{" "}
                {tender.maxAmount > 0 ? formatMoney(tender.maxAmount, tender.currency) : "No ceiling"}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Simulated bond vault</dt>
              <dd className="num mt-0.5 font-semibold text-ink">
                {tender.bondAmount > 0 ? formatMoney(tender.vaultBalance, tender.currency) : "Records only"}
              </dd>
            </div>
            <div className="col-span-2 border-t border-line pt-2">
              <dt className="text-muted">Simulated tender address (not on Solana)</dt>
              <dd className="break-all font-mono text-[11px] text-ink">{tender.address}</dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Award card when finalized */}
      {tender.status === "Finalized" && tender.hasWinner && <AwardProofCard tender={tender} />}

      {/* PHASE 1: Commit composer */}
      {phase === "Commit" && (
        <section className="rounded-3xl border border-brand/35 bg-card p-6 shadow-xs">
          {!auth ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-ink">Sign in to submit a sealed bid</h2>
                <p className="mt-1 text-xs text-muted">
                  Pick a simulator persona, try the Google sign-in preview, or connect Phantom. Bids on this page stay in
                  your browser.
                </p>
              </div>
              <button
                type="button"
                onClick={openLoginModal}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <UserRound className="size-4" /> Sign in
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
                      <Lock className="size-5 text-brand" /> Submit a sealed bid
                    </h2>
                    <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-deep">
                      Bidding as {activeActor.name}
                    </span>
                    {isGooglePreview && (
                      <span className="rounded-full border border-line bg-paper px-2.5 py-0.5 text-[11px] font-medium text-ink">
                        Google sign-in preview
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    Your price is sealed in your browser (SHA-256 with a random 256-bit salt). In this simulator nothing
                    leaves your browser; on Solana only the 32-byte hash would be published.
                  </p>
                </div>

                {(isIssuer || isAuditor) && (
                  <button
                    type="button"
                    onClick={() => selectJudgePersona("vendor_c")}
                    className="rounded-xl bg-gold-soft px-3 py-1.5 text-xs font-semibold text-gold hover:bg-amber-200"
                  >
                    Switch to a supplier persona (or click Seal to see InsiderCannotBid)
                  </button>
                )}
              </div>

              {needsBondFunds && !isIssuer && !isAuditor && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/30 bg-brand-soft/60 px-4 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-brand-deep">
                      This tender needs a {formatMoney(tender.bondAmount, tender.currency)} bid bond (simulated)
                    </p>
                    <p className="text-slate-700">
                      Simulator balance: {activeActor.usdcBalance} {tender.currency}. Add simulated test USDC first; these
                      are not real tokens.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => claimTestUsdc(1_500)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 font-semibold text-white hover:bg-brand-deep"
                  >
                    <Coins className="size-3.5" /> Add 1,500 simulated USDC
                  </button>
                </div>
              )}

              <div className="mt-4 grid gap-4 md:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-muted">Secret bid price ({tender.currency})</label>
                  <input
                    type="number"
                    min="1"
                    value={bidAmount}
                    onChange={(e) => setBidAmount(e.target.value)}
                    className="num mt-1 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base font-semibold outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted">Technical offer summary (public)</label>
                  <input
                    value={technicalSummary}
                    onChange={(e) => setTechnicalSummary(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-xs outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-muted">Proposal (sealed with the price)</label>
                    <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-brand hover:underline">
                      <Upload className="size-3" /> Hash a file
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => void handleProposalFile(e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  <input
                    value={proposalSummary}
                    onChange={(e) => {
                      setProposalFileHash(null);
                      setProposalSummary(e.target.value);
                    }}
                    className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-xs outline-none focus:border-brand"
                  />
                </div>
              </div>

              <details className="mt-4 rounded-2xl border border-line bg-paper/70 text-xs">
                <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 font-medium text-ink [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="size-3.5 text-brand" /> Inspect the 150-byte seal
                  </span>
                  <span className="font-mono text-[11px] text-muted">
                    {liveCommitment ? `${liveCommitment.slice(0, 14)}…` : "—"} ▾
                  </span>
                </summary>
                <div className="grid gap-3 border-t border-line p-4 md:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-semibold text-muted">Secret 256-bit salt (stays in your browser)</p>
                    <code className="mt-1 block break-all font-mono text-[11px] text-ink">{saltHex}</code>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-muted">Commitment (BIDSEAL_BID_V1)</p>
                    <code className="mt-1 block break-all font-mono text-[11px] text-brand-deep">
                      {liveCommitment ?? "Enter a whole-number amount (up to 64-bit)"}
                    </code>
                  </div>
                </div>
              </details>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted">
                  {tender.bondAmount > 0
                    ? `${formatMoney(tender.bondAmount, tender.currency)} simulated bond (balance: ${formatMoney(activeActor.usdcBalance, tender.currency)}). Bidders who reveal get it back.`
                    : "Records only: no tokens are held."}
                  {isGooglePreview && tender.bondAmount > 0 ? " Google preview: no USDC payment is sent." : ""}
                </p>
                <button
                  type="button"
                  onClick={handleCommitBid}
                  disabled={!liveCommitment}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Lock className="size-4 text-emerald-400" />
                  {isGooglePreview ? "Seal bid (Google preview)" : "Seal bid & save receipt"}
                </button>
              </div>

              <ActionNotice notice={notice} where="commit" onDismiss={dismiss} className="mt-4" />
            </>
          )}
        </section>
      )}

      {/* PHASE 2 GUIDE: technical scoring & disqualification */}
      {phase === "TechnicalReview" && (
        <section className="rounded-3xl border border-amber-300 bg-gold-soft/75 p-5 text-xs text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="max-w-3xl">
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                <EyeOff className="size-4" /> Technical review: prices are still sealed
              </p>
              <p className="mt-1 leading-relaxed">
                The <strong>issuer</strong> proposes a 0–100 technical score (or a disqualification) and the{" "}
                <strong>auditor</strong> co-signs the same score and rubric hash <em>before reveal starts</em>. After that,
                scores can no longer change. A co-signed score is final, and only a score both sign <em>below</em> the
                minimum excludes a bid; an unscored bid stays eligible.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => selectJudgePersona("issuer")}
                className="rounded-xl bg-white px-3 py-1.5 font-semibold text-ink shadow-2xs hover:bg-paper"
              >
                Act as issuer
              </button>
              <button
                type="button"
                onClick={() => selectJudgePersona("auditor")}
                className="rounded-xl bg-ink px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
              >
                Act as auditor
              </button>
            </div>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="flex items-center gap-2">
              <span className="shrink-0 font-semibold">Rubric note:</span>
              <input
                value={scoreNote}
                onChange={(e) => setScoreNote(e.target.value)}
                className="w-full rounded-xl border border-amber-400/50 bg-white px-3 py-1.5 text-xs text-ink outline-none"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="shrink-0 font-semibold">Disqualification reason:</span>
              <input
                value={dqReason}
                onChange={(e) => setDqReason(e.target.value)}
                className="w-full rounded-xl border border-amber-400/50 bg-white px-3 py-1.5 text-xs text-ink outline-none"
              />
            </label>
          </div>
        </section>
      )}

      {/* Bids */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">Sealed bids ({tender.bids.length})</h2>
          {phase === "Reveal" && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand">
              <FastForward className="size-3.5 text-brand" /> Reveal from receipt file (.json)
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  void file.text().then(handleRevealFromFile);
                }}
              />
            </label>
          )}
        </div>

        <ActionNotice notice={notice} where="reveal-upload" onDismiss={dismiss} />

        {tender.bids.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-line bg-card p-8 text-center text-sm text-muted">
            No sealed bids yet. Sign in above to submit the first one.
          </div>
        ) : (
          <div className="grid gap-3.5">
            {tender.bids.map((bid) => {
              const where = `bid:${bid.bidder}`;
              const isOwnBid = bid.bidder === activeActor.pubkey;
              const receipt = isOwnBid ? store.localReceipts[`${tender.address}:${bid.bidder}`] : undefined;
              const bidderActor = store.actors.find((a) => a.pubkey === bid.bidder);
              const isWinner = tender.hasWinner && tender.winner === bid.bidder;
              const revealAmount = revealAmountOverride[bid.bidder] ?? (receipt ? receipt.amount : "");
              const scoreDraft = scoreInputs[bid.bidder] ?? String(bid.proposedTechScore ?? 85);

              return (
                <div
                  key={bid.bidder}
                  className={`rounded-3xl border p-5 shadow-2xs ${
                    isWinner ? "border-brand bg-brand-soft/30" : "border-line bg-card"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-ink">{bid.bidderName}</span>
                        <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-[11px] text-muted">
                          {shortKey(bid.bidder)}
                        </code>
                        {bid.managed && (
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand-deep">
                            Google preview
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            bid.status === "Revealed"
                              ? "bg-brand-soft text-brand-deep"
                              : bid.status === "Disqualified"
                                ? "bg-gold-soft text-gold"
                                : bid.status === "Forfeited"
                                  ? "bg-danger-soft text-danger"
                                  : "bg-slate-900 text-white"
                          }`}
                        >
                          {bid.status === "Committed" ? "SEALED" : bid.status.toUpperCase()}
                        </span>

                        {bid.techScored && bid.techScore !== undefined && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              tender.minTechnicalScore === 0 || bid.techScore >= tender.minTechnicalScore
                                ? "bg-blue-50 text-blue-900"
                                : "bg-danger-soft text-danger"
                            }`}
                          >
                            <Award className="size-3" /> Technical score {bid.techScore}/100 (co-signed)
                            {tender.minTechnicalScore > 0 &&
                              (bid.techScore >= tender.minTechnicalScore ? " PASS" : ` < ${tender.minTechnicalScore}`)}
                          </span>
                        )}

                        {!bid.techScored && bid.techScoreProposed && bid.proposedTechScore !== undefined && (
                          <span className="rounded-full bg-gold-soft px-2.5 py-0.5 text-xs font-semibold text-gold">
                            Score {bid.proposedTechScore}/100 proposed (awaiting auditor)
                          </span>
                        )}

                        {isWinner && (
                          <span className="rounded-full bg-brand px-2.5 py-0.5 text-xs font-semibold text-white">
                            ★ {tender.status === "Finalized" ? "WINNER" : "CURRENT LEADER"}
                          </span>
                        )}
                        {bid.status === "Revealed" && bid.meetsBounds === false && (
                          <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-semibold text-danger">
                            Outside budget / reserve
                          </span>
                        )}
                        {bid.status === "Revealed" && bid.meetsTechScore === false && (
                          <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-semibold text-danger">
                            Below minimum technical score ({tender.minTechnicalScore}/100)
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 text-xs text-muted">
                        <strong>Technical offer:</strong> {bid.technicalSummary}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-muted">
                        Seal: <span className="text-ink">{shortKey(bid.commitment, 14)}</span> · simulated slot #
                        {bid.committedSlot}
                      </p>
                      {bid.disqualificationProposed && (
                        <p className="mt-1.5 rounded-xl bg-gold-soft px-3 py-1.5 text-xs text-amber-950">
                          <strong>
                            {bid.status === "Disqualified"
                              ? "Disqualified (issuer + auditor co-signed):"
                              : "Disqualification proposed (awaiting auditor):"}
                          </strong>{" "}
                          {bid.disqualificationReason}
                        </p>
                      )}
                    </div>

                    <div className="text-right">
                      {bid.status === "Revealed" && bid.revealedAmount !== undefined ? (
                        <div>
                          <p className="text-[11px] uppercase tracking-wider text-muted">Revealed price</p>
                          <p className="num text-2xl font-bold text-ink">
                            {formatMoney(bid.revealedAmount, tender.currency)}
                          </p>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-paper px-3 py-2 text-xs font-medium text-muted">
                          <EyeOff className="size-3.5" />
                          Price sealed
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Per-bid controls */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {bid.status === "Committed" &&
                        (phase === "Commit" || phase === "TechnicalReview" || phase === "Reveal") && (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-paper px-2.5 py-1">
                              <span className="font-semibold text-ink">Technical score:</span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                value={scoreDraft}
                                onChange={(e) =>
                                  setScoreInputs((prev) => ({ ...prev, [bid.bidder]: e.target.value }))
                                }
                                className="num w-14 rounded-lg border border-line bg-white px-1.5 py-0.5 text-center font-mono font-semibold text-ink outline-none"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  act(
                                    where,
                                    {
                                      title: `Score proposed: ${scoreDraft}/100`,
                                      detail: `The issuer proposed ${scoreDraft}/100 for ${bid.bidderName}. Switch to the auditor to co-sign before reveal.`,
                                    },
                                    (prev) =>
                                      proposeTechnicalScoreAction(prev, {
                                        tenderId: tender.id,
                                        callerPubkey: activeActor.pubkey,
                                        bidderPubkey: bid.bidder,
                                        score: Number(scoreDraft),
                                        evidenceText: scoreNote,
                                      }),
                                  )
                                }
                                className="rounded-lg bg-ink px-2.5 py-1 font-semibold text-white hover:bg-slate-800"
                              >
                                {phase === "Reveal" ? "Try to re-score after prices open" : "Issuer: propose"}
                              </button>

                              {bid.techScoreProposed && !bid.techScored && bid.proposedTechScore !== undefined && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    act(
                                      where,
                                      {
                                        title: `Score co-signed: ${bid.proposedTechScore}/100`,
                                        detail: "The auditor confirmed the score while prices are still sealed.",
                                      },
                                      (prev) =>
                                        confirmTechnicalScoreAction(prev, {
                                          tenderId: tender.id,
                                          callerPubkey: activeActor.pubkey,
                                          bidderPubkey: bid.bidder,
                                          score: bid.proposedTechScore!,
                                          evidenceHash: bid.techScoreEvidenceHash ?? "",
                                        }),
                                    )
                                  }
                                  className="rounded-lg bg-brand px-2.5 py-1 font-semibold text-white hover:bg-brand-deep"
                                >
                                  Auditor: co-sign {bid.proposedTechScore}/100
                                </button>
                              )}
                            </div>

                            {!bid.disqualificationProposed ? (
                              <button
                                type="button"
                                onClick={() =>
                                  act(
                                    where,
                                    {
                                      title: "Disqualification proposed (awaiting auditor)",
                                      detail: `The issuer proposed disqualifying ${bid.bidderName}. Switch to the auditor to confirm.`,
                                    },
                                    (prev) =>
                                      proposeDisqualificationAction(prev, {
                                        tenderId: tender.id,
                                        callerPubkey: activeActor.pubkey,
                                        bidderPubkey: bid.bidder,
                                        reasonText: dqReason,
                                      }),
                                  )
                                }
                                className="rounded-xl border border-line bg-white px-3 py-1.5 font-semibold text-ink hover:border-amber-400"
                              >
                                {phase === "Reveal" ? "Try to disqualify after prices open" : "Propose disqualification"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  act(
                                    where,
                                    {
                                      title: "Disqualification confirmed by the auditor",
                                      detail: `${bid.bidderName} cannot reveal; prices were still sealed.`,
                                    },
                                    (prev) =>
                                      confirmDisqualificationAction(prev, {
                                        tenderId: tender.id,
                                        callerPubkey: activeActor.pubkey,
                                        bidderPubkey: bid.bidder,
                                        reasonHash: bid.disqualificationReasonHash ?? "",
                                      }),
                                  )
                                }
                                className="rounded-xl bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
                              >
                                Auditor: confirm disqualification
                              </button>
                            )}
                          </>
                        )}

                      {phase === "Reveal" && bid.status === "Committed" && isOwnBid && receipt && (
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="flex items-center gap-1.5 rounded-xl border border-line bg-paper px-2.5 py-1">
                            <span className="text-muted">Amount to reveal:</span>
                            <input
                              type="number"
                              value={revealAmount}
                              onChange={(e) =>
                                setRevealAmountOverride((prev) => ({ ...prev, [bid.bidder]: e.target.value }))
                              }
                              className="num w-28 bg-transparent font-mono font-semibold text-ink outline-none"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => handleRevealForBid(bid, revealAmount)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3.5 py-1.5 font-semibold text-white hover:bg-brand-deep"
                          >
                            <Unlock className="size-3.5" /> Open my seal
                          </button>
                          <span className="text-[11px] text-muted">Change the amount to watch the seal refuse it.</span>
                        </div>
                      )}

                      {phase === "Reveal" && bid.status === "Committed" && !isOwnBid && bidderActor && (
                        <button
                          type="button"
                          onClick={() => selectJudgePersona(bidderActor.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-brand/40 bg-white px-3 py-1.5 font-semibold text-brand-deep hover:bg-brand-soft"
                        >
                          <UserRound className="size-3.5" /> Act as {bidderActor.name} to reveal
                        </button>
                      )}

                      {tender.bondAmount > 0 &&
                        !bid.bondSettled &&
                        (bid.status === "Disqualified" || phase === "Finalized") && (
                          <>
                            {(bid.status === "Revealed" || bid.status === "Disqualified") && (
                              <button
                                type="button"
                                onClick={() =>
                                  act(
                                    where,
                                    {
                                      title: "Bond refunded (simulated)",
                                      detail: `${formatMoney(bid.bondLocked, tender.currency)} returned to ${bid.bidderName}'s simulator balance.`,
                                    },
                                    (prev) => claimBondAction(prev, { tenderId: tender.id, bidderPubkey: bid.bidder }),
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3 py-1.5 font-semibold text-white hover:bg-brand-deep"
                              >
                                <ShieldCheck className="size-3.5" /> Refund {formatMoney(bid.bondLocked, tender.currency)}
                              </button>
                            )}
                            {bid.status === "Committed" && phase === "Finalized" && (
                              <button
                                type="button"
                                onClick={() =>
                                  act(
                                    where,
                                    {
                                      title: "Unrevealed bid forfeited",
                                      detail: `${bid.bidderName} never revealed; its ${formatMoney(bid.bondLocked, tender.currency)} simulated bond is burned (nobody receives it).`,
                                    },
                                    (prev) =>
                                      forfeitOrSlashAction(prev, {
                                        tenderId: tender.id,
                                        callerPubkey: activeActor.pubkey,
                                        bidderPubkey: bid.bidder,
                                      }),
                                  )
                                }
                                className="rounded-xl bg-danger px-3 py-1.5 font-semibold text-white hover:bg-red-700"
                              >
                                Burn unrevealed bond ({formatMoney(bid.bondLocked, tender.currency)})
                              </button>
                            )}
                          </>
                        )}

                      {tender.bondAmount === 0 && phase === "Finalized" && bid.status === "Committed" && (
                        <button
                          type="button"
                          onClick={() =>
                            act(
                              where,
                              { title: "Unrevealed bid marked forfeited", detail: `${bid.bidderName} never revealed its bid.` },
                              (prev) =>
                                forfeitOrSlashAction(prev, {
                                  tenderId: tender.id,
                                  callerPubkey: activeActor.pubkey,
                                  bidderPubkey: bid.bidder,
                                }),
                            )
                          }
                          className="rounded-xl bg-danger px-3 py-1.5 font-semibold text-white hover:bg-red-700"
                        >
                          Mark unrevealed bid as forfeited
                        </button>
                      )}
                    </div>

                    {receipt && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadJson(`bidseal-seal-tender-${tender.id}-${bid.bidder.slice(0, 6)}.json`, receipt)
                        }
                        className="inline-flex items-center gap-1 text-muted hover:text-ink"
                      >
                        <Download className="size-3.5" /> My seal receipt
                      </button>
                    )}
                  </div>

                  <ActionNotice notice={notice} where={where} onDismiss={dismiss} className="mt-3" />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Red-flag heuristics */}
      <section className="rounded-3xl border border-line bg-card p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-brand">
              <Activity className="size-3.5" /> Red-flag heuristics (inspired by the OECD bid-rigging checklist)
            </span>
            <h2 className="mt-1 text-xl font-semibold text-ink">Price-pattern checks</h2>
            <p className="mt-1 max-w-2xl text-xs text-muted">
              Five simple BidSeal checks with our own thresholds. They can hint at collusion but cannot prove or prevent it.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-2xl border border-line bg-paper px-4 py-2 text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Heuristic score</p>
              <p className="num text-xl font-semibold text-ink">
                {integrity.integrityScore} / 100{" "}
                <span
                  className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    integrity.riskLevel === "LOW"
                      ? "bg-brand-soft text-brand-deep"
                      : integrity.riskLevel === "MODERATE"
                        ? "bg-gold-soft text-gold"
                        : "bg-danger-soft text-danger"
                  }`}
                >
                  {integrity.riskLevel} RISK
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleExportJson("integrity")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-3 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="size-4" /> Export JSON
            </button>
          </div>
        </div>

        <ActionNotice notice={notice} where="integrity" onDismiss={dismiss} className="mt-4" />

        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-paper p-3.5 text-xs">
            <p className="text-muted">Eligible / sealed</p>
            <p className="num mt-1 text-lg font-semibold text-ink">
              {integrity.stats.eligibleRevealed} / {integrity.stats.totalCommitted}
            </p>
          </div>
          <div className="rounded-2xl bg-paper p-3.5 text-xs">
            <p className="text-muted">Gap between #1 and #2</p>
            <p className="num mt-1 text-lg font-semibold text-ink">
              {integrity.stats.spreadPct !== null ? `${integrity.stats.spreadPct}%` : "Sealed"}
            </p>
          </div>
          <div className="rounded-2xl bg-paper p-3.5 text-xs">
            <p className="text-muted">Median eligible bid</p>
            <p className="num mt-1 text-lg font-semibold text-ink">
              {integrity.stats.medianAmount !== null
                ? formatMoney(Math.round(integrity.stats.medianAmount), tender.currency)
                : "Sealed"}
            </p>
          </div>
          <div className="rounded-2xl bg-paper p-3.5 text-xs">
            <p className="text-muted">
              {tender.mode === "VickreySecondPrice" ? "Winning bid minus price paid" : "Below the ceiling by"}
            </p>
            <p className="num mt-1 text-lg font-semibold text-brand-deep">
              {tender.mode === "VickreySecondPrice"
                ? integrity.stats.vickreyBidderSavings !== null
                  ? formatMoney(integrity.stats.vickreyBidderSavings, tender.currency)
                  : "Pending"
                : integrity.stats.savingsVsCeiling !== null
                  ? formatMoney(integrity.stats.savingsVsCeiling, tender.currency)
                  : "N/A"}
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          {integrity.flags.map((flag) => (
            <div
              key={flag.id}
              className={`rounded-2xl border px-4 py-3 text-xs ${
                flag.severity === "alert"
                  ? "border-danger/30 bg-danger-soft text-danger"
                  : flag.severity === "warn"
                    ? "border-amber-300 bg-gold-soft/75 text-amber-950"
                    : "border-brand/25 bg-brand-soft/60 text-brand-deep"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  <code className="mr-2 rounded bg-white/70 px-1.5 py-0.5 font-mono text-[10px]">{flag.code}</code>
                  {flag.title}
                </p>
                <span className="text-[11px] opacity-80">{flag.inspiredBy}</span>
              </div>
              <p className="mt-1 opacity-90">{flag.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Share link & Solana Action (memo only) */}
      <TenderShareBlink tender={tender} />

      {/* Simulator event log */}
      <details className="rounded-3xl border border-line bg-card p-6 shadow-xs" open>
        <summary className="cursor-pointer list-none text-lg font-semibold text-ink [&::-webkit-details-marker]:hidden">
          Simulator event log ({tender.auditLog.length} events, none of them on Solana)
        </summary>
        <div className="mt-3 space-y-2">
          {[...tender.auditLog].reverse().map((entry) => (
            <div
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper px-4 py-2.5 text-xs"
            >
              <div>
                <span className="rounded border border-line bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-brand-deep">
                  {entry.instruction}
                </span>{" "}
                <span className="font-semibold text-ink">{entry.actor}</span>{" "}
                <span className="text-muted">— {entry.summary}</span>
              </div>
              <span className="font-mono text-[11px] text-muted">simulated slot #{entry.slot}</span>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
