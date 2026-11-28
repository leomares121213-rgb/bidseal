# BidSeal — Hackathon Submission Copy & Track Notes

Ready-to-paste copy for the **Dev3pack Global Hackathon** submission portal across the **Main Track**, **Pollar Bounty Track (350 / 150 USDC)**, and **DeFi / Institutional Payments Track**.

---

## 1. Project Metadata

- **Project Name:** BidSeal
- **One-Line Pitch (114 chars):** Tamper-proof sealed-bid procurement & Nobel Vickrey auctions on Solana with Google Sign-In & gasless USDC bonds.
- **Solana Program ID:** `756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb` (Anchor `1.1.2`, 16 instructions)
- **Pollar SDK Version:** `@pollar/react@0.12.0` + `@pollar/core@0.12.0` + Server API `/v3`

---

## 2. Main Submission Description (~275 Words)

Global public and enterprise procurement totals **\$9.5T–\$13T annually** (13%–20% of global GDP), yet the OECD estimates **10%–25%** of contract value is lost to insider bid leaks, retroactive technical score manipulation, and bid rigging. Existing Web2 portals (SAP Ariba, Bonfire, Coupa) store bids in operator databases where admins or bribed officers can peek at competitor prices early. Meanwhile, Web3 procurement failed real-world suppliers because construction firms and corporate vendors refuse to install wallet extensions, guard seed phrases, or buy SOL for gas.

**BidSeal** solves both problems on Solana:

1. **Google Sign-In & Gasless USDC Bid Bonds via Pollar (`0.12.0`):** Vendors sign in with their work Google account (`login({ provider: "google" })`), receive an instant Pollar-managed Solana account with **zero seed phrase and zero SOL gas**, and fund refundable USDC bid bonds via `sendPayment()` into a per-bidder `["bond_box", tender, bidder]` PDA.
2. **100% Client-Side 150-Byte SHA-256 Sealing (`BIDSEAL_BID_V1`):** Bid prices are salted with 256 bits of CSPRNG entropy inside the browser. **Neither procurement officers, Pollar, nor BidSeal's relayer ever sees a bid price** before `reveal_start`.
3. **Blind Two-Envelope QCBS Lock:** Both the Issuer and an Independent Auditor (`auditor != issuer`) must co-sign `0..=100` technical scores while prices remain sealed. At `reveal_start`, technical scores lock forever on-chain (`CannotScoreAfterRevealStart`).
4. **3 Settlement Engines + Open Contracting:** Supports Reverse RFPs (`LowestBidWins`), First-Price (`HighestBidWins`), and order-invariant Nobel **Vickrey Second-Price Auctions** (`VickreySecondPrice`), paired with OECD collusion red-flag diagnostics, OCDS 1.1.5 JSON exports, Solana Actions/Blinks (`/actions.json`), and printable PDF audit certificates.

Backed by **31 / 31 automated tests** (`16` Rust/LiteSVM BPF tests + `15` TypeScript Vitest parity & security tests).

---

## 3. Pollar Track Submission Note ("How Pollar is Integrated")

BidSeal integrates **`@pollar/react@0.12.0`**, **`@pollar/core@0.12.0`**, and **Pollar Server API v3** across both our Next.js application and custom Rust Anchor instructions:

- **Frictionless Corporate Onboarding (`PollarLayer.tsx`, `AuthModal.tsx`):** Suppliers authenticate with `login({ provider: "google" })` — zero browser extensions, zero seed phrases, zero SOL needed. Inside `/workspace`, `PollarAccountBar.tsx` exposes Pollar's native Balance, Receive QR, Payment History, and Active Sessions modals.
- **Server-Side JWT Verification (`lib/server/pollar.ts`, `/api/pollar/verify`):** Validates bearer tokens via `POST https://api.pollar.xyz/v3/tokens/verify` (`x-pollar-api-key`) with `/v3/users` multichain Solana wallet resolution.
- **Zero-Leak Gasless USDC Bid Bonds (`sendPayment` + `sweep_bonded_bid`):** Because corporate bids must remain secret while Pollar sponsors SPL transfers, BidSeal derives a deterministic per-bidder `["bond_box", tender, bidder]` PDA (`/api/pollar/bond-box`). Pollar's `sendPayment({ chain: "SOLANA", destination, amount, mint })` funds the bond gaslessly; our relayer (`/api/pollar/relay`) then calls `sweep_bonded_bid` on-chain (`programs/bidseal/src/instructions/managed_pollar.rs`), locking the commitment hash in vault without Pollar or our server ever seeing the plaintext bid amount. Refunds via `claim_bond` can **only** return to the vendor's own Pollar USDC ATA.

---

## 4. DeFi / Institutional Payments Track Note

BidSeal introduces **trustless institutional escrow & mechanism design** on Solana:
- **Order-Invariant Vickrey Clearing:** Proven across all `4! = 24` reveal permutations in Rust (`crypto.rs`) — winners automatically pay the `#2` runner-up price (or reserve for single bidders).
- **Self-Enforcing Anti-Suppression Bonds:** Unrevealed commitments (`ghosted bids`) can be permissionlessly slashed to the issuer after `reveal_deadline` (`forfeit_unrevealed_bond`), while honest losers claim instant `1:1` SPL USDC refunds (`claim_bond`).

---

## 5. 60-Second Judge Verification Checklist

1. `anchor build && cargo test` → **16 / 16** Rust unit & LiteSVM BPF tests pass (`0` warnings).
2. `cd app && npm test && npx tsc --noEmit && npm run build` → **15 / 15** Vitest tests pass (including byte-for-byte Rust ↔ TS commitment vector parity and 16-instruction Anchor IDL parity).
3. Open `/workspace` → Sign in with Google, claim **1,500 test USDC**, submit a gasless sealed bid on `/tender/2`, reveal & finalize Vickrey `#2` clearing, open `/awards/3` to print the official PDF Award Certificate, and run all **12 adversarial attacks** on `/cheat`.
