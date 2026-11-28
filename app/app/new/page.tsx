"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Award, FileText, ShieldCheck, Upload } from "lucide-react";
import { SimulatorBadge } from "@/components/SimulatorNotice";
import { hashFileBytes, sha256Hex, type BidMode } from "@/lib/crypto";
import { createTenderAction, type EngineFailure } from "@/lib/engine";
import { useBidSeal } from "@/lib/store-context";

export default function NewTenderPage() {
  const router = useRouter();
  const { store, runAction } = useBidSeal();
  const issuerActors = store.actors.filter((a) => a.role === "issuer" || a.role === "vendor");
  const auditorActors = store.actors.filter((a) => a.role === "auditor" || a.role === "observer" || a.role === "issuer");

  const defaultIssuer = store.actors.find((a) => a.id === "issuer")?.pubkey ?? issuerActors[0]?.pubkey ?? "";
  const defaultAuditor = store.actors.find((a) => a.id === "auditor")?.pubkey ?? auditorActors[0]?.pubkey ?? "";

  const [issuerPubkey, setIssuerPubkey] = useState(defaultIssuer);
  const [auditorPubkey, setAuditorPubkey] = useState(defaultAuditor);
  const [title, setTitle] = useState("Offshore Wind Substation — Phase II EPC");
  const [description, setDescription] = useState(
    "Sealed-bid tender with a minimum technical score, then lowest price.",
  );
  const [requirementsText, setRequirementsText] = useState(
    "SCOPE: Design, fabricate, and commission a 400 MW HVDC offshore substation.\nMANDATORY ENVELOPE 1: ISO-9001 & IEC-61850 certification, 3+ offshore HVDC references, minimum blind quality score 75/100.\nEVALUATION: Lowest compliant bid wins.",
  );
  const [uploadedFileMeta, setUploadedFileMeta] = useState<{ name: string; sizeBytes: number; hashHex: string } | null>(
    null,
  );
  const [mode, setMode] = useState<BidMode>("LowestBidWins");
  const [currency, setCurrency] = useState("USD");
  const [minAmount, setMinAmount] = useState("15000000");
  const [maxAmount, setMaxAmount] = useState("45000000");
  const [minTechnicalScore, setMinTechnicalScore] = useState("75");
  const [bondAmount, setBondAmount] = useState("0");
  const [error, setError] = useState<EngineFailure | null>(null);

  const liveRequirementsHash =
    uploadedFileMeta?.hashHex ?? (requirementsText.trim() ? sha256Hex(requirementsText.trim()) : "");

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    const hashed = await hashFileBytes(file);
    setUploadedFileMeta(hashed);
    setRequirementsText(
      `[ATTACHED SPECIFICATION FILE: ${hashed.name} (${hashed.sizeBytes.toLocaleString("en-US")} bytes)]\nRaw binary SHA-256 computed locally in browser: ${hashed.hashHex}\n\n${requirementsText}`,
    );
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    // Run the engine OUTSIDE any React state updater; navigate only after a successful create.
    const outcome = runAction<string>((prev) => {
      const res = createTenderAction(prev, {
        issuerPubkey,
        auditorPubkey,
        title,
        description,
        requirementsText,
        requirementsHashOverride: uploadedFileMeta?.hashHex,
        currency,
        mode,
        minAmount: Number(minAmount || 0),
        maxAmount: Number(maxAmount || 0),
        minTechnicalScore: Number(minTechnicalScore || 0),
        bondAmount: Number(bondAmount || 0),
        commitDurationSec: 3600,
        techReviewDurationSec: 1800,
        revealDurationSec: 3600,
      });
      return { store: res.store, value: res.tender.id };
    });
    if (!outcome.ok) {
      setError(outcome.error);
      return;
    }
    router.push(`/tender/${outcome.value}`);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <SimulatorBadge />
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Create a sealed tender or Vickrey auction</h1>
        <p className="mt-1.5 text-sm text-muted">
          This form creates a tender in your browser&apos;s simulator. The rules match the BidSeal program: once a
          tender exists, its specification fingerprint, bidding mode, minimum technical score and deadlines cannot
          change. To create a real tender on Solana devnet with Phantom, use the{" "}
          <Link href="/devnet" className="font-semibold text-brand hover:underline">
            live devnet flow
          </Link>
          .
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 rounded-3xl border border-line bg-card p-6 sm:p-8">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted">Tender / Auction Title</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={64}
              required
              className="mt-1.5 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm outline-none focus:border-brand"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted">Bidding Mechanism</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as BidMode)}
              className="mt-1.5 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm outline-none focus:border-brand"
            >
              <option value="LowestBidWins">Reverse Procurement — Lowest Bid Wins</option>
              <option value="VickreySecondPrice">Vickrey Second-Price Auction — Highest Wins, Pays #2 Bid</option>
              <option value="HighestBidWins">First-Price Sealed Auction — Highest Bid Wins &amp; Pays Own</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-muted">Executive Summary</label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm outline-none focus:border-brand"
          />
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              <FileText className="size-3.5" /> Public requirements &amp; technical criteria (fingerprinted with SHA-256)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-brand/30 bg-brand-soft px-2.5 py-1 text-[11px] font-semibold text-brand-deep hover:bg-emerald-100">
              <Upload className="size-3" /> Hash a local file
              <input
                type="file"
                className="hidden"
                onChange={(e) => void handleFileUpload(e.target.files?.[0])}
              />
            </label>
          </div>
          <textarea
            value={requirementsText}
            onChange={(e) => {
              setUploadedFileMeta(null);
              setRequirementsText(e.target.value);
            }}
            rows={4}
            required
            className="mt-1.5 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 font-mono text-xs outline-none focus:border-brand"
          />
          {liveRequirementsHash && (
            <div className="mt-2 rounded-xl bg-paper px-3 py-2 font-mono text-[11px] text-muted">
              <span className="font-sans font-semibold text-ink">
                {uploadedFileMeta
                  ? `Local file "${uploadedFileMeta.name}" (${uploadedFileMeta.sizeBytes.toLocaleString("en-US")} B) raw SHA-256:`
                  : "SHA-256 fingerprint:"}
              </span>{" "}
              <span className="break-all text-brand-deep">{liveRequirementsHash}</span>
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted">Tender Issuer</label>
            <select
              value={issuerPubkey}
              onChange={(e) => setIssuerPubkey(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm outline-none focus:border-brand"
            >
              {issuerActors.map((a) => (
                <option key={a.id} value={a.pubkey}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted">
              Auditor (co-signs technical scores &amp; disqualifications)
            </label>
            <select
              value={auditorPubkey}
              onChange={(e) => setAuditorPubkey(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm outline-none focus:border-brand"
            >
              {auditorActors.map((a) => (
                <option key={a.id} value={a.pubkey}>
                  {a.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-muted">
              Try Auditor = Issuer: the simulator refuses it with <code>AuditorCannotBeIssuer</code>, the same error the
              program returns.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted">Currency</label>
            <input
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              maxLength={8}
              className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm uppercase outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted">Min / Reserve</label>
            <input
              type="number"
              min="0"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              className="num mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted">Max Ceiling</label>
            <input
              type="number"
              min="0"
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              className="num mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted">
              <Award className="size-3" /> Min. tech score
            </label>
            <input
              type="number"
              min="0"
              max="100"
              value={minTechnicalScore}
              onChange={(e) => setMinTechnicalScore(e.target.value)}
              className="num mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted">Bid bond (simulated)</label>
            <input
              type="number"
              min="0"
              value={bondAmount}
              onChange={(e) => setBondAmount(e.target.value)}
              className="num mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-brand"
            />
          </div>
        </div>

        <p className="rounded-xl bg-paper px-3.5 py-2.5 text-xs text-muted">
          <strong className="text-ink">Minimum technical score ({minTechnicalScore}/100):</strong>{" "}
          {Number(minTechnicalScore) > 0
            ? `A technical score that the issuer and auditor both sign below ${minTechnicalScore}/100 (before reveal starts) excludes the bid. A co-signed score is final, and an unscored bid stays eligible, so neither official can exclude a bidder alone.`
            : "Off (0): price-only sealed tender or auction."}
        </p>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
          >
            <AlertTriangle className="mt-0.5 size-5 shrink-0" />
            <div>
              <p className="font-semibold">{error.title}</p>
              <p className="mt-0.5 text-xs opacity-90">
                {error.message}
                {error.matchesProgramError ? " The BidSeal program has the same rule and error code." : ""} Nothing was
                created.
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <ShieldCheck className="size-4 text-brand" />
            {Number(bondAmount) > 0
              ? `Bonded: each bidder locks a ${bondAmount} ${currency} simulated bond`
              : `Records only: no tokens are held (prices can be in any currency, e.g. USD or EUR)`}
          </span>
          <button
            type="submit"
            className="rounded-2xl bg-brand px-6 py-3 text-sm font-semibold text-white hover:bg-brand-deep"
          >
            Create tender in the simulator
          </button>
        </div>
      </form>
    </div>
  );
}
