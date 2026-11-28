import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicKey } from "@solana/web3.js";
import { DevnetShell } from "@/components/DevnetShell";
import { DevnetTenderRoom } from "@/components/DevnetTenderRoom";

function isBase58Address(value: string): boolean {
  try {
    return new PublicKey(value).toBase58() === value;
  } catch {
    return false;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ tender: string }> }): Promise<Metadata> {
  const { tender } = await params;
  return {
    title: `Tender ${tender.slice(0, 4)}…${tender.slice(-4)} on devnet · BidSeal`,
    description: "A sealed-bid tender recorded by the BidSeal program on Solana devnet.",
  };
}

export default async function DevnetTenderPage({ params }: { params: Promise<{ tender: string }> }) {
  const { tender } = await params;
  if (!isBase58Address(tender)) notFound();
  return (
    <DevnetShell>
      <DevnetTenderRoom tenderAddress={tender} />
    </DevnetShell>
  );
}
