import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { NavBar } from "@/components/NavBar";
import { Providers } from "@/components/Providers";
import { config } from "@/lib/config";
import "./globals.css";

// Absolute URL for og:image and friends: explicit env first, then Vercel's production domain.
const siteUrl =
  process.env.NEXT_PUBLIC_APP_URL?.trim() ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : config.appUrl);

const programExplorerUrl = `https://explorer.solana.com/address/${config.programId}?cluster=devnet`;

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "BidSeal — Sealed-bid tenders on Solana",
  description:
    "Sealed-bid tenders and auctions: prices are sealed in the browser and technical scores are co-signed before any price opens. A live devnet flow with Phantom, plus an in-browser simulator.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-paper text-ink">
        <Providers>
          <NavBar />
          <main className="mx-auto max-w-6xl px-4 py-8 sm:py-10">{children}</main>
          <footer className="no-print mt-16 border-t border-line bg-white py-8 text-xs text-muted">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4">
              <div className="space-y-1">
                <p className="font-semibold text-ink">BidSeal · sealed-bid tenders and auctions on Solana</p>
                <p>
                  Program ID (devnet){" "}
                  <a
                    href={programExplorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded bg-paper px-1.5 py-0.5 font-mono text-[11px] text-ink hover:underline"
                  >
                    {config.programId}
                  </a>{" "}
                  · The Live devnet pages send real devnet transactions that you sign in Phantom. The Simulator pages
                  run in your browser and send nothing to Solana. Google sign-in via Pollar is a preview.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 font-medium">
                <Link href="/devnet" className="hover:text-ink">
                  Live devnet
                </Link>
                <Link href="/simulator" className="hover:text-ink">
                  Simulator
                </Link>
                <Link href="/workspace" className="hover:text-ink">
                  Workspace
                </Link>
                <Link href="/awards" className="hover:text-ink">
                  Awards
                </Link>
                <Link href="/cheat" className="hover:text-ink">
                  Attack tests
                </Link>
                <Link href="/verify" className="hover:text-ink">
                  Seal verifier
                </Link>
                <a href="/actions.json" target="_blank" rel="noopener noreferrer" className="hover:text-ink">
                  actions.json
                </a>
              </div>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
