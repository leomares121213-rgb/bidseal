"use client";

import { useState } from "react";
import { CheckCheck, PenLine } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { useDevnet } from "./DevnetProvider";
import { DevnetCard, ExplorerAddressLink, inputClass, secondaryButtonClass } from "./DevnetUi";
import type { DevnetBid, DevnetTender } from "@/lib/devnet/accounts";
import { confirmTechnicalScoreIx, proposeTechnicalScoreIx } from "@/lib/devnet/instructions";
import { canScore } from "@/lib/devnet/phase";
import { textHashHex } from "@/lib/devnet/seal";

interface Props {
  role: "issuer" | "auditor";
  tender: DevnetTender;
  bids: DevnetBid[];
  now: number | null;
  onChanged: () => void;
}

const DEFAULT_NOTE = "Technical evaluation against the published requirements.";

/** Blind technical scoring: the issuer proposes, the auditor co-signs the exact score and evidence. */
export function DevnetScorePanel({ role, tender, bids, now, onChanged }: Props) {
  const { publicKey, runAction } = useDevnet();
  const [scores, setScores] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [inputError, setInputError] = useState<Record<string, string>>({});
  const [busyBid, setBusyBid] = useState<string | null>(null);

  const open = now !== null && canScore(tender, now);
  const sealed = bids.filter((b) => b.status === "Committed");
  const tenderKey = new PublicKey(tender.address);

  async function propose(bid: DevnetBid) {
    if (!publicKey) return;
    const raw = (scores[bid.address] ?? "").trim();
    const score = /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!(score >= 0 && score <= 100)) {
      setInputError((prev) => ({ ...prev, [bid.address]: "A whole number from 0 to 100." }));
      return;
    }
    setInputError((prev) => ({ ...prev, [bid.address]: "" }));
    const evidenceHashHex = textHashHex(notes[bid.address]?.trim() || DEFAULT_NOTE);
    setBusyBid(bid.address);
    const signature = await runAction({
      label: `Propose score ${score}`,
      instructionName: "propose_technical_score",
      build: () => [
        proposeTechnicalScoreIx({
          issuer: publicKey,
          tender: tenderKey,
          bidder: new PublicKey(bid.bidder),
          score,
          evidenceHashHex,
        }),
      ],
    });
    setBusyBid(null);
    if (signature) onChanged();
  }

  async function confirm(bid: DevnetBid) {
    if (!publicKey) return;
    setBusyBid(bid.address);
    const signature = await runAction({
      label: `Co-sign score ${bid.proposedTechScore}`,
      instructionName: "confirm_technical_score",
      build: () => [
        confirmTechnicalScoreIx({
          auditor: publicKey,
          tender: tenderKey,
          bidder: new PublicKey(bid.bidder),
          score: bid.proposedTechScore,
          evidenceHashHex: bid.techScoreEvidenceHashHex,
        }),
      ],
    });
    setBusyBid(null);
    if (signature) onChanged();
  }

  return (
    <DevnetCard
      title={role === "issuer" ? "You are the issuer: propose technical scores" : "You are the auditor: co-sign technical scores"}
      subtitle={
        open
          ? "Scores are set while every price is still sealed and lock when the reveal starts. A score counts only once both the issuer and the auditor have signed it."
          : "Scoring is closed: scores locked when the reveal started."
      }
    >
      {tender.minTechnicalScore > 0 ? (
        <p className="mb-3 text-xs text-muted">
          This tender requires a co-signed score of at least {tender.minTechnicalScore}. A bid without one cannot win,
          so either party can block a bid by not scoring it.
        </p>
      ) : (
        <p className="mb-3 text-xs text-muted">
          This tender has no minimum score, so scores are recorded but do not decide eligibility.
        </p>
      )}

      {sealed.length === 0 ? (
        <p className="text-sm text-muted">No sealed bids to score.</p>
      ) : (
        <ul className="space-y-2">
          {sealed.map((bid) => {
            const status = bid.techScored
              ? `Co-signed: ${bid.techScore}`
              : bid.techScoreProposed
                ? `Proposed: ${bid.proposedTechScore}, awaiting the auditor`
                : "Not scored yet";
            return (
              <li key={bid.address} className="rounded-xl border border-line p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Bidder <ExplorerAddressLink address={bid.bidder} />
                  </span>
                  <span className={bid.techScored ? "font-semibold text-brand-deep" : "text-muted"}>{status}</span>
                </div>

                {open && role === "issuer" && !bid.techScored && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-[6rem_1fr_auto]">
                    <input
                      aria-label="Score from 0 to 100"
                      inputMode="numeric"
                      className={inputClass}
                      placeholder="0–100"
                      value={scores[bid.address] ?? ""}
                      onChange={(e) => setScores((prev) => ({ ...prev, [bid.address]: e.target.value }))}
                    />
                    <input
                      aria-label="Evaluation note (its fingerprint is stored)"
                      className={inputClass}
                      placeholder={DEFAULT_NOTE}
                      value={notes[bid.address] ?? ""}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [bid.address]: e.target.value }))}
                    />
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      disabled={busyBid === bid.address}
                      onClick={() => void propose(bid)}
                    >
                      <PenLine className="size-3.5" aria-hidden />
                      {bid.techScoreProposed ? "Re-propose" : "Propose"}
                    </button>
                    {inputError[bid.address] && (
                      <p className="text-danger sm:col-span-3" role="alert">
                        {inputError[bid.address]}
                      </p>
                    )}
                  </div>
                )}

                {open && role === "auditor" && bid.techScoreProposed && !bid.techScored && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] text-muted">
                      evidence {bid.techScoreEvidenceHashHex.slice(0, 16)}…
                    </span>
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      disabled={busyBid === bid.address}
                      onClick={() => void confirm(bid)}
                    >
                      <CheckCheck className="size-3.5" aria-hidden /> Co-sign score {bid.proposedTechScore}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-muted">
        Only the score and a SHA-256 fingerprint of the evaluation note go on-chain.
      </p>
    </DevnetCard>
  );
}
