import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page is a client component, so its tab title lives here.
export const metadata: Metadata = { title: "Check a sealed-bid calculation · BidSeal" };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
