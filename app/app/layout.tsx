import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { NavBar } from "@/components/NavBar";
import { Providers } from "@/components/Providers";
import { config } from "@/lib/config";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(config.appUrl),
  title: "BidSeal — Sealed-Bid Procurement & Vickrey Auctions on Solana",
  description:
    "Sign in with Google via Pollar or connect Phantom to publish and bid on tamper-proof two-envelope tenders and Vickrey auctions on Solana.",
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
                <p className="font-semibold text-ink">
                  BidSeal v2.0 · Cryptographic Procurement &amp; Vickrey Auctions on Solana
                </p>
                <p>
                  Program ID{" "}
                  <code className="rounded bg-paper px-1.5 py-0.5 font-mono text-[11px] text-ink">
                    756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb
                  </code>{" "}
                  · Google Onboarding &amp; Gasless USDC via <strong className="text-ink">Pollar 0.12.0</strong>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 font-medium">
                <Link href="/workspace" className="hover:text-ink">
                  Workspace
                </Link>
                <Link href="/awards" className="hover:text-ink">
                  Verified Awards
                </Link>
                <Link href="/cheat" className="hover:text-ink">
                  12-Attack Proof
                </Link>
                <Link href="/verify" className="hover:text-ink">
                  Seal Verifier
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
