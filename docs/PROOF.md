# BidSeal: devnet proof

Real transactions on Solana devnet, executed on 28 Nov 2026 between 21:38 and 21:46 UTC (29 Nov 00:38 to 00:46 EAT) against the deployed BidSeal program (`756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb`) by `app/scripts/seed-devnet.mjs`. Every link opens Solana Explorer on devnet. All seeded tenders are records-only (`bond_amount = 0`); no tokens move.

> **These are not real external companies.** `issuer`, `auditor`, `bidder 1`, `bidder 2` and `bidder 3` are demo keypairs generated and run from our machine so judges can inspect a complete on-chain tender end to end and place sealed bids into non-empty open tenders with Phantom.

## Deployed program verification

- **Program ID:** [`756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb`](https://explorer.solana.com/address/756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb?cluster=devnet)
- **ProgramData:** [`ECBjjPE9EUuzxQ3Rw3T6Rh5zu5D7N3diNnt8RKb3iw4d`](https://explorer.solana.com/address/ECBjjPE9EUuzxQ3Rw3T6Rh5zu5D7N3diNnt8RKb3iw4d?cluster=devnet), deployed in slot `527,364,324` (`471,312` bytes).
- **Upgrade authority:** `HBbWM3DhCEpwm6MkM1MptfxKVR6NPcrdRTP89G24QgC2` (disclosed in the README's trust model).
- **Binary parity:** `solana program dump` matches `target/deploy/bidseal.so` byte for byte (`SHA-256: eed24fba83191bcc363e5d02c102e3b143208e49f13516371114771fdbad70be`), the exact binary that passed all 27 Rust tests (5 unit + 22 LiteSVM integration and attack tests).

## Seeded tenders on devnet

| Tender | Mode & rules | Address | App path | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Demo: office IT support 2027 (lowest compliant price)** (`v2`, full two-envelope run) | `LowestBidWins`, ceiling `60,000`, min blind technical score `60` | [`6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5`](https://explorer.solana.com/address/6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5?cluster=devnet) | `/devnet/6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5` | **Finalized** — 3 sealed, 3 co-signed blind scores (`82`, `74`, `55 < 60`), 3 revealed; bidder 3's lower `45,900` bid was excluded by the blind `55 < 60` score, so bidder 1 won at **`48,500`** (runner-up `51,200`) |
| **Open for judges: website redesign (lowest price wins)** | `LowestBidWins`, ceiling `50,000`, open until `2026-12-01T18:00:00Z` | [`6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh`](https://explorer.solana.com/address/6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh?cluster=devnet) | `/devnet/6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh` | **Active (Open for Phantom bids)** — 2 seeded sealed bids (`0` revealed) |
| **Open for judges: second-price (Vickrey) auction of a test item** | `VickreySecondPrice`, reserve `100`, open until `2026-12-01T18:00:00Z` | [`9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh`](https://explorer.solana.com/address/9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh?cluster=devnet) | `/devnet/9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh` | **Active (Open for Phantom bids)** — 2 seeded sealed bids (`0` revealed) |
| **Earlier demo run (`v1`)** | `LowestBidWins`, ceiling `60,000`, min score `60` | [`74CgAM6fxAHGBZersY9XdV8Cs4PrjZbKugGu3ZTgbuHi`](https://explorer.solana.com/address/74CgAM6fxAHGBZersY9XdV8Cs4PrjZbKugGu3ZTgbuHi?cluster=devnet) | `/devnet/74CgAM6fxAHGBZersY9XdV8Cs4PrjZbKugGu3ZTgbuHi` | **Finalized** — bidder 3 stayed unscored before `reveal_start` (proving S1: unscored bids are not excluded), revealed `45,900`, and won (`45,900`, runner-up `48,500`) |

## Demo keys (public keys only)

- **Issuer:** `5jPWrPZ8CwAsgRK1hY8FTeMdXfU1b3vMdbMywEvsEYju`
- **Auditor:** `EjWzaJYAFnV2NNfDw7u3KZCq4yRSiCHRJCnpqwEGNGdG`
- **Bidder 1:** `J3wewXfZtE1Quy3C1au5SVxQoRbW2MHaiuSHU4wZqJ8f`
- **Bidder 2:** `8MLCbRSoSJFwzwRnHaJ29YYGcFhceYQRACpkpMjAsMxr`
- **Bidder 3:** `5pxy9tgVVDSywz8q1AnW38K4EiYPH8CphmL5Mv2qAyG2`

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
- **Second-price Vickrey auction (`VickreySecondPrice`, [`9EfeYtBD…`](https://explorer.solana.com/address/9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh?cluster=devnet)):**
  - `create_tender`: [`62W8UwuN…dPd2dQAM`](https://explorer.solana.com/tx/62W8UwuN9Q8Jg6i3HRpZPiYk2GBuPRRUxTTKuE4sXoBCCvXLVvSnCGFHUW9heCbfLiCEbtAR7fztvLKcjPd2dQAM?cluster=devnet)
  - `commit_bid` #1: [`4uczSJT8…krWH3c9b`](https://explorer.solana.com/tx/4uczSJT8raKfgQBQoC22hogw8L7fNjqsZ6pL43oGiLkAEpc4wdw8tGuDy8Dz5BJfUmryFSTPm2Vw5CiCkrWH3c9b?cluster=devnet)
  - `commit_bid` #2: [`4XZtXH5r…RnNx8QMEc`](https://explorer.solana.com/tx/4XZtXH5r8wY6UzadBkn4jyXTdWqJgTJrCS7bwkp3gTvRLusZJKBcMES925ufZuj9ppe9uci4feQ9h7JRnNx8QMEc?cluster=devnet)
