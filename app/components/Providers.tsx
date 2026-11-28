"use client";

import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { PollarLayer } from "./PollarLayer";
import { config } from "@/lib/config";
import { SessionProvider } from "@/lib/session";
import { StoreProvider } from "@/lib/store-context";

export function Providers({ children }: { children: ReactNode }) {
  // Phantom registers automatically via Solana Wallet Standard in modern browsers;
  // passing an empty array avoids duplicate-adapter registration & HMR reload loops.
  const wallets = useMemo(() => [], []);

  return (
    <ConnectionProvider endpoint={config.rpcUrl} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={wallets}>
        <PollarLayer>
          <StoreProvider>
            <SessionProvider>{children}</SessionProvider>
          </StoreProvider>
        </PollarLayer>
      </WalletProvider>
    </ConnectionProvider>
  );
}
