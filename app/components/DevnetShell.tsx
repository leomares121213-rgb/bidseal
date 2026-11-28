"use client";

import type { ReactNode } from "react";
import { DevnetProvider } from "./DevnetProvider";
import { DevnetTxToasts } from "./DevnetTxPanel";
import { DevnetWalletBar } from "./DevnetWalletBar";

/** Frame for every /devnet page: live-network banner, wallet bar and transaction statuses. */
export function DevnetShell({ children }: { children: ReactNode }) {
  return (
    <DevnetProvider>
      <div className="space-y-6">
        <DevnetWalletBar />
        {children}
      </div>
      <DevnetTxToasts />
    </DevnetProvider>
  );
}
