"use client";

/**
 * Pollar SDK 0.12.0 client layer (`@pollar/react` + `@pollar/core`).
 *
 * Provides:
 * - Google Sign-In (`login({ provider: "google" })`) -> zero-seed-phrase embedded Solana wallet
 * - Gasless SPL USDC transfers (`sendPayment({ chain: "SOLANA", destination, amount, mint })`)
 * - Automatic JWT access-token refresh (`getAuthState()` + `refresh()`) for server verification
 * - Graceful SSR/hydration safety (`PollarClient` is only instantiated in the browser)
 */

import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { PollarProvider, usePollar } from "@pollar/react";
import type { PollarClient, SubmitOutcome } from "@pollar/core";
import { PublicKey } from "@solana/web3.js";
import { config, pollarConfigured } from "@/lib/config";

export interface PollarBridgeApi {
  configured: boolean;
  isAuthenticated: boolean;
  verified: boolean;
  solanaAddress: string | null;
  email: string | null;
  loginWithGoogle: () => void;
  logout: () => void;
  getAccessToken: () => Promise<string | null>;
  sendUsdcBond: (destination: string, amountBaseUnits: bigint, mint?: string) => Promise<SubmitOutcome>;
}

const DISABLED_API: PollarBridgeApi = {
  configured: false,
  isAuthenticated: false,
  verified: false,
  solanaAddress: null,
  email: null,
  loginWithGoogle: () => {},
  logout: () => {},
  getAccessToken: async () => null,
  sendUsdcBond: async () => ({
    status: "error",
    code: "POLLAR_NOT_CONFIGURED",
    message: "Pollar publishable key is not configured.",
  }),
};

const PollarBridgeContext = createContext<PollarBridgeApi>(DISABLED_API);

export function usePollarBridge(): PollarBridgeApi {
  return useContext(PollarBridgeContext);
}

function isSolanaBase58(address: string): boolean {
  try {
    return new PublicKey(address).toBase58() === address;
  } catch {
    return false;
  }
}

async function readFreshAccessToken(client: PollarClient): Promise<string | null> {
  const getToken = () => {
    const state = client.getAuthState();
    return state.step === "authenticated" ? state.session.token : null;
  };
  let token = getToken();
  if (!token) return null;
  const expiresMs = token.expiresAt > 1e12 ? token.expiresAt : token.expiresAt * 1000;
  if (expiresMs - Date.now() < 60_000) {
    try {
      await client.refresh();
    } catch {
      // Server verification will return 401 if refresh failed
    }
    token = getToken();
  }
  return token?.accessToken ?? null;
}

function ActivePollarBridge({ children }: { children: ReactNode }) {
  const { isAuthenticated, verified, wallets, login, logout, sendPayment, getClient } = usePollar();

  const solanaAddress =
    wallets.find((w) => w.chain === "SOLANA")?.address ??
    wallets.find((w) => !w.chain && isSolanaBase58(w.address))?.address ??
    null;

  const email = useMemo(
    () => (isAuthenticated ? (getClient().getUserProfile()?.mail ?? null) : null),
    [isAuthenticated, getClient],
  );

  const api = useMemo<PollarBridgeApi>(
    () => ({
      configured: true,
      isAuthenticated,
      verified,
      solanaAddress,
      email,
      loginWithGoogle: () => login({ provider: "google" }),
      logout: () => {
        void logout();
      },
      getAccessToken: () => readFreshAccessToken(getClient()),
      sendUsdcBond: (destination, amountBaseUnits, mint = config.usdcMint) =>
        sendPayment({
          chain: "SOLANA",
          destination,
          amount: amountBaseUnits.toString(),
          mint,
        }),
    }),
    [isAuthenticated, verified, solanaAddress, email, login, logout, sendPayment, getClient],
  );

  return <PollarBridgeContext.Provider value={api}>{children}</PollarBridgeContext.Provider>;
}

const PRE_HYDRATION_API: PollarBridgeApi = { ...DISABLED_API, configured: true };
const noopSubscribe = () => () => {};

function useHydratedClient(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

export function PollarLayer({ children }: { children: ReactNode }) {
  const isClient = useHydratedClient();
  if (!pollarConfigured) return <>{children}</>;
  if (!isClient) {
    return <PollarBridgeContext.Provider value={PRE_HYDRATION_API}>{children}</PollarBridgeContext.Provider>;
  }
  return (
    <PollarProvider client={{ apiKey: config.pollarPublishableKey }}>
      <ActivePollarBridge>{children}</ActivePollarBridge>
    </PollarProvider>
  );
}
