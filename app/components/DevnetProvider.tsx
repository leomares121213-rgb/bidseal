"use client";

/**
 * Live devnet context for /devnet pages: our own devnet Connection, cluster and program
 * checks, the cluster clock, the wallet (Phantom via @solana/wallet-adapter, using the
 * app-wide WalletProvider), and a transaction runner that records each action's status.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { Connection, type PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { fetchProgramStatus } from "@/lib/devnet/accounts";
import { clockOffsetSec, fetchChainUnixTime } from "@/lib/devnet/clock";
import { DEVNET_GENESIS_HASH, DEVNET_RPC_URL, PHANTOM_DOWNLOAD_URL } from "@/lib/devnet/config";
import { decodeDevnetError, type DevnetErrorInfo } from "@/lib/devnet/errors";
import { DevnetTxError, sendDevnetTransaction, waitForConfirmation, type TxStage } from "@/lib/devnet/tx";

export type CheckStatus = "checking" | "ok" | "bad" | "error";

export interface DevnetActionEntry {
  id: string;
  label: string;
  stage: TxStage;
  signature?: string;
  error?: DevnetErrorInfo;
  startedAt: number;
}

export interface RunActionParams {
  label: string;
  /** IDL name of the main instruction (for error wording). */
  instructionName: string;
  build: () => TransactionInstruction[] | Promise<TransactionInstruction[]>;
  onConfirmed?: (signature: string) => void;
}

export interface DetectedWallet {
  name: string;
  icon: string;
  installed: boolean;
}

interface DevnetContextValue {
  connection: Connection;
  rpcUrl: string;
  cluster: { status: CheckStatus; detail?: string };
  program: { status: CheckStatus; detail?: string };
  clockOffsetSec: number;
  clockSynced: boolean;
  publicKey: PublicKey | null;
  address: string | null;
  connected: boolean;
  connecting: boolean;
  walletName: string | null;
  canSign: boolean;
  detectedWallets: DetectedWallet[];
  phantomInstalled: boolean;
  connectWallet: (name?: string) => void;
  disconnectWallet: () => void;
  walletError: string | null;
  balanceLamports: number | null;
  refreshBalance: () => void;
  requestAirdrop: () => Promise<string>;
  actions: DevnetActionEntry[];
  runAction: (params: RunActionParams) => Promise<string | null>;
  dismissAction: (id: string) => void;
  /** Increments after every confirmed action so pages can refetch. */
  chainVersion: number;
}

const DevnetContext = createContext<DevnetContextValue | null>(null);

export function useDevnet(): DevnetContextValue {
  const ctx = useContext(DevnetContext);
  if (!ctx) throw new Error("useDevnet must be used inside <DevnetProvider>");
  return ctx;
}

// ---------- a ticking clock that is null on the server (no hydration mismatch) ----------

function subscribeSecond(callback: () => void) {
  const id = window.setInterval(callback, 1000);
  return () => window.clearInterval(id);
}
const getSecond = () => Math.floor(Date.now() / 1000);
const getServerSecond = () => null;

/** Estimated cluster unix time (seconds), ticking every second; null before hydration. */
export function useChainNow(): number | null {
  const { clockOffsetSec: offset } = useDevnet();
  const local = useSyncExternalStore<number | null>(subscribeSecond, getSecond, getServerSecond);
  return local === null ? null : local + offset;
}

const PHANTOM = "Phantom";

// Action statuses live outside React so they survive navigation between devnet pages.
type Listener = () => void;
let actionEntries: DevnetActionEntry[] = [];
const actionListeners = new Set<Listener>();
const EMPTY_ACTIONS: DevnetActionEntry[] = [];

function emitActions(next: DevnetActionEntry[]) {
  actionEntries = next;
  actionListeners.forEach((listener) => listener());
}

