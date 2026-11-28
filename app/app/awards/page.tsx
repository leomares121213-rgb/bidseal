"use client";

import Link from "next/link";
import { Award, ShieldCheck } from "lucide-react";
import { AwardProofCard } from "@/components/AwardProofCard";
import { useBidSeal } from "@/lib/store-context";

export default function AwardsRegistryPage() {
  const { store } = useBidSeal();
  const awardedTenders = store.tenders.filter((t) => t.status === "Finalized" && t.hasWinner);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-line bg-card p-6 shadow-xs sm:p-8">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-deep">
            <Award className="size-3.5" /> Public Open-Contracting Award Wall
          </span>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink">
            Verified Procurement &amp; Auction Awards
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            Every completed BidSeal award generates a shareable cryptographic certificate with frozen SHA-256
            specifications, dual-signed blind technical scores, OECD integrity diagnostics, and 1-click OCDS 1.1.5
            export.
          </p>
        </div>

        <Link
          href="/verify"
          className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <ShieldCheck className="size-4 text-emerald-400" /> Verify Any Raw Hash
        </Link>
      </div>

      {awardedTenders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-line bg-card p-10 text-center text-sm text-muted">
          No finalized awards yet. Finalize an active tender to publish its cryptographic award proof card here.
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {awardedTenders.map((tender) => (
            <AwardProofCard key={tender.id} tender={tender} />
          ))}
        </div>
      )}
    </div>
  );
}
