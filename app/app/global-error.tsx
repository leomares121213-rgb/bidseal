"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";
import { clearBidSealBrowserState } from "@/components/ErrorRecovery";

/**
 * Last-resort error UI. It replaces the root layout, so it renders its own <html>/<body> and uses
 * inline styles (global CSS is not loaded here).
 */
export default function GlobalError({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const message = error instanceof Error ? error.message : String(error);
  const tryAgain = retry ?? reset;

  const button = {
    padding: "10px 16px",
    borderRadius: "12px",
    fontSize: "14px",
    fontWeight: 600,
    cursor: "pointer",
  } as const;

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#f8fafc",
          color: "#0b1120",
          fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
        }}
      >
        <title>BidSeal: something went wrong</title>
        <main
          role="alert"
          style={{
            maxWidth: "520px",
            margin: "16px",
            padding: "32px",
            borderRadius: "24px",
            border: "1px solid #fecaca",
            background: "#ffffff",
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: "20px", margin: 0 }}>BidSeal hit an unexpected error</h1>
          <p style={{ fontSize: "14px", color: "#475569", lineHeight: 1.5 }}>
            Nothing was sent anywhere. If this happened in the simulator, resetting its saved browser data usually fixes
            it.
          </p>
          {message && (
            <p
              style={{
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                fontSize: "11px",
                color: "#475569",
                background: "#f8fafc",
                borderRadius: "12px",
                padding: "8px 12px",
                wordBreak: "break-word",
              }}
            >
              {message}
            </p>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "center", marginTop: "20px" }}>
            {tryAgain && (
              <button
                type="button"
                onClick={() => tryAgain()}
                style={{ ...button, background: "#0b1120", color: "#ffffff", border: "none" }}
              >
                Try again
              </button>
            )}
            <button
              type="button"
              onClick={clearBidSealBrowserState}
              style={{ ...button, background: "#ffffff", color: "#0b1120", border: "1px solid #e2e8f0" }}
            >
              Reset simulator data
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
