# BidSeal Protocol Specification (v2.1 — Pollar + Vickrey + QCBS + Blinks)

**BidSeal** (`Program ID: 756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb`) is a cryptographically sealed two-envelope procurement and Vickrey auction protocol on Solana with native **Pollar SDK `0.12.0`** Google Sign-In and trustless per-bidder USDC bond deposit boxes.

---

## 1. On-Chain Accounts & PDAs

| Account | Seeds | Purpose |
| :--- | :--- | :--- |
| `Tender` | `["tender", issuer, tender_id_le]` | Stores immutable `requirements_hash`, `mode`, `min_technical_score`, `auditor`, optional Pollar `relayer`, deadlines, winner, runner-up, and Vickrey `clearing_amount`. |
| `Bid` | `["bid", tender, bidder]` | Stores `managed` flag (Pollar vs self-custody), 32-byte `commitment`, `technical_hash`, blind `0..=100` `tech_score`, disqualification state, revealed amount, and bond status. |
| `bond_box` | `["bond_box", tender, bidder]` | System PDA owning `ATA(bond_box, bond_mint)` where Pollar `sendPayment()` sends gasless USDC before `sweep_bonded_bid` moves it into the tender `vault`. |
| `vault` | `ATA(tender, bond_mint)` | Holds escrowed refundable SPL bid bonds; only `claim_bond` (to bidder's ATA) or `slash_unrevealed_bond` (ghosts after finalization) can move funds out. |

---

## 2. Complete 16-Instruction Surface

1. `create_tender` — Records-only tender (`bond_amount = 0`).
2. `create_bonded_tender` — Bonded SPL escrow tender (`bond_amount > 0`).
3. `commit_bid` — Self-custody wallet records-only commitment (`managed = false`).
4. `commit_bonded_bid` — Self-custody wallet bonded commitment (`managed = false`).
5. `commit_managed_bid` — Pollar Google-account gasless records-only commitment (`managed = true`, relayer pays rent; price remains client-sealed).
6. `sweep_bonded_bid` — Pollar Google-account trustless bonded commitment (`managed = true`; verifies `bond_box_ata.amount >= tender.bond_amount` and sweeps into `vault`).
7. `propose_technical_score` — Issuer proposes blind `0..=100` score + rubric hash before `reveal_start`.
8. `confirm_technical_score` — Independent Auditor co-signs exact `(score, evidence_hash)` before `reveal_start`.
9. `propose_disqualification` — Issuer proposes blind disqualification reason hash before `reveal_start`.
10. `confirm_disqualification` — Independent Auditor co-signs exact `reason_hash` before `reveal_start`.
11. `reveal_bid` — Verifies 150-byte `BIDSEAL_BID_V1` SHA-256 preimage, checks bounds & `min_technical_score`, and updates order-invariant winner, runner-up, and Vickrey clearing price.
12. `finalize_tender` — Permissionless finalization once `now >= reveal_deadline`.
13. `claim_bond` — Permissionless 100% refund strictly to `ATA(bidder, bond_mint)`.
14. `mark_unrevealed` — Permissionless ghost-bidder forfeiture stamp (`bond = 0`).
15. `slash_unrevealed_bond` — Permissionless ghost-bidder SPL bond slash (`bond > 0`).
16. `cancel_tender` — Issuer cancellation strictly when `commit_count == 0`.
