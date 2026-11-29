import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page is a client component, so its tab title lives here.
export const metadata: Metadata = { title: "Finished tenders (simulator) · BidSeal" };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
