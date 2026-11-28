# BidSeal — 1:50 Demo Video Script

> **Timing Target:** **1 minute 50 seconds** (`1:50`) — strictly within **Pollar's 2:00 maximum** and **Dev3pack's 3:00 maximum**.
> **Setup Before Recording:** Run `cd app && npm run dev`, open `http://localhost:3005` in a clean browser window (`1440×900`, 110% zoom), click **Reset Demo State** once if needed so all tenders start fresh.

---

## [0:00 – 0:20] The \$2 Trillion Hook & Dual Onboarding (`http://localhost:3005`)

- **On Screen:** BidSeal landing page showing live ticking countdowns, `$9.5T–$13T` procurement banner, and active tenders. Click **Sign In** in the top-right navbar.
- **Voiceover:**
  > *"Governments and enterprises spend 13 trillion dollars a year on procurement, and up to 2 trillion is lost when insiders leak competitor bids or rig technical scores after opening prices. Web2 portals trust database admins; Web3 tools failed because real suppliers won't use seed phrases or buy SOL for gas. Meet BidSeal on Solana."*

---

## [0:20 – 0:55] Google Sign-In via Pollar `0.12.0` + Gasless Sealed Bid (`/workspace` → `/tender/2`)

- **On Screen:**
  1. In the Sign-In modal, click **Continue with Google** (powered by **Pollar SDK `0.12.0`**).
  2. Land on `/workspace`: click **Claim +1,500 Test USDC** (instant balance update, `0 SOL` gas needed).
  3. Open **Tender #2 — Private 5G Industrial Spectrum Lease (Vickrey 2nd-Price Auction)**.
  4. Enter bid **`268000`**, attach a proposal note, and click **Seal & Pay 1,000 USDC Bond via Pollar**.
  5. Point briefly to the downloaded JSON Seal Receipt (`BIDSEAL_BID_V1` 150-byte SHA-256 hash + 256-bit salt).
- **Voiceover:**
  > *"With Pollar 0.12, any vendor signs in with Google — zero browser extension, zero seed phrase, zero SOL. In my workspace I claim test USDC and open our 5G Spectrum Vickrey Auction. When I bid 268,000 dollars, my browser hashes the price locally with a 256-bit salt. Pollar sponsors a gasless 1,000 USDC transfer into my personal per-bidder `bond_box` PDA on Solana — neither Pollar, our relayer, nor the procurement officer ever sees my bid amount."*

---

## [0:55 – 1:25] Blind Two-Envelope Lock, Vickrey Clearing & PDF Certificate (`/tender/2` → `/awards/3`)

- **On Screen:**
  1. Click **Jump to Reveal Window** on `/tender/2`, then click **One-Click Auto-Reveal**.
  2. Click **Finalize Tender** — highlight the winner banner: **Bid \$268,000 → Pays \$255,000 (#2 Runner-Up Price)** + **OECD Collusion Red-Flag Panel** + **Export OCDS 1.1.5 JSON**.
  3. Navigate to **Awards (`/awards`)** → click **Official PDF Certificate** (`/awards/3`) showing the printable cryptographic audit record & QR verification code.
- **Voiceover:**
  > *"Before reveal, both the Issuer and an Independent Auditor co-sign blind technical scores that lock permanently on-chain once reveal starts. Now we jump to Reveal, verify the 150-byte preimage, and finalize: I bid 268k, beat 255k, and automatically pay the 255k second-price clearing rate — proving Nobel laureate William Vickrey's truthful bidding theorem on-chain, complete with OECD collusion screening, OCDS 1.1.5 export, Solana Blinks, and a printable PDF audit certificate."*

---

## [1:25 – 1:50] 12-Attack Security Proof Arena & Wrap (`/cheat`)

- **On Screen:**
  1. Click **12-Attack Proof (`/cheat`)**.
  2. Click **Execute All 12 Attacks** — all 12 rows flash **BLOCKED ON-CHAIN (`12 / 12 Refused`)** with exact Anchor error codes (`6009 PreimageMismatch`, `6029 CannotScoreAfterRevealStart`, `6039 UnauthorizedRevealSigner`, `6036 BondBoxInsufficient`) and 8-byte IDL discriminators.
- **Voiceover:**
  > *"Don't trust our UI — try to cheat it. In our Security Proof Arena, we fire 12 real-world attacks — post-reveal score rigging, commitment tampering, underfunded Pollar bond boxes, and relayer hijacking of Phantom bids. Every single one is deterministically rejected by our 16-instruction Anchor program, backed by 31 automated Rust LiteSVM and TypeScript parity tests. BidSeal: institutional procurement where rigging isn't against the rules — it's mathematically impossible."*
