# BidSeal: the problem, why blockchain, and the source behind each claim

Every number below has a public source you can check. If a claim has no source, it is not here.

## 1. The problem

In public tenders, a sealed bid is supposed to stay sealed until the deadline. But whoever runs the tendering system can read a sealed bid early and tip off a bidder who pays, or change a technical score after the prices are known. Those are the two classic ways to steer a contract that BidSeal targets:

1. **Price leaks before the deadline.** Someone with early access to the bids tells a favoured supplier what to beat.
2. **Score changes after prices are known.** Evaluators quietly adjust subjective technical scores once they can see who is cheapest.

The money at stake, in sourced numbers:

| Claim | Source |
| :--- | :--- |
| Public procurement averages **13–20% of a country's GDP**; global spend is **nearly US$9.5 trillion a year**. | World Bank, ["Global Public Procurement Database: Share, Compare, Improve!"](https://www.worldbank.org/en/news/feature/2020/03/23/global-public-procurement-database-share-compare-improve) (feature story, 23 Mar 2020). |
| Governments spend **about US$13 trillion a year** on public contracts. | Open Contracting Partnership and Spend Network, ["How governments spend: Opening up the value of global public procurement"](https://www.open-contracting.org/resources/how-governments-spend-opening-up-the-value-of-global-public-procurement/) (2020). |
| An estimated **10–25% of a public contract's value may be lost to corruption**. | UNODC, *Guidebook on Anti-Corruption in Public Procurement and the Management of Public Finances* (2013), which cites this range from earlier studies. Restated in Transparency International's [public procurement topic guide](https://knowledgehub.transparency.org/assets/uploads/kproducts/Public-procurement-topic-guide.pdf). |

The estimates differ in year and method (the World Bank's 2021 synthesis report, [*A Global Procurement Partnership for Sustainable Development*](https://documents1.worldbank.org/curated/en/173331642410951798/txt/Synthesis-Report.txt), puts 2019 spending at US$13 trillion, around 15% of global GDP), so we quote them as a range.

## 2. Why blockchain

Web2 portals can already seal bids. India's Central Public Procurement Portal runs on NIC's GePNIC software, which [encrypts bids with the buying department's certificate](https://eprocure.gov.in/cppp/sites/default/files/brochure/GePNIC_Brochure.pdf) so only the designated bid openers can decrypt them at opening time. The difference is who you have to trust. In those systems the buyer's officials hold the decryption keys and the portal operator holds the database, so everyone has to trust both.

BidSeal needs no trusted operator:

- **No master key.** Each price is sealed as a commitment in the bidder's own browser, and it can be opened only with its own receipt, which stays with the bidder. No one can open a bid before the deadline.
- **Rules fixed at creation.** The award mode, minimum technical score, auditor and deadlines are written on chain when the tender is created.
- **Public code, public record.** The seals, the co-signed scores and the award are recorded on Solana, and the program computes the result, so anyone can check it without trusting whoever ran the tender.

## 3. The solution: design choices and where they come from

### Sealed bids (commit, then reveal)

- The bidder's browser computes `SHA-256("BIDSEAL_BID_V1" ‖ tender ‖ bidder ‖ amount_u64_le ‖ proposal_hash ‖ salt)`. That is 14 + 32 + 32 + 8 + 32 + 32 = **150 bytes**. Only the 32-byte hash is published.
- **Hiding:** a random 256-bit salt means the price cannot be guessed from the hash, even though prices fall in a small range.
- **Binding:** opening the seal with a different price would require a SHA-256 collision.
- **Bound to the bidder:** the bidder's key is inside the sealed bytes, so a copied hash cannot be opened by anyone else.
- The bytes are identical in Rust (`compute_bid_commitment` in `programs/bidseal/src/crypto.rs`) and TypeScript (`app/lib/crypto.ts`). A Rust test writes the shared vector in `docs/seal-test-vector.json`, and the TypeScript tests check both seal implementations in the app against it.

### A minimum technical score, then the price

- **What the code does.** Technical scores are settled while every price is sealed. When prices open, a bid with a co-signed score below the minimum cannot win, and the best eligible price wins.
- **Closest procurement method.** This works like the World Bank's *Least-Cost Based Selection* for consulting services: proposals must reach a minimum technical score, and the lowest price among them wins. It is **not** Quality and Cost-Based Selection, which weights quality against price; BidSeal does not weight anything.
- **Two-envelope in the plain sense.** The technical "envelope" is scored before the price "envelope" is opened.
- **Who signs.** The issuer proposes a 0–100 score with a fingerprint of the evaluation note. A different key, the auditor, must co-sign the same score and fingerprint, and only before `reveal_start`. A co-signed score is final.
- **Exclusion needs both officials.** Only a score that both sign below the minimum excludes a bid; an unscored bid stays eligible (review fix S1). Disqualifications also need both signatures.

### Award rules

- **Three modes:** lowest price wins (procurement), highest price wins, and a **second-price (Vickrey) auction**, where the highest valid bid wins and pays the second-highest valid bid (or the reserve, if only one bid is valid).
- **Source:** William Vickrey, "Counterspeculation, Auctions, and Competitive Sealed Tenders", *The Journal of Finance* 16(1): 8–37 (1961). When bidders know their own value for a single item, bidding that true value is a weakly dominant strategy in this auction.
- **Reveal order does not change the result.** The program updates the winner, runner-up and price as each bid opens. The Rust unit test `vickrey_second_price_is_order_invariant_across_all_permutations` checks all **3! = 6 reveal orders** of three bids against `compute_clearing_amount`.

### Bonds (in the program and the simulator)

- A bonded tender holds each bidder's USDC bond in a program-owned vault.
- A bidder who reveals, or is disqualified before reveal, gets the bond back with `claim_bond`, and only to their own token account.
- A bond that is never revealed is **burned** by `slash_unrevealed_bond`. Nobody receives it, so neither the issuer nor anyone else profits from a bid that stays sealed.
- The live devnet flow uses records-only tenders (`bond_amount = 0`), so no tokens move.

### Red-flag heuristics and the JSON export (simulator only)

- `app/lib/analytics.ts` runs five BidSeal checks: few eligible bids, a large gap between #1 and #2, losing bids within 1.5% of each other, an abnormally low bid, and many bids never revealed.
- They are inspired by the checklist in the OECD's *Guidelines for Fighting Bid Rigging in Public Procurement* (2009). The abnormally-low check compares with EU Directive 2014/24/EU, Article 69.
- The thresholds are our own choices; the checks flag patterns for a person to review.
- The JSON export uses field names inspired by the Open Contracting Data Standard (OCDS).

## 4. What's next

- **Google sign-in through Pollar**, so bidders without a crypto wallet can take part.
- **USDC bid bonds in the live devnet flow**, already implemented and tested in the program and run in the simulator.
- **An independent audit** before any mainnet tender.
