# BidSeal — Economic Research, Primary Citations & Design Rationale

Every number, auction mechanism, and procurement standard referenced in BidSeal is grounded in peer-reviewed economic literature and multilateral procurement standards.

---

## 1. The Global Procurement Leak (\$9.5T–\$13T Market)

| Metric | Range / Estimate | Primary Source |
| :--- | :--- | :--- |
| **Global public procurement size** | **13%–20% of global GDP** (~**\$9.5T–\$13T / year**) | World Bank, *Global Public Procurement Database (GPPD)* (2020); Open Contracting Partnership, *How Governments Spend: Opening Up the Value of Global Public Procurement* (2020) |
| **Share of government spending** | **~29% of total general government expenditure** across OECD members | OECD, *Government at a Glance 2023* — Public Procurement Chapter |
| **Estimated losses to corruption & bid rigging** | **10%–25% of contract value** on average | OECD, *Preventing Corruption in Public Procurement* (2016); UNODC, *Guidebook on Anti-Corruption in Public Procurement* |
| **Price reduction from transparent e-procurement & collusion checks** | **6%–15% average cost savings** | OECD, *Recommendation of the Council on Fighting Bid Rigging in Public Procurement* (2012 / updated 2023) |

### Why Centralized E-Procurement Portals Still Leak
Enterprise procurement platforms (SAP Ariba, Coupa, Bonfire, Jaggaer) store encrypted or plaintext supplier bids inside vendor-controlled relational databases where:
1. Database administrators, cloud operators, or compromised insider accounts hold decryption keys or table access prior to bid opening.
2. Evaluation committee members can retroactively adjust subjective technical scores ("Envelope 1") after peeking at financial bids ("Envelope 2") to steer awards toward favored suppliers.

---

## 2. Three Institutional Foundations Built Into BidSeal

### A. Cryptographic Sealed-Bid Commitments (`BIDSEAL_BID_V1`)
Instead of encrypting bids to an operator's key (which can be leaked or subpoenaed early), BidSeal uses **hiding and binding SHA-256 commitments** over a strict 150-byte canonical layout (`programs/bidseal/src/crypto.rs`):
- **Hiding:** Adding a uniform 256-bit CSPRNG salt (`[u8; 32]`) makes brute-forcing a supplier's bid price computationally infeasible (`2^256` search space), even though realistic contract prices span a small numeric range.
- **Binding:** Finding two distinct `(amount, salt, technical_hash)` tuples with the same SHA-256 digest requires breaking collision resistance (`2^128` work).

### B. Nobel-Winning Vickrey Second-Price Auctions (1961 / 1996)
- **Primary Source:** William Vickrey, *"Counterspeculation, Auctions, and Competitive Sealed Tenders,"* *Journal of Finance* 16(1), 8–37 (1961) — awarded the **1996 Nobel Memorial Prize in Economic Sciences**.
- **Why it matters:** In first-price auctions, bidders shade their bids based on guesswork — creating massive advantage for insiders who illegally learn the runner-up's bid. In a **Vickrey second-price sealed auction** (`ProcurementMode::VickreySecondPrice`), bidding one's **true valuation** is a weakly dominant strategy, and the winner pays the `#2` runner-up price (or the issuer's reserve if only one qualified bidder reveals).
- **Order-invariant on-chain proof:** `programs/bidseal/src/crypto.rs` (`compute_vickrey_clearing`) and property tests across all `4! = 24` reveal permutations prove that reveal order cannot alter the winner or clearing price.

### C. World Bank Two-Envelope QCBS & OECD Collusion Screening
- **Two-Envelope Quality & Cost-Based Selection (QCBS):** Modeled on the *World Bank Procurement Regulations for IPF Borrowers* (Two-Envelope Process). Envelope 1 (`technical_hash` + `0..=100` score) must be co-signed by **both** the Issuer and an Independent Auditor (`auditor != issuer`) **strictly before `reveal_start`**. Once `Clock >= reveal_start`, technical scores freeze permanently (`CannotScoreAfterRevealStart`).
- **OECD Statistical Red Flags & OCDS 1.1.5:** Post-reveal, `app/lib/analytics.ts` screens revealed bids against *OECD Guidelines for Fighting Bid Rigging* indicators (low coefficient of variation `< 2%`, sub-`1.5%` winning margins, cover-bidding outliers, and ghosted commitment suppression) and exports compliant **Open Contracting Data Standard (OCDS 1.1.5)** JSON release packages.

---

## 3. Honest Scope Caveats

1. **Pre-bid cartel coordination:** Cryptography eliminates insider bid peeking and post-reveal technical rigging, not secret phone calls between suppliers prior to submitting commitments. BidSeal addresses pre-bid cartels diagnostically via automated OECD red-flag alerts rather than claiming cryptography alone solves human collusion.
2. **Active reveal window:** Suppliers (or the gasless Pollar relayer once handed the supplier's sealed receipt) must reveal within `[reveal_start, reveal_deadline)`, incentivized by automatic SPL USDC bid-bond forfeiture (`forfeit_unrevealed_bond`).
