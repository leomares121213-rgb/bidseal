# BidSeal — submission copy

Copy for the Dev3pack Global Hackathon form. Every claim here should match the README; if you change one, change both.

## Basics

- **Project name:** BidSeal
- **Tagline (59 characters):** Tenders with sealed prices and scores locked before opening
- **One-liner:** Sealed-bid tenders on Solana: nobody can read a price on-chain before its bidder reveals it, or change a technical score once prices open.
- **Live app:** {{LIVE_URL}} (live devnet flow: {{LIVE_URL}}/devnet)
- **Program (devnet):** `756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb` · https://explorer.solana.com/address/756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb?cluster=devnet
- **Example transactions:** Completed two-envelope tender https://explorer.solana.com/address/6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5?cluster=devnet (finalize tx: https://explorer.solana.com/tx/2YcPsrHjKMdL2c6G8njCbJCGKtgCV3zTA9Jd4Cq54bnRnqwxKS1dKDRawk9au5sss3EaXJUfVCZ3xHdNMT7zPtjN?cluster=devnet); open tenders for judges: https://explorer.solana.com/address/6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh?cluster=devnet and https://explorer.solana.com/address/9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh?cluster=devnet (all 20+ tx links in `docs/PROOF.md`)
- **Video:** {{VIDEO_URL}}
- **Code:** {{REPO_URL}}

## Description (about 220 words)

In a tender, two classic ways to steer a contract are leaking rivals' prices before the deadline and quietly changing technical scores once prices are known. BidSeal blocks both with a Solana program.

Each bidder's browser seals the price with SHA-256 and a random 256-bit salt, so only a 32-byte fingerprint is published. While prices are sealed, the issuer proposes technical scores and a separate auditor co-signs them. A co-signed score is final, and once the reveal starts no score can change. At reveal, the program recomputes each seal and refuses any change, then keeps the winner: lowest price, highest price, or a Vickrey (second-price) auction. After the deadline anyone can finalize, and anyone can check the result without trusting whoever ran the tender.

**What you can try:** the live devnet flow (`/devnet`) with Phantom. Create a records-only tender, commit sealed bids, propose and co-sign scores, reveal and finalize; every step is a devnet transaction you sign. The rest of the app is a clearly labelled simulator that runs in the browser, so you can play issuer, auditor and suppliers without wallets.

**What we disclose:** the issuer and auditor together can still collude before reveal; one-by-one reveals allow a "last look"; cartels and biased specifications are outside any program; and the Google (Pollar) path stays a preview because its relayer could alter a bid's commitment.

## How it is built

- Anchor 1.1.2 program, 16 instructions; Next.js 16 app.
- The seal is byte-identical in Rust and TypeScript (shared test vector).
- Tests: 27 Rust tests (5 unit, 22 LiteSVM tests on the compiled program) and 64 TypeScript tests (12 test files).
- A pre-deploy security review found 10 working attacks. Fixed with regression tests: S1 (one official could exclude a bidder through scoring), S2a (a silent relayer could strand a bid; reveal is now permissionless), S5 (bid-address squatting), S7 (pre-created vault, 1-second windows, any bond mint). Unrevealed bonds are now burned instead of paid to the issuer. The rest are disclosed in the README.

## Track notes (for the lead)

- **Main track (Solana):** the program is called in the core flow by real users signing with Phantom on devnet, and the app shows the signatures and status. Mock data exists only in the labelled simulator.
- **Pollar track:** Google sign-in via `@pollar/react` and server-side token checks (Pollar API v3 at `https://server.api.pollar.xyz`, `POST /v3/tokens/verify`) are wired, but the public demo runs without Pollar keys, BidSeal sends no payments, and the relayer API is disabled. Enter this track only if the organisers accept a preview integration.
- **DeFi track:** not recommended. USDC bonds are implemented and tested in the program but are not part of the live flow.

## 60-second judge checklist

1. Open {{LIVE_URL}}/devnet with Phantom on devnet. Open a tender and follow a transaction to Explorer.
2. Check the program on Explorer: https://explorer.solana.com/address/756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb?cluster=devnet.
3. In the simulator, open `/tender/1`, click **Reveal** under "Simulator clock", then **Try to re-score after prices open** on any sealed bid: refused with `CannotScoreAfterRevealStart`.
4. `/cheat` runs 12 rigging attempts in the simulator; each card names the Rust test that asserts the same refusal on the compiled program (all 12 of 12).
5. `anchor build && cargo test`, then `cd app && npm test`.
