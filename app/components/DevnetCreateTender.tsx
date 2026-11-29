"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Send } from "lucide-react";
import { Keypair } from "@solana/web3.js";
import { useChainNow, useDevnet } from "./DevnetProvider";
import { DevnetCard, Field, TimeStamp, inputClass, primaryButtonClass, secondaryButtonClass } from "./DevnetUi";
import type { BidMode } from "@/lib/crypto";
import { APPROX_TENDER_COST_SOL } from "@/lib/devnet/config";
import {
  CREATE_TENDER_DEFAULTS,
  MAX_CURRENCY_BYTES,
  MAX_TITLE_BYTES,
  WINDOW_LIMITS,
  utf8Length,
  validateCreateTenderForm,
  type CreateTenderForm,
} from "@/lib/devnet/create";
import { modeExplainer, modeTitle } from "@/lib/devnet/format";
import { createTenderIx } from "@/lib/devnet/instructions";
import { findTenderPda } from "@/lib/devnet/pda";

const MODES: BidMode[] = ["LowestBidWins", "HighestBidWins", "VickreySecondPrice"];

export function DevnetCreateTender() {
  const router = useRouter();
  const { publicKey, address, runAction } = useDevnet();
  const now = useChainNow();
  const [form, setForm] = useState<CreateTenderForm>(CREATE_TENDER_DEFAULTS);
  const [errors, setErrors] = useState<Partial<Record<keyof CreateTenderForm, string>>>({});
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [placeholderAuditor, setPlaceholderAuditor] = useState(false);

  const set = (key: keyof CreateTenderForm) => (value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const minutes = (raw: string) => (/^\d+$/.test(raw.trim()) ? Number(raw.trim()) : 0);
  const previewCommit = now !== null ? now + minutes(form.commitMinutes) * 60 : null;
  const previewRevealStart = previewCommit !== null ? previewCommit + minutes(form.reviewMinutes) * 60 : null;
  const previewRevealEnd = previewRevealStart !== null ? previewRevealStart + minutes(form.revealMinutes) * 60 : null;

  async function submit() {
    if (!publicKey || now === null) return;
    const result = validateCreateTenderForm(form, publicKey, now);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    const tender = findTenderPda(publicKey, result.params.tenderId);
    setBusy(true);
    const signature = await runAction({
      label: "Create tender",
      instructionName: "create_tender",
      build: () => [createTenderIx(publicKey, result.params).instruction],
    });
    setBusy(false);
    if (signature) {
      setCreated(tender.toBase58());
      router.push(`/devnet/${tender.toBase58()}`);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Create a records-only tender on devnet</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Your Phantom wallet becomes the issuer and pays about {APPROX_TENDER_COST_SOL} devnet SOL of account rent.
          Records-only means no tokens or deposits move: bids, scores and the result are recorded on devnet.
        </p>
      </div>

      {!address && (
        <DevnetCard>
          <p className="text-sm text-muted">Connect Phantom (set to devnet) above to create a tender.</p>
        </DevnetCard>
      )}

      {created && (
        <DevnetCard>
          <p className="text-sm text-ink">
            Tender created.{" "}
            <Link href={`/devnet/${created}`} className="inline-flex items-center gap-1 font-semibold text-brand-deep underline">
              Open it <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </p>
        </DevnetCard>
      )}

      <form
        className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <DevnetCard title="What is being tendered">
          <div className="space-y-3">
            <Field
              label="Title"
              htmlFor="t-title"
              error={errors.title}
              hint={`${utf8Length(form.title.trim())}/${MAX_TITLE_BYTES} bytes, public.`}
            >
              <input
                id="t-title"
                className={inputClass}
                value={form.title}
                onChange={(e) => set("title")(e.target.value)}
                placeholder="e.g. Website redesign for a DAO"
              />
            </Field>
            <Field
              label="Requirements"
              htmlFor="t-req"
              error={errors.requirements}
              hint="Only the SHA-256 fingerprint is stored on-chain. Share the full text with bidders yourself."
            >
              <textarea
                id="t-req"
                rows={4}
                className={inputClass}
                value={form.requirements}
                onChange={(e) => set("requirements")(e.target.value)}
                placeholder="Scope, deliverables, evaluation criteria…"
              />
            </Field>
            <fieldset className="space-y-1.5">
              <legend className="text-xs font-semibold text-ink">How the winner is chosen</legend>
              {MODES.map((mode) => (
                <label key={mode} className="flex cursor-pointer items-start gap-2 rounded-xl border border-line p-2.5 text-xs">
                  <input
                    type="radio"
                    name="mode"
                    className="mt-0.5"
                    checked={form.mode === mode}
                    onChange={() => setForm((prev) => ({ ...prev, mode }))}
                  />
                  <span>
                    <span className="font-semibold text-ink">{modeTitle(mode)}</span>
                    <span className="block text-muted">{modeExplainer(mode)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Unit" htmlFor="t-cur" error={errors.currency} hint={`Label only, ≤ ${MAX_CURRENCY_BYTES} bytes.`}>
                <input id="t-cur" className={inputClass} value={form.currency} onChange={(e) => set("currency")(e.target.value)} />
              </Field>
              <Field label="Minimum bid" htmlFor="t-min" error={errors.minAmount} hint="Optional. Reserve price for auctions.">
                <input
                  id="t-min"
                  inputMode="numeric"
                  className={inputClass}
                  value={form.minAmount}
                  onChange={(e) => set("minAmount")(e.target.value)}
                  placeholder="none"
                />
              </Field>
              <Field label="Maximum bid" htmlFor="t-max" error={errors.maxAmount} hint="Optional. Budget ceiling.">
                <input
                  id="t-max"
                  inputMode="numeric"
                  className={inputClass}
                  value={form.maxAmount}
                  onChange={(e) => set("maxAmount")(e.target.value)}
                  placeholder="none"
                />
              </Field>
            </div>
          </div>
        </DevnetCard>

        <div className="space-y-4">
          <DevnetCard title="Auditor and scoring">
            <div className="space-y-3">
              <Field
                label="Auditor wallet (required)"
                htmlFor="t-aud"
                error={errors.auditor}
                hint="Must differ from your wallet. The auditor co-signs every technical score. Your wallet and the auditor's cannot bid; other wallets you control can."
              >
                <input
                  id="t-aud"
                  className={`${inputClass} font-mono text-xs`}
                  value={form.auditor}
                  onChange={(e) => {
                    set("auditor")(e.target.value);
                    setPlaceholderAuditor(false);
                  }}
                  placeholder="Solana address of a second wallet"
                  autoComplete="off"
                  spellCheck={false}
                />
              </Field>
              <div className="space-y-1">
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={() => {
                    set("auditor")(Keypair.generate().publicKey.toBase58());
                    setPlaceholderAuditor(true);
                  }}
                >
                  No second wallet? Use a random auditor address
                </button>
                {placeholderAuditor && (
                  <p className="text-[11px] text-gold">
                    Nobody holds this address&apos;s key, so no technical score can ever be co-signed on this tender.
                    Bidding, revealing and finalizing work normally. To try scoring, paste a second wallet you control.
                  </p>
                )}
              </div>
              <Field
                label="Minimum technical score (0–100)"
                htmlFor="t-score"
                error={errors.minTechnicalScore}
                hint="0 = scores are recorded but never exclude a bid. Above 0, a bid is excluded only if you and the auditor both sign a lower score; unscored bids stay eligible."
              >
                <input
                  id="t-score"
                  inputMode="numeric"
                  className={inputClass}
                  value={form.minTechnicalScore}
                  onChange={(e) => set("minTechnicalScore")(e.target.value)}
                />
              </Field>
            </div>
          </DevnetCard>

          <DevnetCard title="Schedule" subtitle="Counted from now on the Solana cluster clock.">
            <div className="grid grid-cols-3 gap-3">
              <Field
                label="Bidding (min)"
                htmlFor="t-commit"
                error={errors.commitMinutes}
                hint={`At least ${WINDOW_LIMITS.commitMinutes.min}.`}
              >
                <input
                  id="t-commit"
                  inputMode="numeric"
                  className={inputClass}
                  value={form.commitMinutes}
                  onChange={(e) => set("commitMinutes")(e.target.value)}
                />
              </Field>
              <Field
                label="Scoring gap (min)"
                htmlFor="t-review"
                error={errors.reviewMinutes}
                hint={`At least ${WINDOW_LIMITS.reviewMinutes.min}.`}
              >
                <input
                  id="t-review"
                  inputMode="numeric"
                  className={inputClass}
                  value={form.reviewMinutes}
                  onChange={(e) => set("reviewMinutes")(e.target.value)}
                />
              </Field>
              <Field
                label="Reveal (min)"
                htmlFor="t-reveal"
                error={errors.revealMinutes}
                hint={`At least ${WINDOW_LIMITS.revealMinutes.min}.`}
              >
                <input
                  id="t-reveal"
                  inputMode="numeric"
                  className={inputClass}
                  value={form.revealMinutes}
                  onChange={(e) => set("revealMinutes")(e.target.value)}
                />
              </Field>
            </div>
            {previewCommit !== null && previewRevealStart !== null && previewRevealEnd !== null && (
              <ul className="mt-3 space-y-1 text-[11px] text-muted">
                <li>
                  Bidding closes <TimeStamp unix={previewCommit} />
                </li>
                <li>
                  Reveal opens <TimeStamp unix={previewRevealStart} />
                </li>
                <li>
                  Reveal closes <TimeStamp unix={previewRevealEnd} />, then anyone can finalize
                </li>
              </ul>
            )}
          </DevnetCard>

          <button type="submit" className={`${primaryButtonClass} w-full`} disabled={!address || busy || now === null}>
            <Send className="size-4" aria-hidden />
            {busy ? "Working…" : "Create tender with Phantom"}
          </button>
        </div>
      </form>
    </div>
  );
}
