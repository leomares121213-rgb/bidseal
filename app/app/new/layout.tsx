import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page is a client component, so its tab title lives here.
export const metadata: Metadata = { title: "Create a tender (simulator) · BidSeal" };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
