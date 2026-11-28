# BidSeal Protocol Specification (v2.2 — Pollar + Vickrey + minimum technical score)

**BidSeal** (`Program ID: 756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb`) is a sealed-bid (two-envelope) procurement and Vickrey (second-price) auction program on Solana, with an optional relayer path for **Pollar SDK `0.12.0`** Google sign-in accounts and per-bidder USDC bond deposit boxes. What each party must trust is in section 3.

---

## 1. On-Chain Accounts & PDAs

| Account | Seeds | Purpose |
| :--- | :--- | :--- |
| `Tender` | `["tender", issuer, tender_id_le]` | Stores immutable `requirements_hash`, `mode`, `min_technical_score`, `auditor`, optional Pollar `relayer`, deadlines, winner, runner-up, and Vickrey `clearing_amount`. |
| `Bid` | `["bid", tender, bidder]` | Stores `managed` flag (Pollar vs self-custody), 32-byte `commitment`, `technical_hash`, blind `0..=100` `tech_score`, disqualification state, revealed amount, and bond status. |
| `bond_box` | `["bond_box", tender, bidder]` | System PDA owning `ATA(bond_box, bond_mint)` where Pollar `sendPayment()` sends gasless USDC before `sweep_bonded_bid` moves it into the tender `vault`. Money that is never swept has no exit instruction yet (section 3.3, S3). |
| `vault` | `ATA(tender, bond_mint)` | Holds escrowed refundable SPL bid bonds; `bond_mint` is always `BOND_MINT` (devnet USDC). Only `claim_bond` (refund to the bidder's ATA) and `slash_unrevealed_bond` (burns the bond of a bid never revealed, after finalization) move funds out. |

---

## 2. Complete 16-Instruction Surface

1. `create_tender` — Records-only tender (`bond_amount = 0`). Each phase must last 60 s to 30 days (section 3.2).
2. `create_bonded_tender` — Bonded SPL escrow tender (`bond_amount > 0`); `bond_mint` must be `BOND_MINT`; the vault may already exist.
3. `commit_bid` — Self-custody wallet records-only commitment (`managed = false`). Replaces a relayer-created bid for the same key before the commit deadline.
4. `commit_bonded_bid` — Self-custody wallet bonded commitment (`managed = false`). Same replacement rule; keeps the bond already swept for that key.
5. `commit_managed_bid` — Pollar Google-account gasless records-only commitment (`managed = true`, relayer pays rent; the relayer submits the commitment computed in the vendor's browser).
6. `sweep_bonded_bid` — Pollar Google-account bonded commitment (`managed = true`; verifies `bond_box_ata.amount >= tender.bond_amount` and sweeps exactly `bond_amount` into `vault`).
7. `propose_technical_score` — Issuer proposes blind `0..=100` score + rubric hash before `reveal_start`; refused once the auditor has co-signed.
8. `confirm_technical_score` — Independent Auditor co-signs exact `(score, evidence_hash)` before `reveal_start`.
9. `propose_disqualification` — Issuer proposes blind disqualification reason hash before `reveal_start`.
10. `confirm_disqualification` — Independent Auditor co-signs exact `reason_hash` before `reveal_start`.
11. `reveal_bid` — Permissionless. Verifies the 150-byte `BIDSEAL_BID_V1` SHA-256 preimage, checks bounds & `min_technical_score`, and updates order-invariant winner, runner-up, and Vickrey clearing price.
12. `finalize_tender` — Permissionless finalization once `now >= reveal_deadline`.
13. `claim_bond` — Permissionless 100% refund strictly to `ATA(bidder, bond_mint)`.
14. `mark_unrevealed` — Permissionless forfeiture stamp for an unrevealed bid in a records-only tender (no penalty).
15. `slash_unrevealed_bond` — Permissionless slash of an unrevealed bid's bond (`bond > 0`); the bond is burned.
16. `cancel_tender` — Issuer cancellation strictly when `commit_count == 0`.

---

## 3. Security model and limits

This section describes the program source in `programs/bidseal` after the pre-deploy fixes of 29 Nov 2026 (review IDs S1, S2a, S5, S7, and burned slashes). Every attack below has a regression test in `programs/bidseal/tests/test_attacks.rs`; each test began as a proof of concept that succeeded against the unfixed program.

### 3.1 Who is trusted for what

| Party | Can | Cannot |
| :--- | :--- | :--- |
| Issuer | Create a tender; cancel it while it has zero bids; propose scores and disqualifications before `reveal_start`. | Score, disqualify or exclude a bidder alone; change a co-signed score; act on scores or disqualifications after `reveal_start`; receive slashed bonds; bid with the issuer key. |
| Auditor | Co-sign the issuer's exact score or disqualification before `reveal_start`. | Act without an issuer proposal; bid with the auditor key. |
| Issuer and auditor together | Exclude any bidder before prices open, with a co-signed score below the floor or a co-signed disqualification. This two-party power is intended; it is public (evidence and reason hashes) and happens while prices are still sealed. | Exclude, score or disqualify anyone once `reveal_start` passes. |
| Relayer (optional, Google/Pollar path) | Record managed bids for any key and pay their rent; sweep bond boxes. It chooses the commitment it records (S2b) and can refuse to submit a Google bid. | Open a bid differently from its recorded commitment; replace a bid its owner signed; receive bonds. |
| Anyone | Reveal a bid if they hold its receipt (amount, proposal hash, salt); finalize after `reveal_deadline`; trigger refunds (paid to the bidder only) and slashes (burned). | Open a seal without the receipt; redirect a refund. |
| USDC's freeze authority | Freeze the vault or a bidder's token account (the devnet USDC mint has a freeze authority), which blocks refunds and slashes for that tender. | Nothing else in the program. Records-only tenders hold no tokens. |
| Program upgrade authority | Replace the program if it is deployed upgradeable. Every rule here holds only while the deployed code is this code; check the upgrade authority on an explorer. | — |

### 3.2 Rules the program enforces

1. **Exclusion needs both officials (S1).** With `min_technical_score > 0`, a bid fails the floor only if the issuer and the auditor co-signed a score below it: `meets_tech_score = min_technical_score == 0 || !tech_scored || tech_score >= min_technical_score`. Unscored bids and bids with only the issuer's proposal stay eligible. A co-signed score is final: `propose_technical_score` then fails with `TechnicalScoreAlreadyConfirmed` (6042). Before confirmation the issuer may revise its proposal, and the auditor can confirm only the current one (`TechnicalScoreMismatch`, 6023).
2. **Permissionless reveal (S2a).** `reveal_bid` accepts any signer; the signer is only the fee payer. The commitment `SHA-256("BIDSEAL_BID_V1" || tender || bidder || amount_le || proposal_hash || salt)` binds the bid to its tender and bidder, so a reveal can only open it exactly as committed (`CommitmentMismatch`, 6029). A silent relayer can no longer strand a Google bid: the vendor, or anyone the vendor gives the receipt to, can reveal it.
3. **Slashed bonds are burned.** `slash_unrevealed_bond` burns `bid.bond_locked` from the vault, so the mint's supply drops by that amount and nobody, including the issuer, receives it. The issuer therefore gains nothing when a bid fails to open. The `UnrevealedForfeited` event's `slashed_amount` is the burned amount. Refunds (`claim_bond`) go only to `ATA(bidder, bond_mint)`.
4. **A squatted bid address is reclaimable (S5).** `commit_bid` and `commit_bonded_bid` use `init_if_needed` on `["bid", tender, bidder]`. If a bid already exists there, the signer (the key's owner) replaces it only when the relayer created it (`managed`), it is still `Committed`, and the commit window is open. The replacement sets `managed = false`, the new commitment and technical hash, and `committed_at` / `committed_slot` to the current time (the slot breaks price ties). It voids any proposed or co-signed score and any proposed disqualification of the replaced dossier, keeps a bond already swept for that key (no second bond is taken), and leaves `commit_count` unchanged. Any other existing bid, including a disqualified one, fails with `BidAlreadyCommitted` (6045). The relayer instructions still use `init`, so they cannot overwrite any bid (System program "account already in use", custom error 0).
5. **Phase lengths (S7).** The phases must be in order, `now < commit_deadline <= reveal_start < reveal_deadline` (`InvalidSchedule`, 6004). Each phase must last from 60 to 2,592,000 seconds (30 days), bounds included (`InvalidWindowLength`, 6043): commit (creation to `commit_deadline`), blind review (`commit_deadline` to `reveal_start`) and reveal (`reveal_start` to `reveal_deadline`). Anyone can therefore finalize a tender at most 90 days after its creation.
6. **One bond mint (S7).** `create_bonded_tender` accepts only `BOND_MINT = 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`, the devnet USDC mint (a classic SPL Token mint), and fails otherwise with `UnsupportedBondMint` (6044). An issuer can no longer bond a tender in a mint whose freeze authority it controls. For another cluster, change the constant in `constants.rs` and rebuild. Every other bonded instruction rejects a mint other than the tender's (`has_one = bond_mint`, Anchor error 2001 `ConstraintHasOne`).
7. **The vault cannot be blocked in advance (S7).** The vault is `init_if_needed` on the canonical `ATA(tender, BOND_MINT)`. A pre-created vault is reused after Anchor checks its mint, owner, token program and address. Tokens donated to a vault stay there and are credited to nobody.
8. **Unchanged rules.** Scoring and disqualification lock at `reveal_start`; no commit at or after `commit_deadline`; no reveal before `reveal_start` or at or after `reveal_deadline`; finalize only at or after `reveal_deadline`; cancel only with zero bids; the issuer and auditor keys cannot bid; the auditor cannot be the issuer.

### 3.3 Known limits (disclosed, not fixed)

- **S2b: the relayer chooses Google bids' commitments.** The program cannot check that the relayer passed on the commitment the vendor's browser computed. A dishonest relayer can record a different one; the vendor's receipt will then not open it, and in a bonded tender the bond is burned when slashed. A later fix would bind the bid to the vendor's own signature over its commitment. Live mode uses self-custody wallets (Phantom) and records-only tenders.
- **S3: bond boxes have no exit.** USDC sent to `ATA(["bond_box", tender, bidder], mint)` that is never swept cannot be moved by any instruction: the relayer refused to sweep, the payment came after the deadline, it exceeded `bond_amount`, the tender was cancelled, or the box was derived from an address that is not a tender. A later fix is a permissionless `reclaim_bond_box`. Do not send real USDC to bond boxes.
- **S4: last look and shill bids.** Reveals are optional and one at a time, so a party that commits several sealed prices from different keys can open only the one that best fits the prices already opened. In a Vickrey auction an issuer can raise the clearing price this way. It costs nothing in a records-only tender; in a bonded tender each unopened bid burns its bond. A later fix is timelock or MPC reveals.
- **The insider rule covers two keys.** `InsiderCannotBid` blocks the issuer and auditor keys only; other keys they control can bid.
- **Hiding depends on the salt.** A commitment hides the price only if the 32-byte salt is random and the receipt stays private. Anyone who obtains a receipt can open that bid once the reveal window starts.
- **A tender can end without a winner** if no eligible bid is revealed; `has_winner` is then `false`.

### 3.4 Error codes added by these fixes

| Code | Name | Returned by |
| :--- | :--- | :--- |
| 6042 | `TechnicalScoreAlreadyConfirmed` | `propose_technical_score` |
| 6043 | `InvalidWindowLength` | `create_tender`, `create_bonded_tender` |
| 6044 | `UnsupportedBondMint` | `create_bonded_tender` |
| 6045 | `BidAlreadyCommitted` | `commit_bid`, `commit_bonded_bid` |

`UnauthorizedRevealSigner` (6041) stays in the enum so that later codes keep their numbers, but no instruction returns it any more.

### 3.5 Tests

`anchor build && cargo test` runs 27 tests against the compiled `target/deploy/bidseal.so` in LiteSVM: 5 unit tests in `src/crypto.rs` and `src/lib.rs`, 11 lifecycle tests in `tests/test_bidseal.rs`, and 11 attack regression tests in `tests/test_attacks.rs`, named after their review IDs (`s1_…`, `s2_…`, `s2a_…`, `s3_…`, `s4_…`, `s5_…`, `s7_…`). The S3 and S4 tests pin the disclosed behaviour above, so any change to it is deliberate.
