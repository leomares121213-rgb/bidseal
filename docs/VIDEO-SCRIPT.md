# BidSeal: demo video script (about 2:30)

Dev3pack's limit is **under 3 minutes, strictly**. This script runs about 2:30. To get under 2:00, cut scene 5 (attack tests). Every label below is copied from the app as of 29 Nov 2026; check them once before recording.

## Rules for the recording

- Show the **live devnet flow** first. Everything in scenes 2 and 3 is a real devnet transaction that opens on Solana Explorer.
- When the simulator is on screen, keep its yellow banner visible and say "simulator" out loud.
- Say no statistics. If you need one: "governments spend roughly 9.5 to 13 trillion dollars a year on public contracts" (sources in `docs/STORY.md`).
- Do not say: "Nobel-winning", "mathematically impossible", "trustless", "on-chain" about anything in the simulator, or any savings figure.

## Setup (before you press record)

1. Phantom: Settings → Developer Settings → turn on Testnet Mode and choose **Solana Devnet**. Use a wallet that is not one of the demo keys in `docs/PROOF.md`, and give it a little devnet SOL (https://faucet.solana.com, or **Try a 0.5 SOL airdrop** on `/devnet`).
2. Open the app ({{LIVE_URL}}, or `http://localhost:3005` after `cd app && npm run dev`) in a clean window at 1440×900.
3. Open `/simulator` and click the reset icon in the navbar (**Reset the simulator**; it appears only on simulator pages). The simulator clock only moves forward, so reset before every take.
4. In a second tab, open the finished devnet tender: `/devnet/6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5`.

## Scene 1 · 0:00–0:15 · The problem (home page)

- **On screen:** the hero, "Tenders with sealed prices and scores locked before opening."
- **Voiceover:** "In a tender, two classic ways to steer a contract are leaking rivals' prices before the deadline, and changing technical scores once prices are known. BidSeal is a Solana program that blocks both."

## Scene 2 · 0:15–0:55 · A real sealed bid with Phantom (`/devnet`)

- **On screen:**
  1. Click **Live on devnet (Phantom)**. Point at "RPC is devnet (genesis hash checked)".
  2. Open **Open for judges: website redesign (lowest price wins)** and click **Connect Phantom**.
  3. Under **Place a sealed bid**, type a price (for example `42000`), a line under **Your offer (sealed with the price)** and one under **Technical proposal summary (fingerprint published now)**.
  4. Click **Seal and commit with Phantom** and approve in Phantom. The status moves from "Waiting for your approval in Phantom…" to "Sending to devnet…" to confirmed.
  5. Save the receipt ("Committed. Now save your receipt."), then click the transaction link to open it on Solana Explorer.
- **Voiceover:** "This is the live flow on Solana devnet. My browser seals the price with a random 256-bit salt, and only a 32-byte fingerprint is sent. Phantom signs a real transaction to the BidSeal program, and here it is on Explorer. The receipt on my laptop is the only way to open my price later."

## Scene 3 · 0:55–1:35 · Scores locked before prices opened (finished devnet tender)

- **On screen:** the second tab (`/devnet/6LCZ7dvV…`).
  1. The three bids: scores 82, 74 and 55 (co-signed) against a minimum of 60.
  2. The 45,900 bid shows "Not eligible: co-signed technical score below the minimum".
  3. **Result (final, recorded on devnet):** winning bid 48,500, runner-up 51,200.
  4. Scroll to **On-chain activity for this tender** and open a "Confirm technical score" row (the auditor's co-signature) on Explorer.
- **Voiceover:** "This tender ran end to end on devnet, driven by our scripted demo keys. While every price was still sealed, the issuer proposed technical scores and a separate auditor co-signed them. The cheapest bid scored 55 against a minimum of 60, and that was signed before anyone could see a price. When bids opened, the program checked every seal against its fingerprint and recorded the winner at 48,500."

## Scene 4 · 1:35–2:00 · Trying to change a score after prices open

**Option A (devnet, preferred):** open `/devnet/DTP7Zxzy5en7VLxuxmUDgWCJz8E1igcfbSSaqaUneNSN` (from the home page: "Office laptops: the score-lock moment"). Scroll to **On-chain activity for this tender** and point at the **Propose technical score** row marked "Failed (rejected, nothing changed)" with "Technical scores are locked: the reveal phase has started. (CannotScoreAfterRevealStart)", then open it on Explorer. Voiceover: "This tender was run through the app's own pages by our scripted test wallet. After prices opened, the issuer tried to raise a score. The program rejected it, and the failed attempt stays on devnet for anyone to see."

**Option B (simulator):**

- **On screen:** `/tender/1` with the yellow "Simulator: runs in your browser, nothing is sent to Solana" banner.
  1. Click **Act as issuer**.
  2. In **Simulator clock, fast-forward to:**, click **Reveal**.
  3. On any sealed bid, click **Try to re-score after prices open**.
  4. The inline message: **Refused: CannotScoreAfterRevealStart (error 6016)** with "The BidSeal program has the same rule and error code."
- **Voiceover:** "Now the move BidSeal exists to stop. This is the simulator, in the browser, with the program's rules. Prices have opened, and the issuer tries to change a score. Refused: CannotScoreAfterRevealStart. Our Rust tests assert the same refusal against the compiled program."

## Scene 5 · 2:00–2:15 · Twelve rigging attempts (`/cheat`, simulator; optional)

- **On screen:** click **Run all 12 in the simulator**, then show "12 / 12 attacks refused by BidSeal's rules" and one card's "Also asserted on the compiled program: …" line.
- **Voiceover:** "Twelve rigging attempts, from the issuer bidding on its own tender to changing a price at reveal. They run here in the simulator, and each card names the Rust test that checks the same refusal on the compiled program."

## Scene 6 · 2:15–2:30 · Limits and close (home page)

- **On screen:** the "What it does not prevent" box, then the footer's "Program ID (devnet)" link.
- **Voiceover:** "What it does not stop: an issuer and auditor who collude, a supplier who seals several bids and opens only the best one, cartels, or a biased specification. Google sign-in through Pollar is a preview here. The program is live on devnet, and its address and source are in the README. This is BidSeal."

## After recording

- Check the length is under 3:00 (aim for 2:30).
- Upload, then put the link in `README.md` and `docs/SUBMISSION.md` (the `{{VIDEO_URL}}` placeholder).
