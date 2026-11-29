"use client";

/**
 * React state for the BidSeal SIMULATOR (in-browser, localStorage; nothing is sent to Solana).
 *
 * Engine actions throw `BidSealProgramError` when a rule refuses them. They must never run inside a
 * React state updater: React 19 swallows an error thrown there and rethrows it during the next
 * render, which crashes the page. So every action runs synchronously against `storeRef` (the
 * latest committed state), and only a successful result is committed with `setStore`.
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
import {
  createInitialStore,
  isValidStoreShape,
  runEngineAction,
  type BidSealStore,
  type DemoActor,
  type EngineOutcome,
} from "./engine";

/** v3: audit-log entries no longer carry fake transaction hashes, so older saved state is discarded. */
export const SIMULATOR_STORAGE_KEY = "bidseal_simulator_store_v3";
const LEGACY_STORAGE_KEYS = ["bidseal_local_store_v2"];

type EngineFn<T> = (prev: BidSealStore) => BidSealStore | { store: BidSealStore; value: T };

interface StoreContextValue {
  store: BidSealStore;
  /** False until saved simulator state has been read from localStorage (avoid "not found" flashes). */
  hydrated: boolean;
  activeActor: DemoActor;
  setActiveActorId: (id: string) => void;
  /**
   * Runs an engine action and commits its result. Never throws: a refused action returns
   * `{ ok: false, error }` and leaves the state unchanged, so callers can show `error` inline and
   * skip their own side effects (downloads, navigation, form resets).
   */
  runAction: <T = undefined>(fn: EngineFn<T>) => EngineOutcome<T>;
  /**
   * Low-level update for functions that cannot fail. Runs synchronously; if `fn` throws, the error
   * reaches the caller (inside its event handler) and the state is unchanged. Prefer `runAction`.
   */
  updateStore: (fn: (prev: BidSealStore) => BidSealStore) => BidSealStore;
  resetDemo: () => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<BidSealStore>(() => createInitialStore());
  const storeRef = useRef(store);
  const [activeActorId, setActiveActorId] = useState<string>("issuer");
  const [hydrated, setHydrated] = useState(false);

  const commit = useCallback((next: BidSealStore) => {
    storeRef.current = next;
    setStore(next);
  }, []);

  useEffect(() => {
    try {
      for (const key of LEGACY_STORAGE_KEYS) window.localStorage.removeItem(key);
      const saved = window.localStorage.getItem(SIMULATOR_STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (isValidStoreShape(parsed)) {
          // One-time restore of the saved simulator after mount, so the server render and the
          // hydration render match (localStorage does not exist on the server).
          // eslint-disable-next-line react-hooks/set-state-in-effect
          commit(parsed);
        } else {
          window.localStorage.removeItem(SIMULATOR_STORAGE_KEY);
        }
      }
    } catch {
      // Corrupt or blocked localStorage: keep the clean initial simulator state.
    } finally {
      setHydrated(true);
    }
  }, [commit]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(SIMULATOR_STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Ignore quota or privacy-mode errors; the simulator still works for this tab.
    }
  }, [store, hydrated]);

  const runAction = useCallback(
    <T,>(fn: EngineFn<T>): EngineOutcome<T> => {
      const outcome = runEngineAction<T>(storeRef.current, fn);
      if (outcome.ok) commit(outcome.store);
      return outcome;
    },
    [commit],
  );

  const updateStore = useCallback(
    (fn: (prev: BidSealStore) => BidSealStore) => {
      const next = fn(storeRef.current);
      commit(next);
      return next;
    },
    [commit],
  );

  const resetDemo = useCallback(() => {
    commit(createInitialStore());
    try {
      window.localStorage.removeItem(SIMULATOR_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, [commit]);

  const activeActor = useMemo(
    () => store.actors.find((a) => a.id === activeActorId) ?? store.actors[0],
    [store.actors, activeActorId],
  );

  const value = useMemo<StoreContextValue>(
    () => ({ store, hydrated, activeActor, setActiveActorId, runAction, updateStore, resetDemo }),
    [store, hydrated, activeActor, runAction, updateStore, resetDemo],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useBidSeal() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useBidSeal must be used inside StoreProvider");
  return ctx;
}
