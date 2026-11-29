# BidSeal: devnet proof

Real transactions on Solana devnet, executed on 28 Nov 2026 between 21:38 and 21:46 UTC (29 Nov 00:38 to 00:46 EAT) against the deployed BidSeal program (`756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb`) by `app/scripts/seed-devnet.mjs`. A second set was sent on 29 Nov 2026 between 00:31 and 00:51 UTC (03:31 to 03:51 EAT) through the web app's own `/devnet` pages; see [Web app end-to-end run](#web-app-end-to-end-run-scripted-wallet). Every link opens Solana Explorer on devnet. All these tenders are records-only (`bond_amount = 0`); no tokens move.

> **These are not real external companies or users.** `issuer`, `auditor`, `bidder 1`, `bidder 2` and `bidder 3` (seeded by the script), and the four `E2E` wallets (used by the browser test), are demo keypairs generated and run from our machine, so judges can inspect complete on-chain tenders end to end and place sealed bids into non-empty open tenders with Phantom.

## Deployed program verification

- **Program ID:** [`756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb`](https://explorer.solana.com/address/756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb?cluster=devnet)
- **ProgramData:** [`ECBjjPE9EUuzxQ3Rw3T6Rh5zu5D7N3diNnt8RKb3iw4d`](https://explorer.solana.com/address/ECBjjPE9EUuzxQ3Rw3T6Rh5zu5D7N3diNnt8RKb3iw4d?cluster=devnet), deployed in slot `527,364,324` (`471,312` bytes).
- **Upgrade authority:** `HBbWM3DhCEpwm6MkM1MptfxKVR6NPcrdRTP89G24QgC2` (disclosed in the README's trust model).
- **Binary parity:** `solana program dump` matches `target/deploy/bidseal.so` byte for byte (`SHA-256: eed24fba83191bcc363e5d02c102e3b143208e49f13516371114771fdbad70be`), the exact binary that passed all 27 Rust tests (5 unit + 22 LiteSVM integration and attack tests).
- **Re-checked 29 Nov 2026, 00:15 UTC (03:15 EAT):** a forced full `anchor build` (every `.rs` file touched) reproduced the same `.so` SHA-256 (`eed24fba…fdbad70be`) and IDL SHA-256 (`6cda07f7…199b9a2c`); `cargo test` passed 27 of 27 (5 unit, 11 attack-regression, 11 lifecycle); a fresh `solana program dump` hashed to the same `eed24fba…fdbad70be`; no deploy buffer accounts were left open. The program was therefore not redeployed.

## Seeded tenders on devnet

| Tender | Mode & rules | Address | App path | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Demo: office IT support 2027 (lowest compliant price)** (`v2`, full two-envelope run) | `LowestBidWins`, ceiling `60,000`, min blind technical score `60` | [`6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5`](https://explorer.solana.com/address/6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5?cluster=devnet) | `/devnet/6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5` | **Finalized** — 3 sealed, 3 co-signed blind scores (`82`, `74`, `55 < 60`), 3 revealed; bidder 3's lower `45,900` bid was excluded by the blind `55 < 60` score, so bidder 1 won at **`48,500`** (runner-up `51,200`) |
| **Open for judges: website redesign (lowest price wins)** | `LowestBidWins`, ceiling `50,000`, open until `2026-12-01T18:00:00Z` | [`6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh`](https://explorer.solana.com/address/6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh?cluster=devnet) | `/devnet/6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh` | **Active (Open for Phantom bids)** — 2 seeded sealed bids plus 1 sealed bid placed through the web app by the `E2E bidder 1` wallet (`0` revealed) |
| **Open for judges: second-price (Vickrey) auction of a test item** | `VickreySecondPrice`, reserve `100`, open until `2026-12-01T18:00:00Z` | [`9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh`](https://explorer.solana.com/address/9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh?cluster=devnet) | `/devnet/9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh` | **Active (Open for Phantom bids)** — 2 seeded sealed bids (`0` revealed) |
| **Earlier demo run (`v1`)** | `LowestBidWins`, ceiling `60,000`, min score `60` | [`74CgAM6fxAHGBZersY9XdV8Cs4PrjZbKugGu3ZTgbuHi`](https://explorer.solana.com/address/74CgAM6fxAHGBZersY9XdV8Cs4PrjZbKugGu3ZTgbuHi?cluster=devnet) | `/devnet/74CgAM6fxAHGBZersY9XdV8Cs4PrjZbKugGu3ZTgbuHi` | **Finalized** — bidder 3 stayed unscored before `reveal_start` (proving S1: unscored bids are not excluded), revealed `45,900`, and won (`45,900`, runner-up `48,500`) |
| **E2E: office laptops (browser-driven run)** (created at `/devnet/new`, run 3) | `LowestBidWins`, ceiling `10,000`, min technical score `60` | [`DTP7Zxzy5en7VLxuxmUDgWCJz8E1igcfbSSaqaUneNSN`](https://explorer.solana.com/address/DTP7Zxzy5en7VLxuxmUDgWCJz8E1igcfbSSaqaUneNSN?cluster=devnet) | `/devnet/DTP7Zxzy5en7VLxuxmUDgWCJz8E1igcfbSSaqaUneNSN` | **Finalized** — every step sent through the web app: 2 sealed, co-signed scores `81` and `52 < 60`, 2 revealed; E2E bidder 2's lower `3,900` was excluded by its co-signed `52`, so E2E bidder 1 won at **`4,200`** (no runner-up). The issuer's late score change was rejected by the program in a failed devnet transaction (`CannotScoreAfterRevealStart`) |
| **E2E: office laptops (browser-driven run)** (run 2, same title) | same rules | [`7UqKTQ2aWtiwUMc9yhN8gFQ69LpmgBFfpSCPNVTkgdGf`](https://explorer.solana.com/address/7UqKTQ2aWtiwUMc9yhN8gFQ69LpmgBFfpSCPNVTkgdGf?cluster=devnet) | `/devnet/7UqKTQ2aWtiwUMc9yhN8gFQ69LpmgBFfpSCPNVTkgdGf` | **Finalized** — same flow and result (`4,200`); the run paused once on an RPC rate-limit status (since fixed) and was resumed, so its refused score change landed after the reveal window rather than during it |

## Demo keys (public keys only)

- **Issuer:** `5jPWrPZ8CwAsgRK1hY8FTeMdXfU1b3vMdbMywEvsEYju`
- **Auditor:** `EjWzaJYAFnV2NNfDw7u3KZCq4yRSiCHRJCnpqwEGNGdG`
- **Bidder 1:** `J3wewXfZtE1Quy3C1au5SVxQoRbW2MHaiuSHU4wZqJ8f`
- **Bidder 2:** `8MLCbRSoSJFwzwRnHaJ29YYGcFhceYQRACpkpMjAsMxr`
- **Bidder 3:** `5pxy9tgVVDSywz8q1AnW38K4EiYPH8CphmL5Mv2qAyG2`
- **E2E issuer:** `GHbmuMoTSkzTaW1ApRY1KYe6UF7bmqwtTqWnVf9t1DRX`
- **E2E auditor:** `EE95EnEk6YeEXrvHLTPxkspWo75un35ykUVd6guaC1VR`
- **E2E bidder 1:** `D27mf3BW2dDRhUgcS7eEzv11Jkf6PdWTHwuTeQak1nVS`
- **E2E bidder 2:** `3HPaGXGGQi9Ne1g1cGpoBe4KmVQuJ8wrt5yzWefQWYza`

## Complete 14-transaction trace: completed two-envelope tender (`6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5`)

| Step | Instruction & signer | Signature |
| :--- | :--- | :--- |
| 1 | `create_tender` (issuer) — min technical score `60`, ceiling `60,000` | [`2r3syX41…na5urVE`](https://explorer.solana.com/tx/2r3syX41GfFsUzaATwx9ZG2VX78et2WEv7qTe5mhB1Jio1aUM2e8zT3KV2DxHS8hAo5iEfSeUPhEFRuj6na5urVE?cluster=devnet) |
| 2 | `commit_bid` (bidder 1 — sealed `48,500`) | [`5a1f65eq…snXfiMZn`](https://explorer.solana.com/tx/5a1f65eqS4zYsXWdKvD5biwoy3xjzPL6dfMuWyMZm9bKzNwqXw6Zzfe5wJsCKjUs7qZh1BUqwbuPYhiJsnXfiMZn?cluster=devnet) |
| 3 | `commit_bid` (bidder 2 — sealed `51,200`) | [`27ttXXrM…qD48PFne`](https://explorer.solana.com/tx/27ttXXrMmTrRq5d6GqgRiuZfTs5ABtEm9Ha3ksU1YcG4EgCnpcTXHUwtbyWk48PmSE39vUYvi7CqY1m4qD48PFne?cluster=devnet) |
| 4 | `commit_bid` (bidder 3 — sealed `45,900`) | [`5WDnFLzJ…xBr9Q1nc`](https://explorer.solana.com/tx/5WDnFLzJqE6wjLsDgDyGfRq4sWhfJSfQxJL4CFwuMbbzqHN8dmiAFtbbWS4whkPCuT7GLwjXfLjLtXnkxBr9Q1nc?cluster=devnet) |
| 5 | `propose_technical_score` `82` for bidder 1 (issuer, while prices sealed) | [`4pb318Wq…5yJRXHqX`](https://explorer.solana.com/tx/4pb318WqkcS5XbNJE3wo5VDPU7NqsMDJJihFsaYYgm4AbyXc7GvCp9ehzC7vB7D841XJ3T238n5au84U5yJRXHqX?cluster=devnet) |
| 6 | `confirm_technical_score` `82` for bidder 1 (auditor co-signs) | [`35HvmXBy…wzAkyTYF`](https://explorer.solana.com/tx/35HvmXByN1MwmfytaXAK8jLWoP343MyfBNoDWHAuncuU9NxRKp4B2SeAXcrpxDcLkY4kvA8APsCyzhb7wzAkyTYF?cluster=devnet) |
| 7 | `propose_technical_score` `74` for bidder 2 (issuer, while prices sealed) | [`4yKQQqWp…bfbWKCr7`](https://explorer.solana.com/tx/4yKQQqWpewzrUMeLk7ccdbigrTnyA3nXYzmGeMSnLxK1gREFCT6PeWzUdP6DiWcMCboPQB5mwKutoPnvbfbWKCr7?cluster=devnet) |
| 8 | `confirm_technical_score` `74` for bidder 2 (auditor co-signs) | [`2o4xBEQ9…iF5y89Sb`](https://explorer.solana.com/tx/2o4xBEQ9Jkz15aSmZHzYQfg8m6BdZyby31DUq4MHGN4W2eXQRAYdaLzNzLXgKX9p6qF6VEs9r3Hf9KK9iF5y89Sb?cluster=devnet) |
| 9 | `propose_technical_score` `55` for bidder 3 (issuer, while prices sealed) | [`29ksgvoy…6Vtx7CSM`](https://explorer.solana.com/tx/29ksgvoyHGQGFb8aMHmJiLp16BMLP2xZgLJyAMC8Lnw7aNnB9MQyR8ck3mqdKDhnX7cDgCzZvqVaYUjo6Vtx7CSM?cluster=devnet) |
| 10 | `confirm_technical_score` `55` for bidder 3 (auditor co-signs `< 60` floor) | [`31NGaLkK…WqEjiJELt`](https://explorer.solana.com/tx/31NGaLkKWcg1FYfqTVScjqfwyceXC1BLANHfo3DTUSB2GTsqj79v8QDECp1NpdgvUdNG5nvmcgPhqxGWqEjiJELt?cluster=devnet) |
| 11 | `reveal_bid` by bidder 1 (`48,500`, hash verified on-chain) | [`5pfNGiZM…7r4Ug9P2`](https://explorer.solana.com/tx/5pfNGiZMtKBp6Q4Kn71yxfFmHe7eYR61RyoFokWuLioQfkUAVktkEQPqcJtfy7AeDFwivHmXVBdAuSnm7r4Ug9P2?cluster=devnet) |
| 12 | `reveal_bid` by bidder 2 (`51,200`, hash verified on-chain) | [`2V4tFbmF…NxybGCkB`](https://explorer.solana.com/tx/2V4tFbmF1ThxFVcTCJcdWKsttyGAuj5HsbRc2xTqTFSbj25q98p5PNFKHcLBhSYRFRK4epsKAB1feFgBNxybGCkB?cluster=devnet) |
| 13 | `reveal_bid` by bidder 3 (`45,900`, revealed honestly, `meets_tech_score = false`) | [`4gXmxfxi…tXubG34Y`](https://explorer.solana.com/tx/4gXmxfxiHJEAV37K3gTYPknMbCm1YWPYEcxa47yxZ1nSjoUtLBWB7dEUYjdvT9sS3EvLq9VHMuijY3tbtXubG34Y?cluster=devnet) |
| 14 | `finalize_tender` — winner `J3wewXfZ…` at `48,500`, runner-up `51,200` | [`2YcPsrHj…MT7zPtjN`](https://explorer.solana.com/tx/2YcPsrHjKMdL2c6G8njCbJCGKtgCV3zTA9Jd4Cq54bnRnqwxKS1dKDRawk9au5sss3EaXJUfVCZ3xHdNMT7zPtjN?cluster=devnet) |

## Open judging tenders (transactions)

- **Website redesign (`LowestBidWins`, [`6tmS5FbQ…`](https://explorer.solana.com/address/6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh?cluster=devnet)):**
  - `create_tender`: [`2bLoHeTw…HfmRoBqN`](https://explorer.solana.com/tx/2bLoHeTwTcUZBStxy4Fvq5sNiFNyNVMz4iDxisyhEpJDDnh6aHzC3HJvkv441rRRD551rWGvuWfoiws5HfmRoBqN?cluster=devnet)
  - `commit_bid` #1: [`2AFrpKKR…DbaP27a9`](https://explorer.solana.com/tx/2AFrpKKRrSsArSFrtwVmfQkv4skyZBbdL4kfcBd8YQ2oNZ23KXSs2F6gzw7EAdUHwJz3rHoweQ84rR3yDbaP27a9?cluster=devnet)
  - `commit_bid` #2: [`2Y9ZK2Ay…LPD37i8c`](https://explorer.solana.com/tx/2Y9ZK2AyJ7iyoUoKQDAt2zKoYQGvRJ9zadmM8Pbf8wYZ2zkaGuYwDk2vwVZYNY8e1sTiiztyvthRYJcKLPD37i8c?cluster=devnet)
  - `commit_bid` #3, placed through the web app by `E2E bidder 1`: [`2d4hmiJA…TN7jdXCL`](https://explorer.solana.com/tx/2d4hmiJAYATdjydkxJeSZ5zGEMwTWqnhw5ZbgMiQtkD1VqbqktKSxodkXx5GfkNCFEnm5dd6hgVt8Rx8TN7jdXCL?cluster=devnet)
- **Second-price Vickrey auction (`VickreySecondPrice`, [`9EfeYtBD…`](https://explorer.solana.com/address/9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh?cluster=devnet)):**
  - `create_tender`: [`62W8UwuN…dPd2dQAM`](https://explorer.solana.com/tx/62W8UwuN9Q8Jg6i3HRpZPiYk2GBuPRRUxTTKuE4sXoBCCvXLVvSnCGFHUW9heCbfLiCEbtAR7fztvLKcjPd2dQAM?cluster=devnet)
  - `commit_bid` #1: [`4uczSJT8…krWH3c9b`](https://explorer.solana.com/tx/4uczSJT8raKfgQBQoC22hogw8L7fNjqsZ6pL43oGiLkAEpc4wdw8tGuDy8Dz5BJfUmryFSTPm2Vw5CiCkrWH3c9b?cluster=devnet)
  - `commit_bid` #2: [`4XZtXH5r…RnNx8QMEc`](https://explorer.solana.com/tx/4XZtXH5r8wY6UzadBkn4jyXTdWqJgTJrCS7bwkp3gTvRLusZJKBcMES925ufZuj9ppe9uci4feQ9h7JRnNx8QMEc?cluster=devnet)

## Web app end-to-end run (scripted wallet)

On 29 Nov 2026, 00:31–00:51 UTC (03:31–03:51 EAT), the production build of the web app (`next build`, then `next start`) was driven in headless Chrome through its own `/devnet` pages. Every BidSeal transaction below was built, signed, sent and confirmed by the app's own code, and each one showed in the app with its signature and status. Each was simulated first, except the deliberate score-lock test (step 10), which the app sends without the pre-check so the refusal is recorded.

- **The wallet.** A small test script registers itself in each page as a wallet named "Phantom" through the Wallet Standard, the interface the real Phantom extension uses and the one BidSeal's wallet adapter detects (it also exposes `window.phantom.solana`). When the app asks for a signature, the serialized transaction goes to a Node process. That process checks it (the fee payer is that role's key and every instruction targets the BidSeal program), signs it, and sends it back. The secret keys never enter the page.
- **Not tested:** the Phantom extension's own approval popup, which cannot be automated here. A manual check with Phantom on devnet is still needed.
- **Wallets:** four builder-run demo keypairs (`E2E issuer`, `E2E auditor`, `E2E bidder 1`, `E2E bidder 2`; public keys [above](#demo-keys-public-keys-only)), each in its own isolated browser context. They were funded with 0.15 devnet SOL in total from the deployer wallet `HBbWM3Dh…`: issuer 0.05 SOL [`gt6c1WLp…vXqLWERK`](https://explorer.solana.com/tx/gt6c1WLpcjvN1yuergK18cMZkrFcHQECs6oPyqjhHohPV8ffGNzppK52Y91sbxxVWQXYLieKQU2VgmevXqLWERK?cluster=devnet), auditor 0.02 SOL [`4e4YWXRr…zDBT59kc`](https://explorer.solana.com/tx/4e4YWXRr3WUAXttrfoYmmNva2n8W9kkSJgjGASvHRmCtMrXAC6UGaq6YAK8Ft5sgAVPHv3iEFH7hmaywzDBT59kc?cluster=devnet), bidder-1 0.05 SOL [`28y5ioS1…rwVTMqzS`](https://explorer.solana.com/tx/28y5ioS1dji2qvY9VH8bvP4x6G47nCGQmEEX1n5UgGTDA3mq37VjNrMs6azxC6hJ4dRFzUS26fwDmXRBrwVTMqzS?cluster=devnet), bidder-2 0.03 SOL [`5b883PBZ…tJUc71ZF`](https://explorer.solana.com/tx/5b883PBZigBUHbmxTJfHfgp291riNSeeLrZ5mg67uPVHmjciPo9BQtgR3No2YxmLNtoBwkT7q1oKWcxvtJUc71ZF?cluster=devnet).
- **Result on devnet:** [`DTP7Zxzy…`](https://explorer.solana.com/address/DTP7Zxzy5en7VLxuxmUDgWCJz8E1igcfbSSaqaUneNSN?cluster=devnet) is `Finalized`: 2 sealed, 2 revealed, 1 eligible, winner `E2E bidder 1` at `4,200` (clearing `4,200`, no runner-up). The tender's on-chain activity card lists all 11 transactions, including the refused one with its decoded reason ([screenshot](e2e/13-tender-activity-from-devnet.png)).

### Bid on an open judging tender ([`6tmS5FbQ…`](https://explorer.solana.com/address/6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh?cluster=devnet))

From `/devnet` (wallet not connected, then connected), the test opened the tender from the "Open for bids" list and committed a sealed bid with `E2E bidder 1`: `commit_bid` [`2d4hmiJA…TN7jdXCL`](https://explorer.solana.com/tx/2d4hmiJAYATdjydkxJeSZ5zGEMwTWqnhw5ZbgMiQtkD1VqbqktKSxodkXx5GfkNCFEnm5dd6hgVt8Rx8TN7jdXCL?cluster=devnet). The price stays sealed: it is only in that wallet's private receipt, which is not in this repository.

On 29 Nov (about 04:40 EAT), while recording the demo video, `E2E bidder 2` committed one more sealed bid on the same tender from the production build: `commit_bid` [`4SHEnx9N…5iBgqA`](https://explorer.solana.com/tx/4SHEnx9NKsWZzbiajakVR6uPK7xQzs2YoH1EaHmsKMBBUZSuTSrBtjG2GRku8nbaVNQPeMQgVDCXPThfBh5iBgqA?cluster=devnet) (a scripted test wallet; the price stays sealed until the reveal window). The tender now holds 4 sealed bids.

### Full lifecycle in the browser: [`DTP7Zxzy…`](https://explorer.solana.com/address/DTP7Zxzy5en7VLxuxmUDgWCJz8E1igcfbSSaqaUneNSN?cluster=devnet) (run 3, uninterrupted)

| Step | Instruction & signer | Signature |
| :--- | :--- | :--- |
| 1 | `create_tender` at `/devnet/new` (E2E issuer): min technical score `60`, ceiling `10,000`, windows 3 / 2 / 3 min | [`2UYTNpxv…253t5Rck`](https://explorer.solana.com/tx/2UYTNpxvKLfvuNQrUeav2yK8ypb3dU464QTkRmGx6x4q3yoACSTLhT5MZwWTxdvkzXhgAUzCBZBEEmeS253t5Rck?cluster=devnet) |
| 2 | `commit_bid` (E2E bidder 1, sealed `4,200`) | [`2Lxuo2EU…qVnJwtYp`](https://explorer.solana.com/tx/2Lxuo2EUdLQBYmEhQjT4mifaJBWWHvCfUebtVGYXmf3DCfXoXA39iP9My8hWZDsn3xwNpZGtZiZzD1uHqVnJwtYp?cluster=devnet) |
| 3 | `commit_bid` (E2E bidder 2, sealed `3,900`) | [`5nuxhdjE…VgwiU4Kz`](https://explorer.solana.com/tx/5nuxhdjEHFD8wQABcdHWq1EWCJ7Sg6MjWUrL5o9f7a2sEFUpPHVEGW6C15KA7wcS4FNJmuJrKhuFKxPXVgwiU4Kz?cluster=devnet) |
| 4 | `propose_technical_score` `81` for bidder 1 (E2E issuer, prices still sealed) | [`3jeWfJbL…ocyXoH9c`](https://explorer.solana.com/tx/3jeWfJbLHHj1mYcdDv34ph38DxapV3ckuTq3LrFCkE7koro86d6b4Nx72CfqQjgVHH2QVMj6xnePE1ymocyXoH9c?cluster=devnet) |
| 5 | `propose_technical_score` `52` for bidder 2 (E2E issuer) | [`4QoY8F4K…zz6hZe7R`](https://explorer.solana.com/tx/4QoY8F4KDGrkn25noBcGy8q53mNKfnqngrZYQ3nYg7zCbn9TzHPxNGSSYLADAGXEh7RP3jGP4QbhfWF4zz6hZe7R?cluster=devnet) |
| 6 | `confirm_technical_score` `81` for bidder 1 (E2E auditor co-signs) | [`2Zw2vvGu…YNHbjQnn`](https://explorer.solana.com/tx/2Zw2vvGuqrg9M7tcNEK8Sg5xWkkCoeiRCqhmSSgrdcwVcxoynYP7vuFgAFDqYUHSHgup217N3Dp8FAkUYNHbjQnn?cluster=devnet) |
| 7 | `confirm_technical_score` `52` for bidder 2 (E2E auditor co-signs, below the `60` floor) | [`fQAyGRRE…GEz9jWsp`](https://explorer.solana.com/tx/fQAyGRRE718HCVn1cpQGGxysBvvDZZkQ5D2FohNA8QLpoLGvqVNutJJ5HnqdBaTdsyHwfZ27rb8pqemGEz9jWsp?cluster=devnet) |
| 8 | `reveal_bid` by E2E bidder 1 (`4,200`, seal checked on-chain) | [`2FoRxoVp…BbapKmcG`](https://explorer.solana.com/tx/2FoRxoVps6GnCviZBe27D2zfrdSciHBsaM4jhwKdwMyHahVAx4iw4axvxYKsgoxanziXqdsijJi1byZzBbapKmcG?cluster=devnet) |
| 9 | `reveal_bid` by E2E bidder 2 (`3,900`, `meets_tech_score = false`) | [`uV3cQGFa…hk3Cn6MF`](https://explorer.solana.com/tx/uV3cQGFaH56DzqPhiSGXcWsa5x3pjbFwAQvSrn1owJ25qMgEBW1hbxLTKL2gQUcwFvBHUV1XKJhoNSQhk3Cn6MF?cluster=devnet) |
| 10 | `propose_technical_score` `100` for bidder 2 after the reveal started (E2E issuer, the app's "Test the lock" button, sent without the pre-check) — **failed on-chain as intended:** `CannotScoreAfterRevealStart` (6016), nothing changed | [`2AT9vwPB…CqHEem4F`](https://explorer.solana.com/tx/2AT9vwPBz9NUebu6H9YtdRQrtxk4aWZaYfwrkT1wBEucVwtExqd2yM4cMvTDWoLvLSKxUPM2YaDXhdDVCqHEem4F?cluster=devnet) |
| 11 | `finalize_tender` (sent by E2E bidder 2; anyone may finalize) — winner E2E bidder 1 at `4,200`, 1 of 2 revealed bids eligible | [`RmwaHBfq…VziDNnkN`](https://explorer.solana.com/tx/RmwaHBfqBfgrov4e98ELy8F3n76c9wai2WYBtQMBhBJC9XFwQQuEFRBsrQgvAiuTt5DoTiAyJS95H3wVziDNnkN?cluster=devnet) |

### Earlier browser run: [`7UqKTQ2a…`](https://explorer.solana.com/address/7UqKTQ2aWtiwUMc9yhN8gFQ69LpmgBFfpSCPNVTkgdGf?cluster=devnet) (run 2)

This run paused after step 9 because the wallet bar stayed on a rate-limit status (bug 2 below). It was resumed on the fixed build, so its refused score change (step 10) landed after the reveal window had closed. The program refused it with the same error.

| Step | Instruction & signer | Signature |
| :--- | :--- | :--- |
| 1 | `create_tender` at `/devnet/new` (E2E issuer): min technical score `60`, ceiling `10,000`, windows 3 / 2 / 3 min | [`hWFxewZs…fNmBPw3h`](https://explorer.solana.com/tx/hWFxewZstov3rMr5KB91yHA6o1ZtyNoc1PHCskRz1TNAKe9WKYVayVDrvgedna8JH5aoh9UtiApr7GpfNmBPw3h?cluster=devnet) |
| 2 | `commit_bid` (E2E bidder 1, sealed `4,200`) | [`4g56s7oi…hab5LhpD`](https://explorer.solana.com/tx/4g56s7oiMPB4NXhFk2JiMgLEpadQ5wr8y6qWxBiUJrKv3WoxZ3U5qreRKpTuLczkhu9muSLPgE54i5Qvhab5LhpD?cluster=devnet) |
| 3 | `commit_bid` (E2E bidder 2, sealed `3,900`) | [`2xRUEWfN…3JXegYnD`](https://explorer.solana.com/tx/2xRUEWfNEpv1g5twdvnEvekzRmGYTTERuFzk7qfiu9z63S6n1UDox9vSYCnF7NvZo9eg4r2YGPxN3G1h3JXegYnD?cluster=devnet) |
| 4 | `propose_technical_score` `81` for bidder 1 (E2E issuer, prices still sealed) | [`3UHx7K2P…9bUbkiEU`](https://explorer.solana.com/tx/3UHx7K2Py6eaSMR5T3rAerHWzRpcoorrLK7FJjsS3pU5pxWMsSgkKayANyfggQs9YTMaFKCAW4uUugeC9bUbkiEU?cluster=devnet) |
| 5 | `propose_technical_score` `52` for bidder 2 (E2E issuer) | [`5nmVqZz5…sDUrk6pD`](https://explorer.solana.com/tx/5nmVqZz5ftpGJ2CnZJ836BHrt1ZWdqbpAq8KX2Cw7QCopn4FwSgjhftueUXEewFJosMS4Zxnb3khQpA8sDUrk6pD?cluster=devnet) |
| 6 | `confirm_technical_score` `81` for bidder 1 (E2E auditor co-signs) | [`4yioio6k…yWciK5TS`](https://explorer.solana.com/tx/4yioio6kSRzHq3EdnMzLHboEaU9Hubsuee4wJfbn8kPB8Rr2Rcc397NXYCfVG1KayGkC1UsJNBHqLMrqyWciK5TS?cluster=devnet) |
| 7 | `confirm_technical_score` `52` for bidder 2 (E2E auditor co-signs, below the `60` floor) | [`5mDBirbr…raHV3io3`](https://explorer.solana.com/tx/5mDBirbrLfKQ4Mw2cMBkdUekgMtBshCADjQfHwXLtKp27UKxw6pgrwoyWVfGUUjPbSdhpZyub7tRuCEdraHV3io3?cluster=devnet) |
| 8 | `reveal_bid` by E2E bidder 1 (`4,200`, seal checked on-chain) | [`4XRf2igU…dTsgKebW`](https://explorer.solana.com/tx/4XRf2igUBcjy6atk4xJwo29UaQuVf1JZRq7LyHQA7RofrnPM6KCKW6Hn6qwSFCM9MF4yeiHvnX4qVNQDdTsgKebW?cluster=devnet) |
| 9 | `reveal_bid` by E2E bidder 2 (`3,900`, `meets_tech_score = false`) | [`4Cko4TZY…nbEWYU34`](https://explorer.solana.com/tx/4Cko4TZYiXx6qpmVYLKK4FaqHYT1zecfmNHiqcBrFKfcUCWk1WcbUsBX6p3txZso4bJJHg2f944CjAHznbEWYU34?cluster=devnet) |
| 10 | `propose_technical_score` `100` for bidder 2 after the reveal started (E2E issuer, the app's "Test the lock" button, sent without the pre-check) — **failed on-chain as intended:** `CannotScoreAfterRevealStart` (6016), nothing changed | [`oxmykuX4…KpFezPvr`](https://explorer.solana.com/tx/oxmykuX4c64cCR9ijainAFkTWNB6QGRJhqEaSPZaLUu1M9sKD5nK36Ky7eE27Bffus5p9Sxg1HXgEdyKpFezPvr?cluster=devnet) |
| 11 | `finalize_tender` (sent by E2E bidder 2; anyone may finalize) — winner E2E bidder 1 at `4,200`, 1 of 2 revealed bids eligible | [`bSV8KZYf…Qxp8moCh`](https://explorer.solana.com/tx/bSV8KZYfkoW2jJXreNDyqqXpyjCRkQJQWA2dopLm4YAimgyLxC6VjZeQSwbfG7FbPFYMQDcasp1654eQxp8moCh?cluster=devnet) |

### Bugs found by this run (fixed in `app/components/DevnetProvider.tsx` and `DevnetWalletBar.tsx`)

1. **Hydration error on every `/devnet` page for visitors with Phantom installed.** The server rendered "Install Phantom", while the browser's first render already saw the Wallet Standard wallet and rendered "Connect Phantom". React reported error #418 and re-rendered the page. Wallets are now listed only after hydration. Checked in headless Chrome: `/`, `/devnet`, `/devnet/new` and a tender page now load without page errors, with and without a wallet.
2. **The cluster and program check never retried.** If the public RPC answered 429 during that one-time check, the wallet bar kept showing "rate-limiting" until a reload. The check, and the first clock sync, now retry with backoff (3 s, 6 s, 12 s, then up to 30 s).

The public devnet RPC answered HTTP 429 about 150 times during the 9-minute, four-wallet run. `@solana/web3.js` retried those calls automatically, and none of the 11 actions failed because of them. For a smoother public demo, set `NEXT_PUBLIC_DEVNET_RPC_URL` to a dedicated devnet RPC.

### Screenshots (`docs/e2e/`)

They show the app as it was during the run. Since then the header no longer shows the simulator's account controls on `/devnet` pages, and the home page leads to `/devnet` first.

- [`01-devnet-tenders-no-wallet.png`](e2e/01-devnet-tenders-no-wallet.png): `/devnet` before connecting: cluster and program checks, tenders read from devnet
- [`02-open-tenders-wallet-connected.png`](e2e/02-open-tenders-wallet-connected.png): scripted wallet connected as "Phantom", "Open for bids" filter
- [`03-judge-tender-page-connected.png`](e2e/03-judge-tender-page-connected.png): the open judging tender, connected
- [`04-judge-tender-commit-confirmed.png`](e2e/04-judge-tender-commit-confirmed.png): sealed bid committed: "Confirmed" with its signature, receipt saved, bid listed as sealed (the price line, which only the bidder's browser shows, is masked because this bid stays sealed until the reveal window)
- [`05-create-tender-form.png`](e2e/05-create-tender-form.png): `/devnet/new` filled in (auditor, minimum score 60, 3/2/3-minute windows)
- [`06-tender-created-issuer-view.png`](e2e/06-tender-created-issuer-view.png): tender created, issuer view, "Create tender: Confirmed"
- [`07-bidder-sealed-bid.png`](e2e/07-bidder-sealed-bid.png): bidder's sealed bid with commitment and receipt
- [`08-issuer-scores-proposed.png`](e2e/08-issuer-scores-proposed.png): issuer proposed blind scores 81 and 52
- [`09-auditor-scores-cosigned.png`](e2e/09-auditor-scores-cosigned.png): auditor co-signed both scores
- [`10-bids-revealed.png`](e2e/10-bids-revealed.png): reveal window: both bids revealed, 3,900 marked not eligible (co-signed 52 < 60)
- [`11-score-lock-refused-on-devnet.png`](e2e/11-score-lock-refused-on-devnet.png): "Test the lock": the late score change rejected by the program (`CannotScoreAfterRevealStart`), with its signature
- [`12-finalized-result.png`](e2e/12-finalized-result.png): finalized result: winner at 4,200, 2 sealed, 2 revealed, 1 eligible
- [`13-tender-activity-from-devnet.png`](e2e/13-tender-activity-from-devnet.png): the tender's 11 transactions read back from devnet, including the refused one
- [`14-devnet-list-after-run.png`](e2e/14-devnet-list-after-run.png): the list after the runs

## Re-running the seeder for the judging tenders

The judging tenders `6tmS5…` and `9EfeYt…` were seeded with label `v1`. Their seeded bids open only if the script is re-run during their reveal window, 1 Dec 18:15 UTC to 2 Dec 00:15 UTC. Re-running it after 00:15 UTC finalizes them. Run it from `app/`:

```sh
node scripts/seed-devnet.mjs --label v1 --only judges --judges-open-until 2026-12-01T18:00:00Z
```

The script finds the existing accounts and skips steps that are already done; `--dry-run` sends nothing. A Phantom bid placed by a judge opens only with that judge's own receipt.
