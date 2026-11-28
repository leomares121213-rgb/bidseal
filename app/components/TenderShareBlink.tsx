"use client";

import { useEffect, useState } from "react";
import { Check, Code2, Copy, QrCode, Share2, Zap } from "lucide-react";
import { createQrSvgDataUrl } from "@/lib/qr";
import type { TenderRecord } from "@/lib/engine";

interface ActionResponse {
  icon?: string;
  title?: string;
  description?: string;
  label?: string;
  links?: {
    actions?: Array<{
      label: string;
      href: string;
      parameters?: Array<{ name: string; label?: string }>;
    }>;
  };
}

export function TenderShareBlink({ tender }: { tender: TenderRecord }) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [actionJson, setActionJson] = useState<string | null>(null);
  const [actionCard, setActionCard] = useState<ActionResponse | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
    const url = `/api/actions/tender?id=${encodeURIComponent(tender.id)}`;
    fetch(url)
      .then(async (r) => {
        const body = (await r.json()) as ActionResponse;
        setActionCard(body);
        setActionJson(JSON.stringify(body, null, 2));
      })
      .catch(() => {});
  }, [tender.id]);

  const shareUrl = origin ? `${origin}/tender/${tender.id}` : `/tender/${tender.id}`;
  const qrDataUrl = createQrSvgDataUrl(shareUrl, 4, 2);
  const shareText = `Sealed-bid tender on BidSeal (Solana): "${tender.title}" — frozen SHA-256 spec ${tender.requirementsHash.slice(0, 12)}…`;

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  }

  async function testActionPost() {
    setActionNotice("Building unsigned Solana Action transaction…");
    try {
      const res = await fetch(`/api/actions/tender?id=${encodeURIComponent(tender.id)}&act=attest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: tender.issuer }),
      });
      const data = (await res.json()) as { transaction?: string; message?: string };
      if (data.transaction) {
        setActionNotice(
          `Verified Action POST: returned ${data.transaction.length}-char base64 unsigned Solana transaction (${data.message ?? "OK"}).`,
        );
      } else {
        setActionNotice(data.message ?? "Action returned an error.");
      }
    } catch (e) {
      setActionNotice(String(e));
    }
  }

  return (
    <section className="rounded-3xl border border-line bg-card p-6 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-brand">
            <Zap className="size-3.5" /> Vendor Invite &amp; Solana Action (Blink)
          </span>
          <h2 className="mt-1 text-lg font-semibold text-ink">Share This Sealed Tender</h2>
        </div>
        <a
          href="/actions.json"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg border border-line bg-paper px-2.5 py-1 font-mono text-[11px] font-medium text-muted hover:text-ink"
        >
          /actions.json ↗
        </a>
      </div>

      <div className="mt-4 grid gap-5 md:grid-cols-[auto_1fr] md:items-center">
        {/* Scannable Vector QR */}
        <div className="flex flex-col items-center rounded-2xl border border-line bg-paper p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrDataUrl}
            alt={`QR code for ${tender.title}`}
            className="size-32 rounded-lg bg-white p-1"
          />
          <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-muted">
            <QrCode className="size-3" /> Scan on phone
          </span>
        </div>

        <div className="min-w-0 space-y-3">
          <p className="text-xs leading-relaxed text-muted">
            Send one link to qualified suppliers or public auditors. Google users sign in via{" "}
            <strong className="text-ink">Pollar</strong> with zero wallet setup; Solana Action clients resolve{" "}
            <code>/actions.json</code> to verify or attest the frozen specification directly.
          </p>

          <div className="flex items-center gap-2 rounded-xl border border-line bg-paper px-3 py-1.5">
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{shareUrl}</code>
            <button
              type="button"
              onClick={() => void copyInvite()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
              {copied ? "Copied" : "Copy Link"}
            </button>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <a
              href={`https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2 font-semibold text-ink hover:border-slate-400"
            >
              <Share2 className="size-3.5" /> Share on X
            </a>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2 font-semibold text-ink hover:border-slate-400"
            >
              Share on WhatsApp
            </a>
            <button
              type="button"
              onClick={() => void testActionPost()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand/30 bg-brand-soft px-3 py-2 font-semibold text-brand-deep hover:bg-emerald-100"
            >
              <Zap className="size-3.5" /> Test Action Transaction Builder
            </button>
          </div>

          {actionNotice && (
            <p className="rounded-xl border border-brand/25 bg-brand-soft/60 px-3 py-2 text-xs font-medium text-brand-deep">
              {actionNotice}
            </p>
          )}
        </div>
      </div>

      {/* Collapsible Blink & Action JSON Inspector */}
      <details className="mt-4 rounded-2xl border border-line bg-paper/70 text-xs">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <span className="inline-flex items-center gap-1.5">
            <Code2 className="size-4 text-brand" /> Inspect Live Solana Action Card &amp; JSON (
            <code>/api/actions/tender?id={tender.id}</code>)
          </span>
          <span className="text-muted">▾</span>
        </summary>
        <div className="grid gap-4 border-t border-line p-4 md:grid-cols-2">
          {actionCard && (
            <div className="rounded-2xl border border-line bg-white p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-brand">Rendered Blink Preview</p>
              <p className="mt-1 text-sm font-semibold text-ink">{actionCard.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">{actionCard.description}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {actionCard.links?.actions?.map((a) => (
                  <span
                    key={a.href}
                    className="rounded-lg bg-ink px-3 py-1.5 text-[11px] font-semibold text-white"
                  >
                    {a.label}
                  </span>
                ))}
              </div>
            </div>
          )}
          <pre className="max-h-52 overflow-auto rounded-2xl bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-emerald-300">
            {actionJson ?? "Loading Action JSON…"}
          </pre>
        </div>
      </details>
    </section>
  );
}
