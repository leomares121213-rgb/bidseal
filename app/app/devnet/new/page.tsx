import type { Metadata } from "next";
import { DevnetCreateTender } from "@/components/DevnetCreateTender";
import { DevnetShell } from "@/components/DevnetShell";

export const metadata: Metadata = {
  title: "Create a tender on devnet · BidSeal",
  description: "Publish a records-only sealed-bid tender on Solana devnet with Phantom.",
};

export default function DevnetNewTenderPage() {
  return (
    <DevnetShell>
      <DevnetCreateTender />
    </DevnetShell>
  );
}
