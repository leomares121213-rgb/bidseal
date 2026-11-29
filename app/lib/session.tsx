"use client";

/**
 * Sign-in state for BidSeal.
 *
 * - Google (Pollar) is a PREVIEW: it gives you a simulator account. With Pollar keys configured it
 *   uses your real Pollar address, but bids still run in the simulator and no USDC is ever sent.
 * - Phantom: the connected address is used as your simulator identity here; the live devnet flow
 *   (/devnet) asks Phantom to sign real transactions.
 * - Personas: the simulator's seeded issuer, auditor and suppliers.
 *
 * One one-way sync effect maps the active source to the simulator's active actor (no ping-pong).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { usePollarBridge, type PollarBridgeApi } from "@/components/PollarLayer";
import { pollarConfigured } from "./config";
import { claimTestUsdcAction, ensureUserActorAction, seededPubkey, type DemoActor } from "./engine";
import { useBidSeal } from "./store-context";

export type AuthMethod = "pollar" | "phantom" | "persona";

export interface AuthSession {
  isLoggedIn: boolean;
  method: AuthMethod;
  address: string;
  email: string | null;
  displayName: string;
  org: string;
  role: DemoActor["role"];
}

interface StoredLocalAuth {
  method: AuthMethod;
  address: string;
  email: string | null;
  displayName: string;
  org: string;
  role: DemoActor["role"];
  personaId?: string;
}

const LOCAL_AUTH_KEY = "bidseal_auth_session_v2";
const PHANTOM_NAME = "Phantom" as WalletName<"Phantom">;

interface SessionContextValue {
  auth: AuthSession | null;
  pollar: PollarBridgeApi;
  pollarLiveConfigured: boolean;
  phantomInstalled: boolean;
  walletConnecting: boolean;
  loginModalOpen: boolean;
  openLoginModal: () => void;
  closeLoginModal: () => void;
  startGoogleSignIn: (previewProfile?: {
    email: string;
    name: string;
    org: string;
    role: DemoActor["role"];
  }) => void;
  startPhantomConnect: () => void;
  selectJudgePersona: (actorId: string) => void;
  claimTestUsdc: (amount?: number) => void;
  signOut: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const pollar = usePollarBridge();
  const { wallets, wallet, select, connect, disconnect, publicKey, connected, connecting } = useWallet();
  const { store, activeActor, setActiveActorId, updateStore } = useBidSeal();

  const [localAuth, setLocalAuth] = useState<StoredLocalAuth | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const wantsPhantom = useRef(false);
  const lastSyncedSignature = useRef<string>("");

  const phantomWallet = wallets.find((w) => w.adapter.name === "Phantom");
  const phantomInstalled =
    phantomWallet?.readyState === WalletReadyState.Installed ||
    phantomWallet?.readyState === WalletReadyState.Loadable;

  // Hydrate persisted session once on mount
  useEffect(() => {
    try {
      // Clean up legacy v1 key that could clash with auto-connected wallets
      window.localStorage.removeItem("bidseal_auth_session_v1");
      const saved = window.localStorage.getItem(LOCAL_AUTH_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as StoredLocalAuth;
        if (parsed && parsed.address) {
          // One-time restore from browser storage after mount, so the server render and the
          // hydration render match (localStorage does not exist on the server).
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setLocalAuth(parsed);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const persistLocalAuth = useCallback((next: StoredLocalAuth | null) => {
    setLocalAuth(next);
    try {
      if (next) window.localStorage.setItem(LOCAL_AUTH_KEY, JSON.stringify(next));
      else window.localStorage.removeItem(LOCAL_AUTH_KEY);
    } catch {
      // ignore
    }
  }, []);

  // Connect Phantom only when explicitly requested by user click
  useEffect(() => {
    if (wantsPhantom.current && wallet?.adapter.name === "Phantom" && !connected && !connecting) {
      wantsPhantom.current = false;
      connect().catch(() => {});
    }
  }, [wallet, connected, connecting, connect]);

  // Single unified one-way sync from active auth source -> Store actor & activeActorId (never loops!)
  const phantomAddress = connected && publicKey ? publicKey.toBase58() : null;

  useEffect(() => {
    // Priority 1: Live Pollar Google OAuth
    if (pollar.isAuthenticated && pollar.solanaAddress) {
      const addr = pollar.solanaAddress;
      const sig = `pollar:${addr}:${pollar.email ?? ""}`;
      if (lastSyncedSignature.current !== sig) {
        lastSyncedSignature.current = sig;
        const email = pollar.email ?? "google-user@pollar.xyz";
        const handle = email.split("@")[0] || "Google supplier";
        const displayName = handle.charAt(0).toUpperCase() + handle.slice(1);
        const actorId = `pollar-${addr.slice(0, 8)}`;
        updateStore((prev) =>
          ensureUserActorAction(prev, {
            pubkey: addr,
            name: displayName,
            org: `${email.split("@")[1] || "Google"} · Google sign-in via Pollar (preview)`,
            role: "vendor",
            email,
            authKind: "pollar",
          }),
        );
        setActiveActorId(actorId);
        setLoginModalOpen(false);
      }
      return;
    }

    // Priority 2: Explicit local persona or preview login (takes precedence over passive extension state)
    if (localAuth) {
      const sig = `local:${localAuth.method}:${localAuth.personaId ?? localAuth.address}`;
      if (lastSyncedSignature.current !== sig) {
        lastSyncedSignature.current = sig;
        if (localAuth.personaId) {
          setActiveActorId(localAuth.personaId);
        } else {
          const existing = store.actors.find((a) => a.pubkey === localAuth.address);
          setActiveActorId(existing ? existing.id : `${localAuth.method}-${localAuth.address.slice(0, 8)}`);
        }
      }
      return;
    }

    // Priority 3: Connected Phantom wallet
    if (phantomAddress) {
      const sig = `phantom:${phantomAddress}`;
      if (lastSyncedSignature.current !== sig) {
        lastSyncedSignature.current = sig;
        const actorId = `phantom-${phantomAddress.slice(0, 8)}`;
        updateStore((prev) =>
          ensureUserActorAction(prev, {
            pubkey: phantomAddress,
            name: `Phantom (${phantomAddress.slice(0, 4)}…${phantomAddress.slice(-4)})`,
            org: "Your Phantom address (simulator identity)",
            role: "vendor",
            authKind: "phantom",
          }),
        );
        setActiveActorId(actorId);
        setLoginModalOpen(false);
      }
    }
  }, [
    pollar.isAuthenticated,
    pollar.solanaAddress,
    pollar.email,
    localAuth,
    phantomAddress,
    store.actors,
    updateStore,
    setActiveActorId,
  ]);

  const startGoogleSignIn = useCallback(
    (previewProfile?: { email: string; name: string; org: string; role: DemoActor["role"] }) => {
      if (pollarConfigured && pollar.configured && !previewProfile) {
        pollar.loginWithGoogle();
        return;
      }
      const email = (previewProfile?.email || "bids@aurora-systems.io").trim().toLowerCase();
      const name = (previewProfile?.name || "Aurora Systems Ltd.").trim();
      const org = (previewProfile?.org || "Google sign-in preview (simulator account)").trim();
      const role = previewProfile?.role ?? "vendor";
      const address = seededPubkey(`pollar-google:${email}`);

      updateStore((prev) =>
        ensureUserActorAction(prev, {
          pubkey: address,
          name,
          org,
          role,
          email,
          authKind: "pollar",
        }),
      );
      persistLocalAuth({
        method: "pollar",
        address,
        email,
        displayName: name,
        org,
        role,
      });
      setLoginModalOpen(false);
    },
    [pollar, updateStore, persistLocalAuth],
  );

  const startPhantomConnect = useCallback(() => {
    if (phantomInstalled && phantomWallet) {
      persistLocalAuth(null);
      wantsPhantom.current = true;
      if (wallet?.adapter.name === "Phantom") {
        wantsPhantom.current = false;
        connect().catch(() => {});
      } else {
        select(PHANTOM_NAME);
      }
      return;
    }
    // Phantom is not installed: fall back to a clearly labelled simulator wallet (no real keys).
    const address = seededPubkey("phantom-preview-wallet");
    const name = `Simulator wallet (${address.slice(0, 4)}…${address.slice(-4)})`;
    const org = "Phantom not detected: simulator-only account";
    updateStore((prev) =>
      ensureUserActorAction(prev, {
        pubkey: address,
        name,
        org,
        role: "vendor",
        authKind: "phantom",
      }),
    );
    persistLocalAuth({
      method: "persona",
      address,
      email: null,
      displayName: name,
      org,
      role: "vendor",
    });
    setLoginModalOpen(false);
  }, [phantomInstalled, phantomWallet, wallet, connect, select, updateStore, persistLocalAuth]);

  const selectJudgePersona = useCallback(
    (actorId: string) => {
      const actor = store.actors.find((a) => a.id === actorId);
      if (!actor) return;
      setActiveActorId(actor.id);
      persistLocalAuth({
        method: "persona",
        address: actor.pubkey,
        email: actor.email ?? null,
        displayName: actor.name,
        org: actor.org,
        role: actor.role,
        personaId: actor.id,
      });
      setLoginModalOpen(false);
    },
    [store.actors, setActiveActorId, persistLocalAuth],
  );

  const signOut = useCallback(() => {
    lastSyncedSignature.current = "";
    if (pollar.isAuthenticated) pollar.logout();
    if (connected) void disconnect();
    persistLocalAuth(null);
    setActiveActorId("observer");
  }, [pollar, connected, disconnect, persistLocalAuth, setActiveActorId]);

  const auth = useMemo<AuthSession | null>(() => {
    if (pollar.isAuthenticated && pollar.solanaAddress) {
      const email = pollar.email ?? "google-user@pollar.xyz";
      return {
        isLoggedIn: true,
        method: "pollar",
        address: pollar.solanaAddress,
        email,
        displayName: activeActor.pubkey === pollar.solanaAddress ? activeActor.name : email,
        org: "Google sign-in via Pollar (preview)",
        role: activeActor.pubkey === pollar.solanaAddress ? activeActor.role : "vendor",
      };
    }
    if (localAuth) {
      return {
        isLoggedIn: true,
        method: localAuth.method,
        address: localAuth.address,
        email: localAuth.email,
        displayName: localAuth.displayName,
        org: localAuth.org,
        role: localAuth.role,
      };
    }
    if (phantomAddress) {
      return {
        isLoggedIn: true,
        method: "phantom",
        address: phantomAddress,
        email: null,
        displayName: `Phantom (${phantomAddress.slice(0, 4)}…${phantomAddress.slice(-4)})`,
        org: "Your Phantom address (simulator identity)",
        role: "vendor",
      };
    }
    return null;
  }, [pollar.isAuthenticated, pollar.solanaAddress, pollar.email, localAuth, phantomAddress, activeActor]);

  const claimTestUsdc = useCallback(
    (amount = 1_500) => {
      const targetKey = auth?.address ?? activeActor.pubkey;
      updateStore((prev) => claimTestUsdcAction(prev, { pubkey: targetKey, amount }));
    },
    [auth?.address, activeActor.pubkey, updateStore],
  );

  const value = useMemo<SessionContextValue>(
    () => ({
      auth,
      pollar,
      pollarLiveConfigured: pollarConfigured,
      phantomInstalled,
      walletConnecting: connecting,
      loginModalOpen,
      openLoginModal: () => setLoginModalOpen(true),
      closeLoginModal: () => setLoginModalOpen(false),
      startGoogleSignIn,
      startPhantomConnect,
      selectJudgePersona,
      claimTestUsdc,
      signOut,
    }),
    [
      auth,
      pollar,
      phantomInstalled,
      connecting,
      loginModalOpen,
      startGoogleSignIn,
      startPhantomConnect,
      selectJudgePersona,
      claimTestUsdc,
      signOut,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useAuthSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useAuthSession must be used inside Providers");
  return ctx;
}
