# BidSeal — submission copy

Copy for the Dev3pack Global Hackathon form. Every claim here should match the README; if you change one, change both.

## Basics

- **Project name:** BidSeal
- **Tagline (59 characters):** Tenders with sealed prices and scores locked before opening
- **One-liner (118 characters):** Sealed-bid tenders on Solana: prices stay sealed until the deadline, and technical scores lock before any price opens.
- **Live app:** https://bidseal.vercel.app (start at https://bidseal.vercel.app/devnet for the live devnet flow; the simulator is at https://bidseal.vercel.app/simulator)
- **Program (devnet):** `756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb` · https://explorer.solana.com/address/756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb?cluster=devnet
- **Example transactions:** Completed two-envelope tender https://explorer.solana.com/address/6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5?cluster=devnet (finalize tx: https://explorer.solana.com/tx/2YcPsrHjKMdL2c6G8njCbJCGKtgCV3zTA9Jd4Cq54bnRnqwxKS1dKDRawk9au5sss3EaXJUfVCZ3xHdNMT7zPtjN?cluster=devnet); a tender run through the web app's `/devnet` pages by a scripted test wallet https://explorer.solana.com/address/DTP7Zxzy5en7VLxuxmUDgWCJz8E1igcfbSSaqaUneNSN?cluster=devnet (its late score change, rejected by the program with `CannotScoreAfterRevealStart`: https://explorer.solana.com/tx/2AT9vwPBz9NUebu6H9YtdRQrtxk4aWZaYfwrkT1wBEucVwtExqd2yM4cMvTDWoLvLSKxUPM2YaDXhdDVCqHEem4F?cluster=devnet); open tenders for judges: https://explorer.solana.com/address/6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh?cluster=devnet and https://explorer.solana.com/address/9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh?cluster=devnet (all 47 transaction links are in `docs/PROOF.md`)
- **Video:** https://youtu.be/GSqSuuRUj0A
- **Code:** https://github.com/leomares121213-rgb/bidseal

## Description (255 words)

**The problem.** In public tenders, a sealed bid is supposed to stay sealed until the deadline. But whoever runs the tendering system can read a sealed bid early and tip off a bidder who pays, or change a technical score after the prices are known.

**Why blockchain.** BidSeal removes the trusted operator. Prices are sealed as commitments in the bidder's browser, so no one can open a bid before the deadline. The tender's rules are fixed on chain when the tender is created, and the result is computed by public program code on a public record that anyone can check.

**The solution.** BidSeal is an Anchor program on Solana with a Next.js app. Each bidder's browser seals the price with SHA-256 and a random 256-bit salt, so only a 32-byte fingerprint is published. While prices are sealed, the issuer proposes technical scores and a separate auditor co-signs them. A co-signed score is final, and once the reveal starts no score can change. At reveal, the program recomputes each seal and refuses any change, then keeps the winner: lowest price, highest price, or a Vickrey (second-price) auction. After the deadline anyone can finalize.

**What you can try:** the live devnet flow (`/devnet`) with Phantom. Create a records-only tender, commit sealed bids, propose and co-sign scores, reveal and finalize; every step is a devnet transaction you sign, with its signature and status shown in the app. A separate simulator runs in the browser, so you can play issuer, auditor and suppliers without wallets and try bonded bids.

## How it is built

- Anchor 1.1.2 program, 16 instructions; Next.js 16 app.
- The seal is byte-identical in Rust and TypeScript (shared test vector).
- Tests: 27 Rust tests (5 unit, 22 LiteSVM tests on the compiled program) and 80 TypeScript tests in 15 files (2 more opt-in network suites are skipped by default).
- A pre-deploy security review hardened the program, each fix with a regression test: exclusion needs both officials (S1), reveal is permissionless (S2a), a bidder's own key reclaims its bid address (S5), phases last 60 seconds to 30 days with one bond mint and a reusable vault (S7), and unrevealed bonds are burned instead of paid to the issuer.

## Track notes (for the lead)

- **Main track (Solana):** in the core flow (`/devnet`) every step is a program call that the user signs in Phantom on devnet, and the app shows each signature, its status and the tender's history. We ran it end to end through the app's own pages with a scripted Wallet Standard wallet (`docs/PROOF.md`). Mock data exists only in the labelled simulator. The README's "For judges" table maps each requirement to code and Explorer links.
- **Pollar track:** not recommended for this submission: the live flow uses Phantom, and Google sign-in through Pollar is on the roadmap.
- **DeFi track:** not recommended: live devnet tenders are records-only; USDC bid bonds are implemented and tested in the program and run in the simulator.

## 60-second judge checklist

1. Open https://bidseal.vercel.app/devnet with Phantom on devnet. Open a tender and follow a transaction to Explorer. On `/devnet/DTP7Zxzy5en7VLxuxmUDgWCJz8E1igcfbSSaqaUneNSN`, the tender's on-chain activity shows a late score change rejected by the program (`CannotScoreAfterRevealStart`).
2. Check the program on Explorer: https://explorer.solana.com/address/756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb?cluster=devnet.
3. In the simulator, open `/tender/1`, click **Act as issuer**, then **Reveal** under "Simulator clock, fast-forward to:", then **Try to re-score after prices open** on any sealed bid: refused with `CannotScoreAfterRevealStart` (error 6016).
4. `/cheat` runs 12 rigging attempts in the simulator; each card names the Rust test that asserts the same refusal on the compiled program (all 12 of 12).
5. `anchor build && cargo test`, then `cd app && npm test`.
