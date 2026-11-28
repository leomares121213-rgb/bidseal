/**
 * Server-side Pollar session verification (Pollar Server API v3, pinned for SDK 0.12.0).
 *
 * - Authenticates with `x-pollar-api-key: <POLLAR_SECRET_KEY>`.
 * - Calls `POST /v3/tokens/verify` to validate the client's JWT access token statelessly.
 * - Resolves the Google user's Pollar-managed Solana address (falling back to `GET /v3/users`
 *   when the Pollar app is multichain and `wallet` defaults to Stellar).
 */

import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";

export class PollarAuthError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface VerifiedPollarUser {
  userId: string;
  solanaAddress: string;
  email: string | null;
  walletType: string | null;
  authProvider: string | null;
}

type PollarEnvelope<T> = {
  success?: boolean;
  code?: string;
  content?: T;
  message?: string;
};

type VerifyTokenPayload = {
  userId: string;
  applicationId: string;
  expiresAt?: number;
  network: "testnet" | "mainnet";
  wallet: { type: string; address: string } | null;
  profile?: { email?: string | null };
  authProvider?: string | null;
};

type UsersListPayload = {
  items: Array<{
    id: string;
    wallets: Array<{ network: string; public_key: string }>;
  }>;
};

export function isValidSolanaPubkey(value: string | undefined | null): value is string {
  if (!value) return false;
  try {
    return bs58.decode(value).length === 32 && new PublicKey(value).toBase58() === value;
  } catch {
    return false;
  }
}

async function callPollarServer<T>(
  path: string,
  secretKey: string,
  init: RequestInit,
): Promise<{ status: number; body: PollarEnvelope<T> }> {
  const baseUrl = process.env.POLLAR_SERVER_URL?.trim() || "https://server.api.pollar.xyz";
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      "x-pollar-api-key": secretKey,
      ...init.headers,
    },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as PollarEnvelope<T>;
  return { status: res.status, body };
}

const FRIENDLY_ERRORS: Record<string, string> = {
  SDK_AUTH_TOKEN_EXPIRED: "Your Google session expired. Please sign in again.",
  SDK_AUTH_INVALID_TOKEN: "Your Pollar session token is invalid. Please sign in again.",
  SDK_TOKEN_WRONG_APPLICATION: "This session token belongs to a different Pollar application.",
  API_KEY_NOT_FOUND: "Server Pollar secret key was not recognized.",
  API_KEY_EXPIRED: "Server Pollar secret key has expired.",
  API_KEY_TYPE_NOT_ALLOWED: "Server must use POLLAR_SECRET_KEY (sec_...), not a publishable key.",
};

export async function verifyPollarAccessToken(token: string): Promise<VerifiedPollarUser> {
  const secretKey = process.env.POLLAR_SECRET_KEY?.trim() || "";
  if (!secretKey) {
    throw new PollarAuthError(
      503,
      "POLLAR_NOT_CONFIGURED",
      "POLLAR_SECRET_KEY is not configured on this server (running in Interactive Preview Mode).",
    );
  }

  let verified: { status: number; body: PollarEnvelope<VerifyTokenPayload> };
  try {
    verified = await callPollarServer<VerifyTokenPayload>("/v3/tokens/verify", secretKey, {
      method: "POST",
      body: JSON.stringify({ token }),
    });
  } catch {
    throw new PollarAuthError(502, "POLLAR_UNREACHABLE", "Could not reach Pollar authentication server.");
  }

  const content = verified.body.content;
  if (verified.status !== 200 || !verified.body.success || !content?.userId) {
    const code = verified.body.code ?? "SDK_AUTH_INVALID_TOKEN";
    const status = verified.status >= 400 && verified.status < 500 ? verified.status : 401;
    throw new PollarAuthError(status, code, FRIENDLY_ERRORS[code] ?? "Could not verify your Google sign-in.");
  }

  const meta = {
    email: content.profile?.email ?? null,
    walletType: content.wallet?.type ?? null,
    authProvider: content.authProvider ?? null,
  };

  if (isValidSolanaPubkey(content.wallet?.address)) {
    return {
      userId: content.userId,
      solanaAddress: content.wallet.address,
      ...meta,
    };
  }

  // Multichain Pollar app fallback: look up user's SOLANA chain wallet via GET /v3/users
  let users: { status: number; body: PollarEnvelope<UsersListPayload> };
  try {
    users = await callPollarServer<UsersListPayload>(
      `/v3/users?q=${encodeURIComponent(content.userId)}&limit=20`,
      secretKey,
      { method: "GET" },
    );
  } catch {
    throw new PollarAuthError(502, "POLLAR_UNREACHABLE", "Could not query Pollar user wallets.");
  }

  const matchUser = users.body.content?.items?.find((u) => u.id === content.userId);
  const wallets = matchUser?.wallets ?? [];
  const solWallet =
    wallets.find((w) => /sol/i.test(w.network) && isValidSolanaPubkey(w.public_key)) ??
    wallets.find((w) => isValidSolanaPubkey(w.public_key));

  if (!solWallet) {
    throw new PollarAuthError(
      409,
      "NO_SOLANA_WALLET",
      "No Solana wallet found on this Pollar account. Enable Solana in dashboard.pollar.xyz.",
    );
  }

  return {
    userId: content.userId,
    solanaAddress: solWallet.public_key,
    ...meta,
  };
}
