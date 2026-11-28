import { ImageResponse } from "next/og";

export const alt = "BidSeal — Tamper-Proof Sealed Procurement & Vickrey Auctions on Solana";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "linear-gradient(135deg, #090D16 0%, #06382C 58%, #0B1120 100%)",
          color: "#F8FAFC",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "16px",
                background: "#10B981",
                color: "#090D16",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "28px",
                fontWeight: 800,
              }}
            >
              B
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "34px", fontWeight: 800, letterSpacing: "-0.02em" }}>BidSeal</span>
              <span style={{ fontSize: "16px", color: "#6EE7B7", fontWeight: 600 }}>
                SOLANA ANCHOR · POLLAR SDK 0.12.0
              </span>
            </div>
          </div>

          <div
            style={{
              padding: "10px 20px",
              borderRadius: "999px",
              border: "1px solid rgba(52, 211, 153, 0.4)",
              background: "rgba(6, 78, 59, 0.55)",
              color: "#A7F3D0",
              fontSize: "18px",
              fontWeight: 600,
            }}
          >
            $13T Global Procurement · Zero Insider Leaks
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", maxWidth: "980px" }}>
          <div
            style={{
              fontSize: "62px",
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
            }}
          >
            Sealed-bid procurement & Vickrey auctions where rigging is impossible.
          </div>
          <div style={{ fontSize: "24px", color: "#CBD5E1", lineHeight: 1.4 }}>
            Google Sign-In & gasless USDC bonds via Pollar · 150-byte SHA-256 seals · Dual-key blind QCBS scoring ·
            OECD & OCDS 1.1.5 audit bundles.
          </div>
        </div>

        <div style={{ display: "flex", gap: "20px" }}>
          {[
            "16 Anchor Instructions",
            "Vickrey 2nd-Price Clearing",
            "12 / 12 Attacks Refused",
            "Google Login · 0 Gas",
          ].map((tag) => (
            <div
              key={tag}
              style={{
                padding: "12px 22px",
                borderRadius: "14px",
                background: "rgba(255, 255, 255, 0.08)",
                border: "1px solid rgba(255, 255, 255, 0.15)",
                fontSize: "18px",
                fontWeight: 600,
                color: "#F8FAFC",
              }}
            >
              {tag}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size },
  );
}
