# BidSeal

**Sealed-bid tenders on Solana: each price is sealed in the bidder's browser, and technical scores are co-signed and locked before any price opens.**

| | |
| :--- | :--- |
| **Live app** | {{LIVE_URL}} (live devnet flow: {{LIVE_URL}}/devnet) |
| **Program (devnet)** | [`756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb`](https://explorer.solana.com/address/756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb?cluster=devnet) (`471,312` bytes, slot `527,364,324`, matches `target/deploy/bidseal.so` SHA-256 `eed24fba…`) |
| **Example tender transactions** | Completed 14-tx two-envelope tender [`6LCZ7dvV…`](https://explorer.solana.com/address/6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5?cluster=devnet) ([seal](https://explorer.solana.com/tx/5a1f65eqS4zYsXWdKvD5biwoy3xjzPL6dfMuWyMZm9bKzNwqXw6Zzfe5wJsCKjUs7qZh1BUqwbuPYhiJsnXfiMZn?cluster=devnet) · [propose score](https://explorer.solana.com/tx/29ksgvoyHGQGFb8aMHmJiLp16BMLP2xZgLJyAMC8Lnw7aNnB9MQyR8ck3mqdKDhnX7cDgCzZvqVaYUjo6Vtx7CSM?cluster=devnet) · [auditor co-sign](https://explorer.solana.com/tx/31NGaLkKWcg1FYfqTVScjqfwyceXC1BLANHfo3DTUSB2GTsqj79v8QDECp1NpdgvUdNG5nvmcgPhqxGWqEjiJELt?cluster=devnet) · [reveal](https://explorer.solana.com/tx/5pfNGiZMtKBp6Q4Kn71yxfFmHe7eYR61RyoFokWuLioQfkUAVktkEQPqcJtfy7AeDFwivHmXVBdAuSnm7r4Ug9P2?cluster=devnet) · [finalize](https://explorer.solana.com/tx/2YcPsrHjKMdL2c6G8njCbJCGKtgCV3zTA9Jd4Cq54bnRnqwxKS1dKDRawk9au5sss3EaXJUfVCZ3xHdNMT7zPtjN?cluster=devnet)) · Open tenders for judges: [procurement](https://explorer.solana.com/address/6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh?cluster=devnet), [Vickrey](https://explorer.solana.com/address/9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh?cluster=devnet) · Full trace (scripted demo keys, not external users): [`docs/PROOF.md`](docs/PROOF.md) |
| **Demo video** | {{VIDEO_URL}} |
| **Source** | {{REPO_URL}} |

## What is real and what is simulated

| Part | Status |
| :--- | :--- |
| Anchor program (16 instructions) | Anchor 1.1.2, built for Solana devnet. Tested with LiteSVM (see [Tests](#tests)). |
| **Live devnet flow** (`/devnet`) | Real transactions signed in **Phantom** on devnet. Records-only tenders (`bond_amount = 0`): no tokens move. Create a tender, commit sealed bids, propose and co-sign technical scores, reveal, finalize. |
| **Simulator** (every other page) | **Simulator: runs in your browser, nothing is sent to Solana.** Same rules and error codes as the program; balances, bonds, addresses, slots and USDC are simulated. Lets you try every role without a wallet. |
| Google sign-in via Pollar | **Preview only.** It creates a simulator account. BidSeal never sends USDC from a Pollar wallet, and the relayer API is disabled by default. |
| USDC bid bonds | Implemented and tested in the program; simulated in the browser; not used in the live devnet flow. |

## How it works

1. **Seal.** The bidder's browser computes `SHA-256("BIDSEAL_BID_V1" ‖ tender ‖ bidder ‖ amount ‖ proposal_hash ‖ salt)` (150 bytes, 256-bit random salt) and publishes only the 32-byte hash. The bidder keeps a plain-text receipt with the price and salt.
2. **Score.** While prices are sealed, the issuer proposes a 0–100 technical score and a different key, the auditor, co-signs the same score and evidence hash. Disqualifications work the same way.
3. **Reveal.** After `reveal_start`, scores are locked. Each bid is opened with its receipt; the program recomputes the hash and refuses any change (`CommitmentMismatch`).
4. **Award.** The program keeps the winner as bids open: lowest price, highest price, or Vickrey (highest bid pays the second-highest valid bid). After the reveal deadline anyone can finalize.

## Trust model and limits

**Enforced by the program**

- Prices: only the hash is public until the bidder reveals, and a reveal must match the seal exactly.
- Insiders: the issuer and auditor keys cannot bid (`InsiderCannotBid`). Other keys they control can.
- Scores: count only with both signatures; a co-signed score is final (`TechnicalScoreAlreadyConfirmed`); nothing can be scored or disqualified once reveal starts. Only a score that both sign **below** the minimum excludes a bid, so neither official can exclude a bidder alone.
- No cancelling once a bid exists; finalizing is permissionless after the deadline.
- Bonds: refunds go only to the bidder's own token account; unrevealed bonds are **burned**, never paid to the issuer.
- Each phase lasts 60 seconds to 30 days; bonds must use devnet USDC.

**Not prevented (read before trusting a result)**

- **Relayer power over Google bids (preview).** A Google user cannot sign program calls, so a relayer records the bid. The program cannot check that the relayer passed the bidder's commitment through unchanged, and USDC sent to a bond box that is never swept has no exit yet. That is why Google sign-in is a preview here and no payments are sent.
- **Last look.** Reveals are optional and one by one. A company with several sealed bids under different keys can open only the one that just wins; in a Vickrey auction, an issuer shill opened after seeing prices moves the price. Each unopened bid burns its bond in bonded tenders; records-only tenders make this free.
- **Issuer and auditor collusion.** Together they can co-sign any score or disqualification before reveal.
- **Cartels and spec-writing.** Suppliers agreeing prices in advance, or a specification written around one supplier, are invisible to the program. The red-flag heuristics can hint at price patterns; they prove nothing.
- **Receipts.** A receipt is plain text: whoever holds it can reveal (but not change) the bid, and a lost receipt means the bid can never be revealed.
- **Keys above the program.** Whoever holds the program's upgrade authority can replace the code, so check it on Explorer. In bonded tenders, USDC's freeze authority could freeze the vault; records-only tenders hold no tokens.

Full details: [`docs/SPEC.md`](docs/SPEC.md), section 3 "Security model and limits".

### Review findings (28 Nov 2026) and status

| ID | Finding | Status |
| :--- | :--- | :--- |
| S1 | One official could exclude a bidder through the technical score | Fixed in the program; regression test `s1_single_official_can_no_longer_exclude_a_bidder` |
| S2a | A silent relayer could strand a Google bid | Fixed: `reveal_bid` is permissionless (the seal binds the bidder) |
| S2b | Relayer chooses a Google bid's commitment | **Open, disclosed**; Google flow is preview-only |
| S3 | Bond-box USDC has no exit | **Open, disclosed**; no payments are sent |
| S4 | Last look on one-by-one reveals | **Disclosed**; unopened bonds are now burned |
| S5 | Relayer could squat a bidder's bid address | Fixed: the key's owner replaces it before the deadline |
| S6 | Relayer rent can be drained | Mitigated: relayer API disabled unless `POLLAR_RELAY_ENABLED=true` |
| S7 | Pre-created vault, 1-second windows, any bond mint | Fixed |
| B3 | Refused actions crashed the page | Fixed: actions run outside React state updaters; inline messages; error boundaries |

## Tests

| Suite | Count | Command |
| :--- | :--- | :--- |
| Rust unit tests (`programs/bidseal/src/crypto.rs` + `lib.rs`) | 5 | `cargo test` (repo root, after `anchor build`) |
| Rust LiteSVM tests on the compiled program (`programs/bidseal/tests/`) | 22 (11 in `test_bidseal.rs`, 11 in `test_attacks.rs`) | same |
| TypeScript (Vitest, `app/lib/**/*.test.ts`) | 64 (12 test files) | `cd app && npm test` |

The `/cheat` page runs 12 rigging attempts **in the simulator**. All 12 of the 12 refusals are also asserted on the compiled program by the Rust tests named on each card.

## Run it locally

```bash
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.avm/bin:$PATH"
anchor build && cargo test        # program + Rust tests
cd app && npm install && npm test && npx tsc --noEmit
npm run dev                       # http://localhost:3005 (simulator works with no keys)
```

The live devnet flow needs Phantom set to devnet with a little devnet SOL. See [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

Versions: Anchor `=1.1.2` (pinned in `Cargo.toml`), Rust 1.89.0 (`rust-toolchain.toml`), Solana CLI 3.1.10, Next.js 16.4.6 and React 19.3.0 (exact in `package.json`). Pollar SDK 0.12.0 is installed, but `package.json` allows `^0.12.0`, so it is not pinned.

## Repository map

- `programs/bidseal/` — Anchor program (16 instructions) and Rust tests.
- `app/app/devnet/`, `app/lib/devnet/` — live devnet flow (Phantom).
- `app/lib/engine.ts` — the in-browser simulator of the program's rules.
- `app/lib/crypto.ts` — the 150-byte seal, byte-identical to `programs/bidseal/src/crypto.rs` (shared test vector in `docs/seal-test-vector.json`).
- `app/lib/analytics.ts` — red-flag heuristics (inspired by the OECD bid-rigging checklist) and an OCDS-inspired JSON export. Neither is an official OECD or OCDS product.
- `docs/` — [PROOF](docs/PROOF.md) (devnet transactions), [SPEC](docs/SPEC.md), [STORY](docs/STORY.md) (sources), [SUBMISSION](docs/SUBMISSION.md), [VIDEO-SCRIPT](docs/VIDEO-SCRIPT.md), [OPERATIONS](docs/OPERATIONS.md).

## Why it matters

Public procurement averages 13–20% of a country's GDP, about US$9.5–13 trillion a year (World Bank 2020; Open Contracting Partnership 2020). UNODC estimates 10–25% of contract value may be lost to corruption. Two classic ways to steer a contract are leaking rivals' prices before the deadline and changing technical scores once prices are known; BidSeal blocks both, and anyone can check the result without trusting whoever ran the tender. Sources: [`docs/STORY.md`](docs/STORY.md).

## License

MIT — see [`LICENSE`](LICENSE).
