# BidSeal

**Tamper-proof sealed-bid procurement and Nobel-winning Vickrey auctions on Solana — with Google Sign-In and gasless USDC bid bonds powered by Pollar (`0.12.0`).**

| Dimension | Verified Details |
| :--- | :--- |
| **Solana Program ID** | `756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb` (Anchor `1.1.2`, 16 instructions) |
| **Onboarding & Payments** | **Pollar SDK `0.12.0`** (`@pollar/react` + `@pollar/core`) Google Sign-In + gasless USDC `bond_box` PDAs, **plus** self-custody Phantom Wallet |
| **Bidding Modes** | `LowestBidWins` (Reverse RFP) · `HighestBidWins` (First-Price) · `VickreySecondPrice` (2nd-Price Clearing) |
| **Settlement Modes** | Records-Only (`0` custody, fiat `USD`/`EUR`/`GBP`) **OR** Refundable SPL USDC Bid Bonds (auto-slashing ghosts) |
| **Verified Test Suite** | **31 / 31 passing** — `16/16` Rust unit & LiteSVM BPF tests + `15/15` TypeScript Vitest parity, IDL, Pollar, Solana Actions & OECD/OCDS tests |
| **Standards & Sharing** | World Bank / Bonfire Two-Envelope QCBS · OECD Red Flags · OCDS 1.1.5 Export · Solana Actions / Blinks (`/actions.json`) · Printable PDF Certificates (`/awards/[id]`) |

---

## 1. Why BidSeal Matters (The \$2 Trillion Problem + Why Web3 Failed Vendors Until Now)

- **Global public procurement** represents **13%–20% of global GDP** — roughly **\$9.5 trillion to \$13 trillion annually** (World Bank / OECD).
- **10%–25%** of public contract value (~**\$2 trillion/year**) is estimated lost to insider bid leaks, post-reveal technical score manipulation, and bid rigging (OECD / UN / World Bank).
- **Why legacy Web2 suites fail:** SAP Ariba, Coupa, Bonfire, and Jaggaer store bids in single-operator databases where privileged admins or bribed officers can inspect competitor prices early or retroactively edit technical scores.
- **Why past Web3 procurement failed:** Real construction firms, hardware suppliers, and procurement auditors **refuse to install browser extensions, manage seed phrases, or buy SOL for gas**.

**BidSeal solves both sides:**
1. **Google Sign-In via Pollar (`0.12.0`):** Any supplier signs in with their work Google account, gets an instant Pollar-managed Solana address with **zero seed phrase and zero SOL gas fees**, and funds refundable USDC bid bonds via Pollar's `sendPayment()`.
2. **Zero-Leak Client-Side Sealing (`BIDSEAL_BID_V1`):** Plaintext bid amounts are SHA-256 sealed **in the supplier's browser** with a 256-bit secret salt. **Neither procurement officers, Pollar, nor BidSeal's relayer ever sees the bid price** until the reveal window opens on-chain.
3. **Dual-Signed Blind Technical Lock:** Issuer and Independent Auditor co-sign `0..=100` technical scores while prices are sealed; at `reveal_start`, technical scores lock **permanently** on-chain (`CannotScoreAfterRevealStart`).

---

## 2. How Pollar is Integrated (`@pollar/react` & `@pollar/core` `0.12.0`)

Pollar powers our non-crypto corporate vendor onboarding and gasless USDC bid-bond flow (pinned to SDK **`0.12.0`**):

| Pollar Capability | Where It Lives in BidSeal | What It Does |
| :--- | :--- | :--- |
| **Google Sign-In (`login({ provider: "google" })`)** | [`app/components/PollarLayer.tsx`](app/components/PollarLayer.tsx) · [`app/components/AuthModal.tsx`](app/components/AuthModal.tsx) | Provisions a Pollar-managed Solana account with no wallet extension or seed phrase |
| **Gasless USDC Bid Bonds (`sendPayment`)** | [`app/components/PollarLayer.tsx`](app/components/PollarLayer.tsx) (`sendUsdcBond`) · [`app/app/tender/[id]/page.tsx`](app/app/tender/%5Bid%5D/page.tsx) | Transfers refundable USDC bid bonds (`chain: "SOLANA"`) into the vendor's personal `bond_box` PDA with gas sponsored by Pollar |
| **Server Token Verification (`POST /v3/tokens/verify` + `GET /v3/users`)** | [`app/lib/server/pollar.ts`](app/lib/server/pollar.ts) · [`app/app/api/pollar/verify/route.ts`](app/app/api/pollar/verify/route.ts) | Verifies Pollar JWTs using `x-pollar-api-key` and resolves the user's Solana wallet (including multichain fallback) |
| **Per-Bidder Trustless Deposit Box PDA** | [`programs/bidseal/src/instructions/managed_pollar.rs`](programs/bidseal/src/instructions/managed_pollar.rs) · [`app/app/api/pollar/bond-box/route.ts`](app/app/api/pollar/bond-box/route.ts) · [`app/app/api/pollar/relay/route.ts`](app/app/api/pollar/relay/route.ts) | `sweep_bonded_bid` verifies real USDC arrived in `["bond_box", tender, bidder]` and locks `managed = true` via gasless relayer |
| **Embedded Pollar Wallet Modals** | [`app/components/PollarAccountBar.tsx`](app/components/PollarAccountBar.tsx) | Opens Pollar's native Balance, Receive QR, Payment History, and Active Sessions modals inside `/workspace` |

