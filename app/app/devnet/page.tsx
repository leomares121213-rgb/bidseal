import type { Metadata } from "next";
import { DevnetWalletHistory } from "@/components/DevnetActivity";
import { DevnetShell } from "@/components/DevnetShell";
import { DevnetTenderList } from "@/components/DevnetTenderList";

export const metadata: Metadata = {
  title: "Live tenders on Solana devnet · BidSeal",
  description:
    "Sealed-bid tenders recorded by the BidSeal program on Solana devnet. Browse without a wallet; bid, reveal and finalize with Phantom.",
};

export default function DevnetTendersPage() {
  return (
    <DevnetShell>
      <DevnetTenderList />
      <DevnetWalletHistory />
    </DevnetShell>
  );
}