const actionStore = {
  subscribe(listener: Listener) {
    actionListeners.add(listener);
    return () => {
      actionListeners.delete(listener);
    };
  },
  get: () => actionEntries,
  getServer: () => EMPTY_ACTIONS,
  add(entry: DevnetActionEntry) {
    emitActions([entry, ...actionEntries].slice(0, 8));
  },
  update(id: string, patch: Partial<DevnetActionEntry>) {
    emitActions(actionEntries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
  },
  remove(id: string) {
    emitActions(actionEntries.filter((entry) => entry.id !== id));
  },
};

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function DevnetProvider({ children }: { children: ReactNode }) {
  const connection = useMemo(() => new Connection(DEVNET_RPC_URL, { commitment: "confirmed" }), []);
  const {
    wallets,
    wallet,
    select,
    connect,
    disconnect,
    publicKey,
    connected,
    connecting,
    signTransaction,
    sendTransaction,
  } = useWallet();

  const [cluster, setCluster] = useState<{ status: CheckStatus; detail?: string }>({ status: "checking" });
  const [program, setProgram] = useState<{ status: CheckStatus; detail?: string }>({ status: "checking" });
  const [offset, setOffset] = useState(0);
  const [clockSynced, setClockSynced] = useState(false);
  const [balanceLamports, setBalanceLamports] = useState<number | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const actions = useSyncExternalStore(actionStore.subscribe, actionStore.get, actionStore.getServer);
  const [chainVersion, setChainVersion] = useState(0);
  const pendingConnect = useRef<string | null>(null);

  // Cluster (genesis hash), program deployment and cluster clock.
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const genesis = await connection.getGenesisHash();
        if (cancelled) return;
        setCluster(
          genesis === DEVNET_GENESIS_HASH
            ? { status: "ok" }
            : { status: "bad", detail: `The RPC ${DEVNET_RPC_URL} is not Solana devnet (genesis ${genesis.slice(0, 8)}…).` },
        );
      } catch (err) {
        if (!cancelled) setCluster({ status: "error", detail: decodeDevnetError(err).detail });
      }
      try {
        const status = await fetchProgramStatus(connection);
        if (cancelled) return;
        setProgram(
          status.executable
            ? { status: "ok" }
            : { status: "bad", detail: "The BidSeal program is not deployed on devnet yet." },
        );
      } catch (err) {
        if (!cancelled) setProgram({ status: "error", detail: decodeDevnetError(err).detail });
      }
    };
    const syncClock = async () => {
      const chainUnix = await fetchChainUnixTime(connection);
      if (cancelled || chainUnix === null) return;
      setOffset(clockOffsetSec(chainUnix));
      setClockSynced(true);
    };
    void check();
    void syncClock();
    const id = window.setInterval(() => void syncClock(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [connection]);

  // Wallet balance.
  const address = connected && publicKey ? publicKey.toBase58() : null;
  const refreshBalance = useCallback(() => {
    if (!publicKey || !connected) return;
    connection
      .getBalance(publicKey, "confirmed")
      .then(setBalanceLamports)
      .catch(() => setBalanceLamports(null));
  }, [connection, publicKey, connected]);

  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    const key = publicKey;
    const load = async () => {
      if (!key) return;
      try {
        const lamports = await connection.getBalance(key, "confirmed");
        if (!cancelled) setBalanceLamports(lamports);
      } catch {
        if (!cancelled) setBalanceLamports(null);
      }
    };
    void load();
    const id = window.setInterval(() => void load(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [address, connection, publicKey]);

  // Wallet detection and connection (select first, then connect once the adapter is selected).
  const detectedWallets = useMemo<DetectedWallet[]>(
    () =>
      wallets
        .filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable)
        .map((w) => ({ name: w.adapter.name, icon: w.adapter.icon, installed: true }))
        .sort((a, b) => (a.name === PHANTOM ? -1 : b.name === PHANTOM ? 1 : a.name.localeCompare(b.name))),
    [wallets],
  );
  const phantomInstalled = detectedWallets.some((w) => w.name === PHANTOM);

  const doConnect = useCallback(() => {
    connect().catch((err: unknown) => {
      setWalletError(decodeDevnetError(err).detail);
    });
  }, [connect]);

  useEffect(() => {
    if (!pendingConnect.current || !wallet || wallet.adapter.name !== pendingConnect.current) return;
    if (connected || connecting) return;
    pendingConnect.current = null;
    doConnect();
  }, [wallet, connected, connecting, doConnect]);

  const connectWallet = useCallback(
    (name: string = PHANTOM) => {
      setWalletError(null);
      const target = wallets.find((w) => w.adapter.name === name);
      const ready =
        target && (target.readyState === WalletReadyState.Installed || target.readyState === WalletReadyState.Loadable);
      if (!ready) {
        if (name === PHANTOM) window.open(PHANTOM_DOWNLOAD_URL, "_blank", "noopener,noreferrer");
        else setWalletError(`${name} is not available in this browser.`);
        return;
      }
      if (wallet?.adapter.name === name) {
        doConnect();
        return;
      }
      pendingConnect.current = name;
      select(name as WalletName);
    },
    [wallets, wallet, select, doConnect],
  );

  const disconnectWallet = useCallback(() => {
    setWalletError(null);
    setBalanceLamports(null);
    disconnect().catch(() => {});
  }, [disconnect]);

  const requestAirdrop = useCallback(async () => {
    if (!publicKey) throw new Error("Connect a wallet first.");
    const signature = await connection.requestAirdrop(publicKey, 500_000_000);
    const result = await waitForConfirmation(connection, signature, { timeoutMs: 60_000 });
    if (result.err) throw new Error("The airdrop transaction failed.");
    refreshBalance();
    return signature;
  }, [connection, publicKey, refreshBalance]);

  // Transaction runner with a visible status per action.
  const updateAction = useCallback((id: string, patch: Partial<DevnetActionEntry>) => actionStore.update(id, patch), []);

  const dismissAction = useCallback((id: string) => actionStore.remove(id), []);

  const runAction = useCallback(
    async ({ label, instructionName, build, onConfirmed }: RunActionParams): Promise<string | null> => {
      const id = newId();
      actionStore.add({ id, label, stage: "simulating", startedAt: Date.now() });
      if (!publicKey || !connected) {
        updateAction(id, {
          stage: "failed",
          error: { kind: "wallet", title: "Wallet not connected", detail: "Connect Phantom (set to devnet) first." },
        });
        return null;
      }
      try {
        const instructions = await build();
        const { signature } = await sendDevnetTransaction({
          connection,
          signer: {
            publicKey,
            signTransaction: signTransaction
              ? (tx) => signTransaction(tx)
              : undefined,
            sendTransaction: signTransaction ? undefined : (tx, conn, opts) => sendTransaction(tx, conn, opts),
          },
          instructions,
          instructionName,
          onStage: (stage, detail) =>
            updateAction(id, detail?.signature ? { stage, signature: detail.signature } : { stage }),
        });
        updateAction(id, { stage: "confirmed", signature });
        setChainVersion((v) => v + 1);
        refreshBalance();
        onConfirmed?.(signature);
        return signature;
      } catch (err) {
        const failure =
          err instanceof DevnetTxError
            ? err
            : new DevnetTxError(decodeDevnetError(err, { instruction: instructionName }), "failed");
        updateAction(id, { stage: "failed", signature: failure.signature, error: failure.info });
        if (failure.signature) setChainVersion((v) => v + 1);
        return null;
      }
    },
    [connection, publicKey, connected, signTransaction, sendTransaction, updateAction, refreshBalance],
  );

  const value = useMemo<DevnetContextValue>(
    () => ({
      connection,
      rpcUrl: DEVNET_RPC_URL,
      cluster,
      program,
      clockOffsetSec: offset,
      clockSynced,
      publicKey: connected ? publicKey : null,
      address,
      connected,
      connecting,
      walletName: wallet?.adapter.name ?? null,
      canSign: Boolean(connected && publicKey && (signTransaction || sendTransaction)),
      detectedWallets,
      phantomInstalled,
      connectWallet,
      disconnectWallet,
      walletError,
      balanceLamports: address ? balanceLamports : null,
      refreshBalance,
      requestAirdrop,
      actions,
      runAction,
      dismissAction,
      chainVersion,
    }),
    [
      connection,
      cluster,
      program,
      offset,
      clockSynced,
      connected,
      publicKey,
      address,
      connecting,
      wallet,
      signTransaction,
      sendTransaction,
      detectedWallets,
      phantomInstalled,
      connectWallet,
      disconnectWallet,
      walletError,
      balanceLamports,
      refreshBalance,
      requestAirdrop,
      actions,
      runAction,
      dismissAction,
      chainVersion,
    ],
  );

  return <DevnetContext.Provider value={value}>{children}</DevnetContext.Provider>;
}
