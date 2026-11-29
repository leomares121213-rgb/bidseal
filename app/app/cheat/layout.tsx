import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page is a client component, so its tab title lives here.
export const metadata: Metadata = { title: "Rigging attempts vs BidSeal's rules · BidSeal" };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
