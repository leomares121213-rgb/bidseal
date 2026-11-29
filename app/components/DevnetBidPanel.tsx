"use client";

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { AlertTriangle, Download, FileUp, KeyRound, Lock, Unlock } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { useDevnet } from "./DevnetProvider";
import { DevnetCard, ExplorerTxLink, Field, inputClass, primaryButtonClass, secondaryButtonClass } from "./DevnetUi";
import type { DevnetBid, DevnetTender } from "@/lib/devnet/accounts";
import { APPROX_BID_COST_SOL } from "@/lib/devnet/config";
import { formatAmountWithCurrency } from "@/lib/devnet/format";
import { commitBidIx, revealBidIx } from "@/lib/devnet/instructions";
import { canCommit, canReveal } from "@/lib/devnet/phase";
import {
  RECEIPT_CHECK_TEXT,
  browserStore,
  checkReceiptAgainstBid,
  downloadReceipt,
  findReceiptForBid,
  parseBidAmount,
  parseDevnetReceipt,
  saveReceipt,
  sealDevnetBid,
  type DevnetSealReceipt,
} from "@/lib/devnet/seal";

interface Props {
  tender: DevnetTender;
  myBid: DevnetBid | null;
  now: number | null;
  onChanged: () => void;
}

export function DevnetBidPanel({ tender, myBid, now, onChanged }: Props) {
  const { address, publicKey, runAction } = useDevnet();
  const [amountInput, setAmountInput] = useState("");
  const [offer, setOffer] = useState("");
  const [technical, setTechnical] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [justSealed, setJustSealed] = useState<DevnetSealReceipt | null>(null);
  const [uploaded, setUploaded] = useState<DevnetSealReceipt | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [storageNote, setStorageNote] = useState<string | null>(null);

  // Receipt saved in this browser that matches the on-chain bid (re-read after each chain change).
  const [storedReceipt, setStoredReceipt] = useState<DevnetSealReceipt | null>(null);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setStoredReceipt(myBid ? findReceiptForBid(browserStore(), myBid) : null);
    });
    return () => {
      cancelled = true;
    };
  }, [myBid]);

  const receipt = useMemo(() => {
    if (!myBid) return null;
    if (uploaded && checkReceiptAgainstBid(uploaded, myBid) === "match") return uploaded;
    if (justSealed && checkReceiptAgainstBid(justSealed, myBid) === "match") return justSealed;
    return storedReceipt;
  }, [myBid, uploaded, justSealed, storedReceipt]);

  const isInsider = address === tender.issuer || address === tender.auditor;
  const commitOpen = now !== null && canCommit(tender, now);
  const revealOpen = now !== null && canReveal(tender, now);

  const handleCommit = useCallback(async () => {
    if (!publicKey || !address) return;
    setFormError(null);
    const amount = parseBidAmount(amountInput);
    if (amount === null) {
      setFormError("Enter a whole number above zero (no decimals).");
      return;
    }
    if (!offer.trim() || !technical.trim()) {
      setFormError("Fill in both descriptions; only their SHA-256 fingerprints go on-chain.");
      return;
    }
    let sealed: DevnetSealReceipt;
    try {
      sealed = sealDevnetBid({
        tender: tender.address,
        tenderTitle: tender.title,
        bidder: address,
        amount,
        currency: tender.currency,
        proposalSummary: offer,
        technicalSummary: technical,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
      return;
    }
    // Save before sending, so a bid that lands is never left without its receipt in this browser.
    const stored = saveReceipt(browserStore(), sealed);
    setStorageNote(
      stored ? null : "This browser refused to store the receipt. Download it now: it is the only copy.",
    );
    setJustSealed(sealed);
    setBusy(true);
    const signature = await runAction({
      label: "Commit sealed bid",
      instructionName: "commit_bid",
      build: () => [
        commitBidIx({
          bidder: publicKey,
          tender: new PublicKey(tender.address),
          commitmentHex: sealed.commitment,
          technicalHashHex: sealed.technicalHash,
        }),
      ],
    });
    setBusy(false);
    if (signature) {
      const withSignature: DevnetSealReceipt = { ...sealed, commitSignature: signature };
      saveReceipt(browserStore(), withSignature);
      setJustSealed(withSignature);
      setAmountInput("");
      onChanged();
    }
  }, [publicKey, address, amountInput, offer, technical, tender, runAction, onChanged]);

  const handleReveal = useCallback(async () => {
    if (!publicKey || !myBid || !receipt) return;
    setBusy(true);
    const signature = await runAction({
      label: "Reveal bid",
      instructionName: "reveal_bid",
      build: () => [
        revealBidIx({
          signer: publicKey,
          bidder: publicKey,
          tender: new PublicKey(tender.address),
          amount: BigInt(receipt.amount),
          proposalHashHex: receipt.proposalHash,
          saltHex: receipt.salt,
        }),
      ],
    });
    setBusy(false);
    if (signature) onChanged();
  }, [publicKey, myBid, receipt, tender.address, runAction, onChanged]);

  const handleUpload = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file || !myBid) return;
      setUploadError(null);
      try {
        const parsed = parseDevnetReceipt(await file.text());
        const check = checkReceiptAgainstBid(parsed, myBid);
        if (check !== "match") {
          setUploadError(RECEIPT_CHECK_TEXT[check]);
          return;
        }
        saveReceipt(browserStore(), parsed);
        setUploaded(parsed);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : "This file is not a BidSeal receipt.");
      }
    },
    [myBid],
  );

  if (!address) {
    return (
      <DevnetCard title="Bid on this tender">
        <p className="text-sm text-muted">Connect Phantom (set to devnet) above to place or reveal a sealed bid.</p>
      </DevnetCard>
    );
  }

  if (isInsider && !myBid) {
    return (
      <DevnetCard title="Bid on this tender">
        <p className="text-sm text-muted">
          You are this tender&apos;s {address === tender.issuer ? "issuer" : "auditor"}. The program rejects bids from
          the issuer and auditor wallets; switch Phantom to a different account to bid. (Other wallets an insider
          controls are not blocked.)
        </p>
      </DevnetCard>
    );
  }

  // ---------- No bid yet: commit form ----------
  if (!myBid) {
    if (!tender.recordsOnly) {
      return (
        <DevnetCard title="Bid on this tender">
          <p className="text-sm text-muted">
            This tender requires a token deposit (bond). This app only supports records-only tenders.
          </p>
        </DevnetCard>
      );
    }
    if (!commitOpen) {
      return (
        <DevnetCard title="Bid on this tender">
          <p className="text-sm text-muted">
            {tender.status === "Active" ? "Bidding has closed." : "This tender is no longer active."} This wallet has no
            sealed bid here.
          </p>
        </DevnetCard>
      );
    }
    const bounds =
      tender.minAmount > 0n || tender.maxAmount > 0n
        ? `Accepted range: ${tender.minAmount > 0n ? `at least ${formatAmountWithCurrency(tender.minAmount, tender.currency)}` : "no minimum"}, ${
            tender.maxAmount > 0n ? `at most ${formatAmountWithCurrency(tender.maxAmount, tender.currency)}` : "no maximum"
          }. Bids outside it can be revealed but cannot win.`
        : "No price bounds on this tender.";
    return (
      <DevnetCard
        title="Place a sealed bid"
        subtitle="Your price is sealed in this browser. Only a SHA-256 fingerprint is sent to devnet."
      >
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void handleCommit();
          }}
        >
          <Field label={`Your price (${tender.currency}, whole number)`} htmlFor="bid-amount" hint={bounds} error={formError ?? undefined}>
            <input
              id="bid-amount"
              inputMode="numeric"
              autoComplete="off"
              className={inputClass}
              placeholder="e.g. 125000"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
            />
          </Field>
          <Field
            label="Your offer (sealed with the price)"
            htmlFor="bid-offer"
            hint="Its fingerprint is part of the seal and becomes public when you reveal. The text stays in your receipt."
          >
            <textarea
              id="bid-offer"
              rows={2}
              className={inputClass}
              placeholder="e.g. Delivery in 6 weeks, 2-year warranty"
              value={offer}
              onChange={(e) => setOffer(e.target.value)}
            />
          </Field>
          <Field
            label="Technical proposal summary (fingerprint published now)"
            htmlFor="bid-technical"
            hint="Evaluators score the technical side before any price opens. Only the fingerprint is on-chain."
          >
            <textarea
              id="bid-technical"
              rows={2}
              className={inputClass}
              placeholder="e.g. Team of 4, ISO 9001, three similar projects"
              value={technical}
              onChange={(e) => setTechnical(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={primaryButtonClass} disabled={busy}>
              <Lock className="size-4" aria-hidden />
              {busy ? "Working…" : "Seal and commit with Phantom"}
            </button>
            <span className="text-[11px] text-muted">
              Costs about {APPROX_BID_COST_SOL} devnet SOL (account rent and fee). One bid per wallet.
            </span>
          </div>
          <p className="rounded-xl border border-amber-200 bg-gold-soft px-3 py-2 text-xs text-gold">
            <AlertTriangle className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
            After committing, download your receipt. It holds your price and the random salt. Without it you cannot
            reveal, and nobody (including BidSeal) can recover it. Keep it private: whoever holds it can open your bid
            (but not change it).
          </p>
        </form>
      </DevnetCard>
    );
  }

  // ---------- Bid exists: status, receipt and reveal ----------
  const statusText =
    myBid.status === "Committed"
      ? "Sealed on devnet"
      : myBid.status === "Revealed"
        ? `Revealed: ${formatAmountWithCurrency(myBid.revealedAmount, tender.currency)}`
        : myBid.status === "Disqualified"
          ? "Disqualified before the reveal"
          : "Never revealed (marked unrevealed)";

  return (
    <DevnetCard title="Your sealed bid" subtitle={statusText}>
      <div className="space-y-3 text-xs">
        {justSealed && justSealed.commitment === myBid.commitmentHex && (
          <div className="rounded-xl border border-brand/30 bg-brand-soft px-3 py-2 text-brand-deep">
            <p className="font-semibold">Committed. Now save your receipt.</p>
            <p className="mt-0.5">
              It is stored in this browser, but browsers can lose it. Keep the file until you have revealed.
            </p>
            {justSealed.commitSignature && (
              <p className="mt-1">
                Commit transaction <ExplorerTxLink signature={justSealed.commitSignature} />
              </p>
            )}
          </div>
        )}
        {storageNote && (
          <p className="font-medium text-danger" role="alert">
            {storageNote}
          </p>
        )}

        <dl className="grid gap-1.5 sm:grid-cols-[9rem_1fr]">
          <dt className="text-muted">Commitment</dt>
          <dd className="break-all font-mono text-[11px] text-ink">{myBid.commitmentHex}</dd>
          <dt className="text-muted">Technical fingerprint</dt>
          <dd className="break-all font-mono text-[11px] text-ink">{myBid.technicalHashHex}</dd>
          {myBid.techScoreProposed && (
            <>
              <dt className="text-muted">Technical score</dt>
              <dd className="text-ink">
                {myBid.techScored
                  ? `${myBid.techScore} (co-signed by issuer and auditor)`
                  : `${myBid.proposedTechScore} proposed by the issuer, awaiting the auditor`}
              </dd>
            </>
          )}
        </dl>

        {receipt ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 font-semibold text-brand-deep">
              <KeyRound className="size-3" aria-hidden /> Receipt found in this browser
            </span>
            <button type="button" className={secondaryButtonClass} onClick={() => downloadReceipt(receipt)}>
              <Download className="size-3.5" aria-hidden /> Download receipt
            </button>
            {myBid.status === "Committed" && (
              <span className="text-muted">Sealed price: {formatAmountWithCurrency(BigInt(receipt.amount), tender.currency)} (only you can see this)</span>
            )}
          </div>
        ) : myBid.status === "Committed" ? (
          <div className="space-y-1.5 rounded-xl border border-amber-200 bg-gold-soft px-3 py-2 text-gold">
            <p className="font-semibold">No matching receipt in this browser.</p>
            <p>Load the receipt file you downloaded when you committed this bid.</p>
            <label className={`${secondaryButtonClass} cursor-pointer`}>
              <FileUp className="size-3.5" aria-hidden /> Load receipt file
              <input type="file" accept="application/json,.json" className="sr-only" onChange={handleUpload} />
            </label>
            {uploadError && (
              <p className="font-medium text-danger" role="alert">
                {uploadError}
              </p>
            )}
          </div>
        ) : null}

        {myBid.status === "Committed" && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              className={primaryButtonClass}
              disabled={!revealOpen || !receipt || busy}
              onClick={() => void handleReveal()}
            >
              <Unlock className="size-4" aria-hidden />
              {busy ? "Working…" : "Reveal my bid with Phantom"}
            </button>
            <span className="text-muted">
              {revealOpen
                ? "The reveal window is open."
                : now !== null && now < tender.revealStart
                  ? "You can reveal once the reveal window opens."
                  : "The reveal window has closed."}
            </span>
          </div>
        )}
      </div>
    </DevnetCard>
  );
}