```mermaid
sequenceDiagram
    actor Vendor as Supplier (Google Account)
    participant UI as BidSeal Browser App
    participant Pollar as Pollar SDK 0.12.0
    participant Box as Vendor Deposit Box PDA<br/>["bond_box", tender, bidder]
    participant Relayer as BidSeal Relayer
    participant Program as BidSeal Solana Program

    Vendor->>UI: Continue with Google
    UI->>Pollar: login({ provider: "google" })
    Pollar-->>UI: Session + Managed Solana Address (0 SOL needed)
    Vendor->>UI: Enter secret bid ($132,000) + proposal file
    Note over UI: Browser computes 150-byte SHA-256 commitment + 256-bit salt locally.<br/>Plaintext price NEVER leaves the browser!
    UI->>Pollar: sendPayment(500 USDC -> ATA(bond_box))
    Pollar->>Box: Gasless SPL USDC transfer (Pollar gas wallet pays fee)
    UI->>Relayer: Submit commitment hash + technical hash (NO price/salt!)
    Relayer->>Program: sweep_bonded_bid(commitment, technical_hash)
    Program->>Program: Verify bond_box >= 500 USDC, sweep to vault, record Bid(managed=true)
    Note over Vendor,Program: At Reveal: 150-byte preimage verified on-chain.<br/>At Finalize: claim_bond refunds 500 USDC strictly to Vendor's Pollar ATA!
```

---

## 3. Trust Model & Custody Boundaries

We explicitly enforce strict cryptographic boundaries on what every actor (including Pollar and our own relayer) can and cannot do:

