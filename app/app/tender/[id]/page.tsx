"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Award,
  Ban,
  CheckCircle2,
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
} from "lucide-react";
import { GoogleLogo } from "@/components/AuthModal";
import { AwardProofCard } from "@/components/AwardProofCard";
import { PhaseCountdown } from "@/components/Countdown";
import { TenderShareBlink } from "@/components/TenderShareBlink";
import { analyzeBidIntegrity, buildOcdsAuditBundle } from "@/lib/analytics";
import { pollarConfigured } from "@/lib/config";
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
  BidSealProgramError,
  cancelTenderAction,
  claimBondAction,
  commitBidAction,
  confirmDisqualificationAction,
  confirmTechnicalScoreAction,
  deriveBondBoxPda,
  finalizeTenderAction,
  forfeitOrSlashAction,
  getTenderPhase,
  jumpToPhase,
  proposeDisqualificationAction,
  proposeTechnicalScoreAction,
  revealBidAction,
  type BidRecord,
  type TenderPhase,
} from "@/lib/engine";
import { useAuthSession } from "@/lib/session";
import { useBidSeal } from "@/lib/store-context";

const STEPS: { key: TenderPhase; title: string; sub: string }[] = [
  { key: "Commit", title: "1. Sealed Commit", sub: "Client-side SHA-256 seal" },
  { key: "TechnicalReview", title: "2. Blind Tech Review", sub: "Dual-key 0–100 QCBS lock" },
  { key: "Reveal", title: "3. Public Reveal", sub: "Verify 150-byte preimage" },
  { key: "Finalized", title: "4. Finalized & Audited", sub: "Award, bonds & OCDS export" },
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

export default function TenderRoomPage() {
  const params = useParams<{ id: string }>();
  const { store, activeActor, updateStore } = useBidSeal();
  const { auth, pollar, openLoginModal, selectJudgePersona, claimTestUsdc } = useAuthSession();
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
  const [submittingPollar, setSubmittingPollar] = useState(false);

  // Blind Envelope-1 Scoring & Disqualification state
  const [scoreInputs, setScoreInputs] = useState<Record<string, string>>({});
  const [scoreNote, setScoreNote] = useState(
    "Independent technical rubric evaluation (architecture, SLA, compliance).",
  );
  const [dqReason, setDqReason] = useState(
    "Missing mandatory ISO-27001 certification and verified deployment references.",
  );

  // Reveal override (lets judges intentionally tamper price by $1 to test CommitmentMismatch!)
  const [revealAmountOverride, setRevealAmountOverride] = useState<Record<string, string>>({});

  // Feedback banner
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; title: string; detail: string } | null>(null);

  if (!tender) {
    return (
      <div className="rounded-3xl border border-line bg-card p-8 text-center">
        <p className="text-lg font-semibold">Tender not found</p>
        <Link href="/" className="mt-4 inline-block text-sm font-semibold text-brand hover:underline">
          ← Back to all tenders
        </Link>
      </div>
    );
  }

  const phase = getTenderPhase(tender, store.nowSec);
  const stepIdx = phaseIndex(phase);
  const isIssuer = activeActor.pubkey === tender.issuer;
  const isAuditor = activeActor.pubkey === tender.auditor;
  const isGooglePollar = auth?.method === "pollar";
  const integrity = analyzeBidIntegrity(tender);
  const personalBondBox = deriveBondBoxPda(tender.address, activeActor.pubkey);
  const needsBondFunds = tender.bondAmount > 0 && activeActor.usdcBalance < tender.bondAmount;

  function runAction(successTitle: string, successDetail: string, fn: () => void) {
    try {
      fn();
      setNotice({ tone: "ok", title: successTitle, detail: successDetail });
    } catch (err) {
      if (err instanceof BidSealProgramError) {
        setNotice({
          tone: "err",
          title: `REJECTED ON-CHAIN · Error ${err.code} (${err.nameCode})`,
          detail: err.message,
        });
      } else {
        setNotice({ tone: "err", title: "Action failed", detail: String(err) });
      }
    }
  }

  const parsedBidAmount =
    /^\d+$/.test(bidAmount.trim()) && Number(bidAmount) > 0 ? BigInt(bidAmount.trim()) : null;
  const liveProposalHash =
    proposalFileHash?.hashHex ?? (proposalSummary.trim() ? sha256Hex(proposalSummary.trim()) : "");
  const liveTechnicalHash = technicalSummary.trim() ? sha256Hex(technicalSummary.trim()) : "";
  const liveCommitment =
    parsedBidAmount && liveProposalHash && saltHex.length === 64
      ? computeBidCommitmentHex({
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
    setProposalSummary(
      `Local file "${hashed.name}" (${hashed.sizeBytes.toLocaleString("en-US")} B) SHA-256 hashed in browser`,
    );
  }

  function handleExportOcds() {
    if (!tender) return;
    const bundle = buildOcdsAuditBundle(tender);
    downloadJson(`ocds-audit-tender-${tender.id}.json`, bundle);
    setNotice({
      tone: "ok",
      title: "OCDS 1.1.5 Cryptographic Audit Bundle Exported",
      detail: `Downloaded ocds-audit-tender-${tender.id}.json with SHA-256 integrity digest ${bundle.bundleSha256.slice(0, 16)}….`,
    });
  }

  async function handleCommitBid() {
    if (!tender || !parsedBidAmount || !liveCommitment) return;

    // If live Pollar SDK is configured and this is a bonded USDC tender, trigger gasless Pollar sendPayment to bond_box!
    if (pollarConfigured && isGooglePollar && pollar.isAuthenticated && tender.bondAmount > 0) {
      setSubmittingPollar(true);
      try {
        const boxRes = await fetch("/api/pollar/bond-box", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tenderAddress: tender.address, bidderAddress: activeActor.pubkey }),
        });
        const boxJson = (await boxRes.json()) as { ok?: boolean; bondBoxUsdcAta?: string; message?: string };
        if (boxJson.ok && boxJson.bondBoxUsdcAta) {
          const outcome = await pollar.sendUsdcBond(
            boxJson.bondBoxUsdcAta,
            BigInt(tender.bondAmount) * 1_000_000n,
          );
          if (outcome.status === "error") {
            setNotice({
              tone: "err",
              title: `Pollar Payment Declined (${outcome.code ?? "ERROR"})`,
              detail: outcome.message ?? "Pollar gasless USDC transfer was cancelled or declined.",
            });
            setSubmittingPollar(false);
            return;
          }
        }
      } catch (e) {
        setNotice({ tone: "err", title: "Pollar Bond Transfer Error", detail: String(e) });
        setSubmittingPollar(false);
        return;
      }
      setSubmittingPollar(false);
    }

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

    runAction(
      isGooglePollar
        ? "Gasless Google (Pollar) Bid Sealed On-Chain!"
        : "Sealed Bid Committed On-Chain (Price 100% Hidden)",
      `Only SHA-256 hash ${liveCommitment.slice(0, 16)}… was stored${isGooglePollar && tender.bondAmount > 0 ? ` and ${tender.bondAmount} ${tender.currency} swept from your personal bond_box PDA` : ""}. Secret salt saved locally.`,
      () => {
        updateStore((prev) =>
          commitBidAction(prev, {
            tenderId: tender.id,
            bidderPubkey: activeActor.pubkey,
            commitment: liveCommitment,
            technicalHash: liveTechnicalHash,
            technicalSummary: technicalSummary.trim(),
            managed: isGooglePollar,
            bondBoxSwept: true,
            receipt,
          }),
        );
        downloadJson(`bidseal-seal-tender-${tender.id}-${activeActor.id}.json`, receipt);
        setSaltHex(generateSaltHex());
        setProposalFileHash(null);
      },
    );
  }

  function handleRevealForBid(bid: BidRecord, overrideAmount?: number) {
    if (!tender) return;
    const receipt = store.localReceipts[`${tender.address}:${bid.bidder}`];
    if (!receipt) {
      setNotice({
        tone: "err",
        title: "No local seal receipt found",
        detail: "Upload this bidder's .bidseal-seal.json receipt to reveal.",
      });
      return;
    }
    const amt = overrideAmount ?? Number(receipt.amount);
    runAction(
      `Bid Unsealed & Verified (${formatMoney(amt, tender.currency)})`,
      `150-byte SHA-256 matched the original commitment for ${bid.bidderName}.`,
      () => {
        updateStore((prev) =>
          revealBidAction(prev, {
            tenderId: tender.id,
            bidderPubkey: bid.bidder,
            amount: amt,
            proposalHash: receipt.proposalHash,
            proposalSummary: receipt.proposalSummary,
            salt: receipt.salt,
          }),
        );
      },
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline">
          <ArrowLeft className="size-4" /> All Tenders
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportOcds}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink shadow-2xs hover:border-brand"
          >
            <Download className="size-3.5 text-brand" /> Export OCDS Bundle (.json)
          </button>

          {/* Local Simulator Phase Controls */}
          {tender.status === "Active" && (
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-white px-2.5 py-1 text-xs shadow-2xs">
              <Clock className="size-3.5 text-brand" />
              <span className="px-1 font-medium text-muted">Demo Phase:</span>
              {(["Commit", "TechnicalReview", "Reveal", "Finalizable"] as const).map((target) => (
                <button
                  key={target}
                  type="button"
                  onClick={() => {
                    updateStore((prev) => jumpToPhase(prev, tender.id, target));
                    setNotice({
                      tone: "ok",
                      title: `Phase switched to ${target}`,
                      detail: "On Solana devnet/mainnet, phases advance automatically via Clock::get().unix_timestamp.",
                    });
                  }}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                    phase === target ? "bg-ink text-white" : "text-muted hover:bg-paper hover:text-ink"
                  }`}
                >
                  {target === "TechnicalReview" ? "Blind Review" : target === "Finalizable" ? "End Reveal" : target}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {notice && (
        <div
          role={notice.tone === "err" ? "alert" : "status"}
          className={`animate-rise flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm ${
            notice.tone === "ok"
              ? "border-brand/30 bg-brand-soft text-brand-deep"
              : "border-danger/30 bg-danger-soft text-danger"
          }`}
        >
          {notice.tone === "ok" ? (
            <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          )}
          <div>
            <p className="font-semibold">{notice.title}</p>
            <p className="mt-0.5 text-xs opacity-90">{notice.detail}</p>
          </div>
        </div>
      )}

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
                  <Award className="size-3.5" /> Blind Tech Floor ≥ {tender.minTechnicalScore}/100
                </span>
              )}
              <span className="rounded-full bg-gold-soft px-2.5 py-0.5 font-semibold text-gold">
                {tender.bondAmount > 0
                  ? `Escrow Bond: ${formatMoney(tender.bondAmount, tender.currency)}`
                  : `Records-Only (${tender.currency})`}
              </span>
            </div>

            <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-4xl">{tender.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">{tender.description}</p>
            <div className="mt-3">
              <PhaseCountdown tender={tender} baseNowSec={store.nowSec} phase={phase} />
            </div>
          </div>

          <div className="flex flex-col items-end gap-2">
            {phase === "Finalizable" && (
              <button
                type="button"
                onClick={() =>
                  runAction(
                    "Tender Finalized Permissionlessly!",
                    "Winner and clearing price locked permanently on-chain.",
                    () =>
                      updateStore((prev) =>
                        finalizeTenderAction(prev, { tenderId: tender.id, callerPubkey: activeActor.pubkey }),
                      ),
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white hover:bg-brand-deep"
              >
                <Gavel className="size-4" /> Finalize Tender (Permissionless)
              </button>
            )}

            {tender.status === "Active" && (
              <button
                type="button"
                onClick={() =>
                  runAction(
                    "Tender Cancelled (Zero Bids)",
                    "Cancelled cleanly because zero sealed bids had been submitted.",
                    () =>
                      updateStore((prev) =>
                        cancelTenderAction(prev, { tenderId: tender.id, callerPubkey: activeActor.pubkey }),
                      ),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-danger/30 bg-white px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger-soft"
              >
                <Ban className="size-3.5" /> Try Cancel Tender
              </button>
            )}
          </div>
        </div>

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

        {/* Winner & Vickrey Clearing Price Banner */}
        {tender.hasWinner && tender.winningAmount !== undefined && (
          <div className="mt-6 rounded-2xl bg-slate-950 px-5 py-4 text-white">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Sparkles className="size-6 shrink-0 text-emerald-400" />
                <div>
                  <p className="text-xs uppercase tracking-wider text-emerald-400">
                    {tender.status === "Finalized" ? "Official Verified Winner" : "Current Verified Leader"}
                  </p>
                  <p className="text-lg font-semibold">
                    {tender.winnerName} ·{" "}
                    <span className="num text-amber-300">{formatMoney(tender.winningAmount, tender.currency)}</span>
                  </p>
                </div>
              </div>
              <p className="font-mono text-xs text-slate-400">
                Commit Slot #{tender.winningSlot} · {shortKey(tender.winner ?? "", 6)}
              </p>
            </div>

            {tender.mode === "VickreySecondPrice" && tender.clearingAmount !== undefined && (
              <div className="mt-3 grid gap-2 rounded-xl border border-white/10 bg-white/5 p-3 text-xs sm:grid-cols-3">
                <div>
                  <p className="text-slate-400">Winning Sealed Bid (#1)</p>
                  <p className="num text-base font-semibold">{formatMoney(tender.winningAmount, tender.currency)}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-amber-300">
                    <Scale className="size-3.5" /> Vickrey Clearing Price (Pays #2)
                  </p>
                  <p className="num text-base font-semibold text-amber-300">
                    {formatMoney(tender.clearingAmount, tender.currency)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Truthful Bidding Surplus Saved</p>
                  <p className="num text-base font-semibold text-emerald-400">
                    {formatMoney(Math.max(0, tender.winningAmount - tender.clearingAmount), tender.currency)}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Frozen Public Requirements */}
        <div className="mt-6 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div className="rounded-2xl border border-line bg-paper/70 p-4">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              <FileCheck2 className="size-4 text-brand" /> Frozen Public Specification (Immutable On-Chain)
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
              <dt className="text-muted">Issuer (Authority)</dt>
              <dd className="mt-0.5 font-semibold text-ink">{tender.issuerName}</dd>
              <dd className="font-mono text-[10px] text-muted">{shortKey(tender.issuer)}</dd>
            </div>
            <div>
              <dt className="text-muted">Independent Auditor</dt>
              <dd className="mt-0.5 font-semibold text-ink">{tender.auditorName}</dd>
              <dd className="font-mono text-[10px] text-muted">{shortKey(tender.auditor)}</dd>
            </div>
            <div>
              <dt className="text-muted">Allowed Range</dt>
              <dd className="num mt-0.5 font-semibold text-ink">
                {tender.minAmount > 0 ? formatMoney(tender.minAmount, tender.currency) : "No floor"} –{" "}
                {tender.maxAmount > 0 ? formatMoney(tender.maxAmount, tender.currency) : "No ceiling"}
              </dd>
            </div>
            <div>
              <dt className="text-muted">PDA Bond Vault</dt>
              <dd className="num mt-0.5 font-semibold text-ink">
                {tender.bondAmount > 0 ? formatMoney(tender.vaultBalance, tender.currency) : "Records-Only ($0)"}
              </dd>
            </div>
            <div className="col-span-2 border-t border-line pt-2">
              <dt className="text-muted">Tender PDA Address</dt>
              <dd className="break-all font-mono text-[11px] text-ink">{tender.address}</dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Shareable Award Proof Card when Finalized */}
      {tender.status === "Finalized" && tender.hasWinner && <AwardProofCard tender={tender} />}

      {/* PHASE 1: Commit Composer (with Pollar Google Sign-In + Faucet Guard) */}
      {phase === "Commit" && (
        <section className="rounded-3xl border border-brand/35 bg-card p-6 shadow-xs">
          {!auth ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-ink">Sign in to Submit a Sealed Bid</h2>
                <p className="mt-1 text-xs text-muted">
                  Continue with Google (via Pollar) for a seedless, gasless Solana bidding account — or connect Phantom.
                </p>
              </div>
              <button
                type="button"
                onClick={openLoginModal}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <span className="grid size-5 place-items-center rounded bg-white">
                  <GoogleLogo className="size-3.5" />
                </span>
                Sign in with Google
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
                      <Lock className="size-5 text-brand" /> Submit a Sealed Bid
                    </h2>
                    <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-deep">
                      Bidding as {activeActor.name}
                    </span>
                    {isGooglePollar && (
                      <span className="rounded-full border border-line bg-paper px-2.5 py-0.5 text-[11px] font-medium text-ink">
                        Pollar Gasless · 0 SOL Needed
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    Your price is SHA-256 sealed in your browser before touching Solana. Neither officers nor Pollar can
                    see your bid amount.
                  </p>
                </div>

                {(isIssuer || isAuditor) && (
                  <button
                    type="button"
                    onClick={() => selectJudgePersona("vendor_c")}
                    className="rounded-xl bg-gold-soft px-3 py-1.5 text-xs font-semibold text-gold hover:bg-amber-200"
                  >
                    Switch to Vendor Persona (or test InsiderCannotBid)
                  </button>
                )}
              </div>

              {/* Astra UX Rule #2: Offer Free Test USDC BEFORE user hits insufficient balance! */}
              {needsBondFunds && !isIssuer && !isAuditor && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/30 bg-brand-soft/60 px-4 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-brand-deep">
                      Step 1: Fund your account for the {formatMoney(tender.bondAmount, tender.currency)} refundable bid
                      bond
                    </p>
                    <p className="text-slate-700">
                      Current balance: {activeActor.usdcBalance} {tender.currency}. Claim free devnet test tokens first.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => claimTestUsdc(1_500)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 font-semibold text-white hover:bg-brand-deep"
                  >
                    <Coins className="size-3.5" /> Get 1,500 Free Test USDC
                  </button>
                </div>
              )}

              <div className="mt-4 grid gap-4 md:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-muted">
                    Secret Bid Price ({tender.currency})
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={bidAmount}
                    onChange={(e) => setBidAmount(e.target.value)}
                    className="num mt-1 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base font-semibold outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted">
                    Envelope 1: Public Technical Dossier
                  </label>
                  <input
                    value={technicalSummary}
                    onChange={(e) => setTechnicalSummary(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-xs outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-muted">Envelope 2: Proposal Spec (Sealed)</label>
                    <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-brand hover:underline">
                      <Upload className="size-3" /> Hash File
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

              {/* Progressive Disclosure for Raw Cryptographic Preimage & Pollar Deposit Box */}
              <details className="mt-4 rounded-2xl border border-line bg-paper/70 text-xs">
                <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 font-medium text-ink [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="size-3.5 text-brand" /> Inspect Live 150-Byte SHA-256 Seal
                    {isGooglePollar && tender.bondAmount > 0 ? " & Personal Pollar Deposit Box PDA" : ""}
                  </span>
                  <span className="font-mono text-[11px] text-muted">
                    {liveCommitment ? `${liveCommitment.slice(0, 14)}…` : "—"} ▾
                  </span>
                </summary>
                <div className="grid gap-3 border-t border-line p-4 md:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-semibold text-muted">256-Bit Secret Salt (Stays in Browser Vault)</p>
                    <code className="mt-1 block break-all font-mono text-[11px] text-ink">{saltHex}</code>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-muted">On-Chain Commitment (BIDSEAL_BID_V1)</p>
                    <code className="mt-1 block break-all font-mono text-[11px] text-brand-deep">
                      {liveCommitment ?? "Enter positive integer amount"}
                    </code>
                  </div>
                  {isGooglePollar && tender.bondAmount > 0 && (
                    <div className="md:col-span-2 border-t border-line pt-2">
                      <p className="text-[11px] font-semibold text-muted">
                        Personal Trustless Pollar Deposit Box PDA (<code>[&quot;bond_box&quot;, tender, bidder]</code>)
                      </p>
                      <code className="mt-0.5 block break-all font-mono text-[11px] text-ink">{personalBondBox}</code>
                    </div>
                  )}
                </div>
              </details>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted">
                  {tender.bondAmount > 0
                    ? `${formatMoney(tender.bondAmount, tender.currency)} refundable bond (balance: ${formatMoney(activeActor.usdcBalance, tender.currency)}). Honest revealers reclaim 100%.`
                    : "Records-Only mode: zero token custody required."}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCommitBid()}
                  disabled={!liveCommitment || submittingPollar}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Lock className="size-4 text-emerald-400" />
                  {submittingPollar
                    ? "Sending Gasless Pollar Bond…"
                    : isGooglePollar
                      ? "Seal & Submit via Google (0 Gas)"
                      : "Commit Sealed Bid & Save Receipt"}
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {/* PHASE 2 GUIDE: Blind Envelope-1 Scoring & Disqualification */}
      {phase === "TechnicalReview" && (
        <section className="rounded-3xl border border-amber-300 bg-gold-soft/75 p-5 text-xs text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="max-w-3xl">
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                <EyeOff className="size-4" /> Envelope 1: Blind Technical Evaluation Window (All Prices 100% Sealed)
              </p>
              <p className="mt-1 leading-relaxed">
                The <strong>Issuer</strong> proposes blind 0–100 technical scores or disqualifications, and the{" "}
                <strong>Independent Auditor</strong> co-signs the exact score &amp; rubric hash{" "}
                <em>before Reveal opens</em>. Once Reveal opens, all scores freeze permanently on-chain.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => selectJudgePersona("issuer")}
                className="rounded-xl bg-white px-3 py-1.5 font-semibold text-ink shadow-2xs hover:bg-paper"
              >
                Act as Issuer
              </button>
              <button
                type="button"
                onClick={() => selectJudgePersona("auditor")}
                className="rounded-xl bg-ink px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
              >
                Act as Auditor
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
              <span className="shrink-0 font-semibold">Disqualify reason:</span>
              <input
                value={dqReason}
                onChange={(e) => setDqReason(e.target.value)}
                className="w-full rounded-xl border border-amber-400/50 bg-white px-3 py-1.5 text-xs text-ink outline-none"
              />
            </label>
          </div>
        </section>
      )}

      {/* Bids Table */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">Sealed Bids &amp; Verification Board ({tender.bids.length})</h2>
          {phase === "Reveal" && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand">
              <FastForward className="size-3.5 text-brand" /> Reveal from .bidseal-seal.json
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void file.text().then((raw) => {
                    runAction("Receipt Verified & Bid Revealed!", "Uploaded seal matched on-chain commitment.", () => {
                      const r = parseSealReceipt(raw);
                      updateStore((prev) =>
                        revealBidAction(prev, {
                          tenderId: tender.id,
                          bidderPubkey: r.bidder,
                          amount: Number(r.amount),
                          proposalHash: r.proposalHash,
                          proposalSummary: r.proposalSummary,
                          salt: r.salt,
                        }),
                      );
                    });
                  });
                }}
              />
            </label>
          )}
        </div>

        {tender.bids.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-line bg-card p-8 text-center text-sm text-muted">
            No sealed bids submitted yet. Sign in above to submit the first blinded SHA-256 commitment.
          </div>
        ) : (
          <div className="grid gap-3.5">
            {tender.bids.map((bid) => {
              const receipt = store.localReceipts[`${tender.address}:${bid.bidder}`];
              const isWinner = tender.hasWinner && tender.winner === bid.bidder;
              const overrideVal = revealAmountOverride[bid.bidder] ?? (receipt ? receipt.amount : "");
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
                            Google · Pollar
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
                          {bid.status === "Committed" ? "🔒 SEALED" : bid.status.toUpperCase()}
                        </span>

                        {bid.techScored && bid.techScore !== undefined && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              tender.minTechnicalScore === 0 || bid.techScore >= tender.minTechnicalScore
                                ? "bg-blue-50 text-blue-900"
                                : "bg-danger-soft text-danger"
                            }`}
                          >
                            <Award className="size-3" /> Blind Tech: {bid.techScore}/100
                            {tender.minTechnicalScore > 0 &&
                              (bid.techScore >= tender.minTechnicalScore ? " PASS" : ` < ${tender.minTechnicalScore}`)}
                          </span>
                        )}

                        {!bid.techScored && bid.techScoreProposed && bid.proposedTechScore !== undefined && (
                          <span className="rounded-full bg-gold-soft px-2.5 py-0.5 text-xs font-semibold text-gold">
                            Tech {bid.proposedTechScore}/100 (Awaiting Auditor)
                          </span>
                        )}

                        {isWinner && (
                          <span className="rounded-full bg-brand px-2.5 py-0.5 text-xs font-semibold text-white">
                            ★ {tender.status === "Finalized" ? "WINNER" : "CURRENT LEADER"}
                          </span>
                        )}
                        {bid.status === "Revealed" && bid.meetsBounds === false && (
                          <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-semibold text-danger">
                            Outside Budget / Reserve
                          </span>
                        )}
                        {bid.status === "Revealed" && bid.meetsTechScore === false && (
                          <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-semibold text-danger">
                            Below Blind Tech Floor ({tender.minTechnicalScore}/100)
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 text-xs text-muted">
                        <strong>Technical Dossier:</strong> {bid.technicalSummary}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-muted">
                        Seal: <span className="text-ink">{shortKey(bid.commitment, 14)}</span> · Slot #{bid.committedSlot}
                      </p>
                      {bid.disqualificationProposed && (
                        <p className="mt-1.5 rounded-xl bg-gold-soft px-3 py-1.5 text-xs text-amber-950">
                          <strong>
                            {bid.status === "Disqualified"
                              ? "Disqualified (Issuer + Auditor Co-Signed):"
                              : "Disqualification Proposed (Awaiting Auditor):"}
                          </strong>{" "}
                          {bid.disqualificationReason}
                        </p>
                      )}
                    </div>

                    <div className="text-right">
                      {bid.status === "Revealed" && bid.revealedAmount !== undefined ? (
                        <div>
                          <p className="text-[11px] uppercase tracking-wider text-muted">Verified Price</p>
                          <p className="num text-2xl font-bold text-ink">
                            {formatMoney(bid.revealedAmount, tender.currency)}
                          </p>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-paper px-3 py-2 text-xs font-medium text-muted">
                          <EyeOff className="size-3.5" />
                          Price Blind
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Interactive Per-Bid Controls */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {bid.status === "Committed" &&
                        (phase === "Commit" || phase === "TechnicalReview" || phase === "Reveal") && (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-paper px-2.5 py-1">
                              <span className="font-semibold text-ink">Tech Score:</span>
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
                                  runAction(
                                    `Blind Tech Score Proposed (${scoreDraft}/100)`,
                                    `Issuer proposed ${scoreDraft}/100 for ${bid.bidderName}. Switch to Auditor to co-sign before Reveal.`,
                                    () =>
                                      updateStore((prev) =>
                                        proposeTechnicalScoreAction(prev, {
                                          tenderId: tender.id,
                                          callerPubkey: activeActor.pubkey,
                                          bidderPubkey: bid.bidder,
                                          score: Number(scoreDraft),
                                          evidenceText: scoreNote,
                                        }),
                                      ),
                                  )
                                }
                                className="rounded-lg bg-ink px-2.5 py-1 font-semibold text-white hover:bg-slate-800"
                              >
                                {phase === "Reveal" ? "Try Post-Reveal Score Rig" : "Issuer: Propose"}
                              </button>

                              {bid.techScoreProposed && !bid.techScored && bid.proposedTechScore !== undefined && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    runAction(
                                      `Blind Tech Score Co-Signed (${bid.proposedTechScore}/100)`,
                                      `Independent Auditor confirmed ${bid.proposedTechScore}/100 while prices remain sealed.`,
                                      () =>
                                        updateStore((prev) =>
                                          confirmTechnicalScoreAction(prev, {
                                            tenderId: tender.id,
                                            callerPubkey: activeActor.pubkey,
                                            bidderPubkey: bid.bidder,
                                            score: bid.proposedTechScore!,
                                            evidenceHash: bid.techScoreEvidenceHash ?? "",
                                          }),
                                        ),
                                    )
                                  }
                                  className="rounded-lg bg-brand px-2.5 py-1 font-semibold text-white hover:bg-brand-deep"
                                >
                                  Auditor: Co-Sign {bid.proposedTechScore}/100
                                </button>
                              )}
                            </div>

                            {!bid.disqualificationProposed ? (
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(
                                    "Disqualification Proposed (Awaiting Auditor)",
                                    `Issuer proposed blind disqualification for ${bid.bidderName}. Switch to Auditor to co-sign.`,
                                    () =>
                                      updateStore((prev) =>
                                        proposeDisqualificationAction(prev, {
                                          tenderId: tender.id,
                                          callerPubkey: activeActor.pubkey,
                                          bidderPubkey: bid.bidder,
                                          reasonText: dqReason,
                                        }),
                                      ),
                                  )
                                }
                                className="rounded-xl border border-line bg-white px-3 py-1.5 font-semibold text-ink hover:border-amber-400"
                              >
                                {phase === "Reveal" ? "Try Late Disqualify" : "Propose Disqualify"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(
                                    "Blind Disqualification Confirmed by Auditor",
                                    `${bid.bidderName} barred from Reveal before any financial prices opened.`,
                                    () =>
                                      updateStore((prev) =>
                                        confirmDisqualificationAction(prev, {
                                          tenderId: tender.id,
                                          callerPubkey: activeActor.pubkey,
                                          bidderPubkey: bid.bidder,
                                          reasonHash: bid.disqualificationReasonHash ?? "",
                                        }),
                                      ),
                                  )
                                }
                                className="rounded-xl bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
                              >
                                Auditor: Confirm Disqualify
                              </button>
                            )}
                          </>
                        )}

                      {phase === "Reveal" && bid.status === "Committed" && receipt && (
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="flex items-center gap-1.5 rounded-xl border border-line bg-paper px-2.5 py-1">
                            <span className="text-muted">Reveal amount:</span>
                            <input
                              type="number"
                              value={overrideVal}
                              onChange={(e) =>
                                setRevealAmountOverride((prev) => ({ ...prev, [bid.bidder]: e.target.value }))
                              }
                              className="num w-28 bg-transparent font-mono font-semibold text-ink outline-none"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => handleRevealForBid(bid, Number(overrideVal))}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3.5 py-1.5 font-semibold text-white hover:bg-brand-deep"
                          >
                            <Unlock className="size-3.5" /> Unseal &amp; Verify
                          </button>
                        </div>
                      )}

                      {tender.bondAmount > 0 &&
                        !bid.bondSettled &&
                        (bid.status === "Disqualified" || phase === "Finalized") && (
                          <>
                            {(bid.status === "Revealed" || bid.status === "Disqualified") && (
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(
                                    "Bond Refunded Strictly to Bidder's Wallet",
                                    `${formatMoney(bid.bondLocked, tender.currency)} returned to ${bid.bidderName}.`,
                                    () =>
                                      updateStore((prev) =>
                                        claimBondAction(prev, { tenderId: tender.id, bidderPubkey: bid.bidder }),
                                      ),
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
                                  runAction(
                                    "Ghost Bidder Slashed!",
                                    `${bid.bidderName} refused to reveal; ${formatMoney(bid.bondLocked, tender.currency)} bond forfeited.`,
                                    () =>
                                      updateStore((prev) =>
                                        forfeitOrSlashAction(prev, {
                                          tenderId: tender.id,
                                          callerPubkey: activeActor.pubkey,
                                          bidderPubkey: bid.bidder,
                                        }),
                                      ),
                                  )
                                }
                                className="rounded-xl bg-danger px-3 py-1.5 font-semibold text-white hover:bg-red-700"
                              >
                                Slash Ghost Bond ({formatMoney(bid.bondLocked, tender.currency)})
                              </button>
                            )}
                          </>
                        )}

                      {tender.bondAmount === 0 && phase === "Finalized" && bid.status === "Committed" && (
                        <button
                          type="button"
                          onClick={() =>
                            runAction(
                              "Ghost Bidder Stamped Forfeited",
                              `${bid.bidderName} permanently flagged on-chain for failing to reveal.`,
                              () =>
                                updateStore((prev) =>
                                  forfeitOrSlashAction(prev, {
                                    tenderId: tender.id,
                                    callerPubkey: activeActor.pubkey,
                                    bidderPubkey: bid.bidder,
                                  }),
                                ),
                            )
                          }
                          className="rounded-xl bg-danger px-3 py-1.5 font-semibold text-white hover:bg-red-700"
                        >
                          Mark Unrevealed Ghost Bidder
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
                        <Download className="size-3.5" /> Seal Receipt
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* OECD Collusion Diagnostics */}
      <section className="rounded-3xl border border-line bg-card p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-brand">
              <Activity className="size-3.5" /> Automated OECD Collusion &amp; Anomaly Diagnostics
            </span>
            <h2 className="mt-1 text-xl font-semibold text-ink">Procurement Integrity Report</h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-2xl border border-line bg-paper px-4 py-2 text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">OECD Integrity Score</p>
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
              onClick={handleExportOcds}
              className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-3 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="size-4" /> Export OCDS 1.1 Bundle
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-paper p-3.5 text-xs">
            <p className="text-muted">Eligible / Committed</p>
            <p className="num mt-1 text-lg font-semibold text-ink">
              {integrity.stats.eligibleRevealed} / {integrity.stats.totalCommitted}
            </p>
          </div>
          <div className="rounded-2xl bg-paper p-3.5 text-xs">
            <p className="text-muted">#1 to #2 Price Spread</p>
            <p className="num mt-1 text-lg font-semibold text-ink">
              {integrity.stats.spreadPct !== null ? `${integrity.stats.spreadPct}%` : "Sealed"}
            </p>
          </div>
          <div className="rounded-2xl bg-paper p-3.5 text-xs">
            <p className="text-muted">Median Eligible Bid</p>
            <p className="num mt-1 text-lg font-semibold text-ink">
              {integrity.stats.medianAmount !== null
                ? formatMoney(Math.round(integrity.stats.medianAmount), tender.currency)
                : "Sealed"}
            </p>
          </div>
          <div className="rounded-2xl bg-paper p-3.5 text-xs">
            <p className="text-muted">
              {tender.mode === "VickreySecondPrice" ? "Vickrey Bidder Surplus" : "Savings vs. Ceiling"}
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
                <span className="text-[11px] opacity-80">{flag.oecdReference}</span>
              </div>
              <p className="mt-1 opacity-90">{flag.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Share Tender QR & Solana Action (Blink) */}
      <TenderShareBlink tender={tender} />

      {/* Audit Trail */}
      <details className="rounded-3xl border border-line bg-card p-6 shadow-xs" open>
        <summary className="cursor-pointer list-none text-lg font-semibold text-ink [&::-webkit-details-marker]:hidden">
          On-Chain Audit Trail ({tender.auditLog.length} events)
        </summary>
        <div className="mt-3 space-y-2">
          {[...tender.auditLog].reverse().map((entry) => (
            <div
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper px-4 py-2.5 text-xs"
            >
              <div>
                <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-brand-deep border border-line">
                  {entry.instruction}
                </span>{" "}
                <span className="font-semibold text-ink">{entry.actor}</span>{" "}
                <span className="text-muted">— {entry.summary}</span>
              </div>
              <span className="font-mono text-[11px] text-muted">
                slot #{entry.slot} · tx {entry.txHash.slice(0, 10)}…
              </span>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
