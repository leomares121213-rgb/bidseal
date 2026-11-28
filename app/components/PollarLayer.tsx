"use client";

/**
 * Pollar SDK client layer (`@pollar/react` + `@pollar/core`, 0.12.0 installed). PREVIEW ONLY.
 *
 * Provides:
 * - Google sign-in (`login({ provider: "google" })`) when a publishable key is configured
 * - Access-token refresh (`getAuthState()` + `refresh()`) for server verification
 * - SSR/hydration safety (`PollarClient` is only instantiated in the browser)
 *
 * Bond payments are DISABLED: BidSeal's Google flow is a preview whose tenders live in the
 * in-browser simulator, so a payment would send real devnet USDC to a bond box that nothing can
 * sweep or refund (review finding A1). `sendUsdcBond` therefore never calls Pollar's `sendPayment`.
 */

import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { PollarProvider, usePollar } from "@pollar/react";
import type { PollarClient, SubmitOutcome } from "@pollar/core";
import { PublicKey } from "@solana/web3.js";
import { config, pollarConfigured } from "@/lib/config";

/**
 * Hard gate for review finding A1: no Pollar `sendPayment` of USDC to bond boxes. There is no code
 * path that sends a payment; this flag documents the decision for anyone re-enabling it later
 * (only after the program sweeps and refunds bond boxes on-chain).
 */
export const POLLAR_BOND_PAYMENTS_ENABLED = false;

const BOND_PAYMENTS_DISABLED: SubmitOutcome = {
  status: "error",
  code: "BOND_PAYMENTS_DISABLED",
  message:
    "Bond payments are disabled: Google sign-in is a preview in BidSeal and its tenders run in the simulator, so no USDC is sent.",
};

export interface PollarBridgeApi {
  configured: boolean;
  isAuthenticated: boolean;
  verified: boolean;
  solanaAddress: string | null;
  email: string | null;
  loginWithGoogle: () => void;
  logout: () => void;
  getAccessToken: () => Promise<string | null>;
  /** Always resolves to a `BOND_PAYMENTS_DISABLED` error outcome (see POLLAR_BOND_PAYMENTS_ENABLED). */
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
  sendUsdcBond: async () => BOND_PAYMENTS_DISABLED,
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
  const { isAuthenticated, verified, wallets, login, logout, getClient } = usePollar();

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
      // Never calls Pollar's sendPayment while POLLAR_BOND_PAYMENTS_ENABLED is false (see header).
      sendUsdcBond: async () => BOND_PAYMENTS_DISABLED,
    }),
    [isAuthenticated, verified, solanaAddress, email, login, logout, getClient],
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
