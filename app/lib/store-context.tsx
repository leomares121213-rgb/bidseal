"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createInitialStore, type BidSealStore, type DemoActor } from "./engine";

const STORAGE_KEY = "bidseal_local_store_v2";

interface StoreContextValue {
  store: BidSealStore;
  activeActor: DemoActor;
  setActiveActorId: (id: string) => void;
  updateStore: (fn: (prev: BidSealStore) => BidSealStore) => void;
  resetDemo: () => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<BidSealStore>(() => createInitialStore());
  const [activeActorId, setActiveActorId] = useState<string>("issuer");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as BidSealStore;
        if (parsed && Array.isArray(parsed.tenders) && Array.isArray(parsed.actors)) {
          setStore(parsed);
        }
      }
    } catch {
      // Ignore corrupt localStorage and use clean initial state
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Ignore storage quota errors
    }
  }, [store, hydrated]);

  const updateStore = useCallback((fn: (prev: BidSealStore) => BidSealStore) => {
    setStore((prev) => fn(prev));
  }, []);

  const resetDemo = useCallback(() => {
    const fresh = createInitialStore();
    setStore(fresh);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const activeActor = useMemo(
    () => store.actors.find((a) => a.id === activeActorId) ?? store.actors[0],
    [store.actors, activeActorId],
  );

  const value = useMemo(
    () => ({ store, activeActor, setActiveActorId, updateStore, resetDemo }),
    [store, activeActor, updateStore, resetDemo],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useBidSeal() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useBidSeal must be used inside StoreProvider");
  return ctx;
}