| Actor / Component | What You Trust | Hard Limits Enforced by the Anchor Program |
| :--- | :--- | :--- |
| **Phantom Self-Custody Bidders** | Only the Solana program | `managed = false`: `signer == bid.bidder` is strictly required. Our relayer is hard-blocked (`UnauthorizedRevealSigner`). |
| **Google (Pollar) Bidders — Price Secrecy** | Nobody (100% client-side) | The 150-byte `BIDSEAL_BID_V1` SHA-256 commitment and 256-bit salt are generated in the browser. Neither Pollar nor our server sees the bid amount before Reveal. |
| **Google (Pollar) Bidders — USDC Bonds** | Pollar `sendPayment` + Relayer liveness | USDC goes into `["bond_box", tender, bidder]`. `sweep_bonded_bid` refuses underfunded boxes (`BondBoxInsufficient`), and `claim_bond` can **only** refund to `ATA(bidder, bond_mint)` (the user's own Pollar wallet). |
| **Tender Issuer & Independent Auditor** | Dual-key independence (`auditor != issuer`) | Neither can bid (`InsiderCannotBid`). Technical scores (`0..=100`) and disqualifications require **both** signatures and lock forever at `reveal_start` (`CannotScoreAfterRevealStart`). |

---

## 4. Code-to-Claim Verification Matrix

Every claim maps directly to compiled Rust/TypeScript source files and automated tests:

| Claim | Implementation | Automated Test Proof |
| :--- | :--- | :--- |
| **150-byte `BIDSEAL_BID_V1` SHA-256 Rust ↔ TS parity** | [`programs/bidseal/src/crypto.rs`](programs/bidseal/src/crypto.rs) · [`app/lib/crypto.ts`](app/lib/crypto.ts) | `commitment_matches_reference_sha256_and_150_byte_layout` · [`app/lib/crypto.test.ts`](app/lib/crypto.test.ts) |
| **Pollar Google `commit_managed_bid` + `sweep_bonded_bid` deposit box** | [`programs/bidseal/src/instructions/managed_pollar.rs`](programs/bidseal/src/instructions/managed_pollar.rs) · [`app/lib/server/pollar.ts`](app/lib/server/pollar.ts) | `pollar_google_managed_bids_and_per_bidder_bond_box_security` · [`app/lib/pollar-and-actions.test.ts`](app/lib/pollar-and-actions.test.ts) |
| **Order-invariant Nobel Vickrey 2nd-price clearing & reserve** | [`programs/bidseal/src/crypto.rs`](programs/bidseal/src/crypto.rs) · [`programs/bidseal/src/instructions/reveal_bid.rs`](programs/bidseal/src/instructions/reveal_bid.rs) | `vickrey_second_price_is_order_invariant_across_all_permutations` · `vickrey_second_price_auction_clears_at_runner_up_and_single_bidder_pays_reserve` |
| **Dual-signed blind 0–100 technical scoring locked at Reveal** | [`programs/bidseal/src/instructions/tech_score.rs`](programs/bidseal/src/instructions/tech_score.rs) | `blind_envelope1_technical_scoring_locks_at_reveal_and_blocks_score_inflation` |
| **12 real-world rigging & relayer attacks refused on-chain** | [`programs/bidseal/src/error.rs`](programs/bidseal/src/error.rs) · [`app/lib/engine.ts`](app/lib/engine.ts) | `adversarial_attacks_are_all_rejected_on_chain` · `runAdversarialCheatSuite()` (12/12) |
| **OECD collusion diagnostics + OCDS 1.1.5 JSON bundle** | [`app/lib/analytics.ts`](app/lib/analytics.ts) | [`app/lib/analytics.test.ts`](app/lib/analytics.test.ts) |
| **Solana Actions / Blinks (`/actions.json`) + Printable PDF Award Certificates** | [`app/app/api/actions/tender/route.ts`](app/app/api/actions/tender/route.ts) · [`app/app/awards/[id]/page.tsx`](app/app/awards/%5Bid%5D/page.tsx) | [`app/lib/pollar-and-actions.test.ts`](app/lib/pollar-and-actions.test.ts) |
| **16-Instruction Anchor IDL ↔ TypeScript SDK & Borsh parity** | [`app/lib/solana-program.ts`](app/lib/solana-program.ts) · [`app/lib/idl/bidseal.json`](app/lib/idl/bidseal.json) | [`app/lib/idl-parity.test.ts`](app/lib/idl-parity.test.ts) (`npm run check-idl`) |

---

## 5. Quickstart (3 Commands)

```bash
# 1. Build the 16-instruction Solana Anchor program & run all 16 Rust + LiteSVM BPF tests
anchor build && cargo test

# 2. Run all 15 Vitest tests (crypto parity, IDL parity, Pollar v3, Solana Actions, OECD/OCDS, 12 attacks) + production build
cd app && npm test && npx tsc --noEmit && npm run build

# 3. Launch BidSeal locally at http://localhost:3005 (works out-of-the-box in Interactive Preview Mode, or copy .env.example -> .env.local for live Pollar Test Mode)
npm run dev
```

### Product Tour (`http://localhost:3005`)
- **Sign in with Google (`NavBar` / `/workspace`):** Provision an instant Pollar Solana account, claim **1,500 free test USDC**, view your vaulted bid receipts, and review pending auditor co-signatures.
- **Tender #1 (`/tender/1` — AI GPU Cluster RFP):** Co-sign blind `0..=100` QCBS technical scores while prices remain sealed, then test post-reveal score rigging rejection.
- **Tender #2 (`/tender/2` — 5G Spectrum Vickrey Auction):** Submit a gasless sealed bid via your personal `bond_box` PDA, jump to Reveal, and watch the highest bidder win while paying the **#2 runner-up price**.
- **Verified Awards (`/awards` & `/awards/[id]`) & Security Arena (`/cheat`):** Print QR-verified cryptographic PDF award certificates, export OCDS 1.1.5 JSON bundles, and fire all **12 adversarial attacks** live.

---

## 6. Documentation & Submission Pack

- [`docs/SPEC.md`](docs/SPEC.md) — Canonical 150-byte `BIDSEAL_BID_V1` binary layout, PDA seeds, state machine, and cross-language test vector ([`docs/seal-test-vector.json`](docs/seal-test-vector.json)).
- [`docs/STORY.md`](docs/STORY.md) — Primary economic citations (World Bank / OECD procurement share of GDP, William Vickrey 1961 / 1996 Nobel Prize, Two-Envelope QCBS, OCDS 1.1.5).
- [`docs/SUBMISSION.md`](docs/SUBMISSION.md) — Ready-to-paste Dev3pack Hackathon, Pollar Track (`350 / 150 USDC`), and DeFi Track submission copy.
- [`docs/VIDEO-SCRIPT.md`](docs/VIDEO-SCRIPT.md) — Shot-by-shot **1:50 demo script** (fits both Pollar's 2:00 cap and Dev3pack's 3:00 cap).
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md) — Step-by-step Pollar Test Mode setup, Solana Devnet deploy (`npm run init-devnet`), and Vercel deployment runbook.

---

## 7. Known Limitations & Mainnet Roadmap

1. **Manual reveal window:** Bidders (or the Pollar relayer once supplied the client's receipt) must reveal during `[reveal_start, reveal_deadline)` (enforced today by automatic SPL bond slashing). *Upgrade path:* **Threshold timelock encryption (Fairblock / drand)** for automatic decryption at `reveal_start`.
2. **Post-reveal visibility of losing bids:** Losing revealed prices become public for open-contracting transparency. *Upgrade path:* Optional **Confidential Compute mode (FHE / MagicBlock Ephemeral Rollups)** for private corporate RFPs where even losing revealed prices stay confidential.
3. **Off-chain cartel agreements:** Cryptography prevents bid leaks and post-hoc tampering, not private back-room conversations before bidding — which is why BidSeal pairs on-chain seals with automated **OECD statistical red-flag scanning**.

---

## License

MIT — see [`LICENSE`](LICENSE).
