"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Award, FileText, Lock, ShieldCheck, Upload } from "lucide-react";
import { hashFileBytes, sha256Hex, type BidMode } from "@/lib/crypto";
import { BidSealProgramError, createTenderAction } from "@/lib/engine";
import { useBidSeal } from "@/lib/store-context";

export default function NewTenderPage() {
  const router = useRouter();
  const { store, updateStore } = useBidSeal();
  const issuerActors = store.actors.filter((a) => a.role === "issuer" || a.role === "vendor");
  const auditorActors = store.actors.filter((a) => a.role === "auditor" || a.role === "observer" || a.role === "issuer");

  const defaultIssuer = store.actors.find((a) => a.id === "issuer")!.pubkey;
  const defaultAuditor = store.actors.find((a) => a.id === "auditor")!.pubkey;

  const [issuerPubkey, setIssuerPubkey] = useState(defaultIssuer);
  const [auditorPubkey, setAuditorPubkey] = useState(defaultAuditor);
  const [title, setTitle] = useState("Offshore Wind Substation — Phase II EPC");
  const [description, setDescription] = useState(
    "Global two-envelope sealed tender with blind technical scoring floor and verifiable on-chain award.",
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
  const [error, setError] = useState<string | null>(null);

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
    try {
      let createdId = "";
      updateStore((prev) => {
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
        createdId = res.tender.id;
        return res.store;
      });
      router.push(`/tender/${createdId}`);
    } catch (err) {
      if (err instanceof BidSealProgramError) {
        setError(`Error ${err.code} (${err.nameCode}): ${err.message}`);
      } else {
        setError(String(err));
      }
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-deep">
          <Lock className="size-3.5" /> Immutable On-Chain Tender Publication
        </span>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Publish a Sealed Tender or Vickrey Auction</h1>
        <p className="mt-1.5 text-sm text-muted">
          Once published, the specification SHA-256 fingerprint, auction mechanism, technical score floor, and phase
          deadlines are permanently frozen on Solana.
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
              <FileText className="size-3.5" /> Public Requirements &amp; Technical Criteria (Frozen by SHA-256)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-brand/30 bg-brand-soft px-2.5 py-1 text-[11px] font-semibold text-brand-deep hover:bg-emerald-100">
              <Upload className="size-3" /> Hash Local PDF / Spec File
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
                  : "Frozen SHA-256 fingerprint:"}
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
              Independent Auditor (Co-Signs Blind Scores &amp; Disqualifications)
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
              Try setting Auditor = Issuer to watch Anchor reject it with <code>AuditorCannotBeIssuer</code>.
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
              <Award className="size-3" /> Tech Floor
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
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted">Bid Bond</label>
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
          <strong className="text-ink">Blind Tech Floor ({minTechnicalScore}/100):</strong>{" "}
          {Number(minTechnicalScore) > 0
            ? `Every vendor must receive a dual-signed blind score >= ${minTechnicalScore}/100 BEFORE Reveal opens in order to qualify to win.`
            : "Disabled (0) — price-only sealed auction/procurement without numeric technical floor."}
        </p>

        {error && (
          <div className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <ShieldCheck className="size-4 text-brand" />
            {Number(bondAmount) > 0
              ? `Bonded Mode: ${bondAmount} ${currency} refundable bond locked per bidder`
              : `Records-Only Mode: zero crypto custody, ideal for fiat USD/EUR/GBP tenders`}
          </span>
          <button
            type="submit"
            className="rounded-2xl bg-brand px-6 py-3 text-sm font-semibold text-white hover:bg-brand-deep"
          >
            Freeze Requirements &amp; Open Tender
          </button>
        </div>
      </form>
    </div>
  );
}
