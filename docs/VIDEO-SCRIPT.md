# BidSeal: demo video script

Dev3pack requires the video to run **under 3 minutes, strictly**. The story runs in this order: the problem, why blockchain, the solution, then the live proof on devnet. The voiceover lines below are the exact cues from the video's storyboard, and the burned-in captions use the same words. Every label below is copied from the app as of 29 Nov 2026; check them once before recording.

## Rules for the recording

- After the three opening cards, show the **live devnet flow**. Every step in scenes 4, 5 and 6 is a real devnet transaction that opens on Solana Explorer.
- When the simulator is on screen, keep its yellow banner visible and say "simulator" out loud.
- Say no statistics. If you need one: "governments spend roughly 9.5 to 13 trillion dollars a year on public contracts" (sources in `docs/STORY.md`).
- Do not say: "Nobel-winning", "mathematically impossible", "trustless", "on-chain" about anything in the simulator, or any savings figure.

## Setup (before you press record)

1. Phantom: Settings → Developer Settings → turn on Testnet Mode and choose **Solana Devnet**. Use a wallet that is not one of the demo keys in `docs/PROOF.md`, and give it a little devnet SOL (https://faucet.solana.com, or **Try a 0.5 SOL airdrop** on `/devnet`).
2. Open the app (https://bidseal.vercel.app, or `http://localhost:3005` after `cd app && npm run dev`) in a clean window at 1440×900.
3. Open `/simulator` and click the reset icon in the navbar (**Reset the simulator**; it appears only on simulator pages). The simulator clock only moves forward, so reset before every take.
4. In other tabs, open the two finished devnet tenders: `/devnet/DTP7Zxzy5en7VLxuxmUDgWCJz8E1igcfbSSaqaUneNSN` (the score-lock moment) and `/devnet/6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5` (reveal and finalize).

## Scene 1 · The problem

- **On screen:** the hook card, its lines appearing with the voice.
- **Voiceover:**
  - "In public tenders, a sealed bid is supposed to stay sealed."
  - "But whoever runs the system can read a rival's price early and tip off a bidder who pays,"
  - "or change a technical score after the prices are known."

## Scene 2 · Why blockchain

- **On screen:** a "Why blockchain" card in the same style as the hook card, with three short lines appearing with the voice: **No trusted operator** / **Bids sealed until the deadline** / **Results computed by public code, on a public record**.
- **Voiceover:**
  - "Today's e-tendering systems ask everyone to trust whoever runs the server."
  - "On a blockchain, bids, timestamps and rules live in public code and records,"
  - "so no one can open a bid before the deadline or quietly rewrite the result."

## Scene 3 · The solution: BidSeal

- **On screen:** the home page, "Tenders with sealed prices and scores locked before opening."
- **Voiceover:**
  - "BidSeal is sealed-bid procurement on Solana: an Anchor program, live on devnet."
  - "Each price is sealed in the bidder's browser, technical scores lock before any price opens,"
  - "and the program itself picks the winner."

## Scene 4 · Live on devnet: commit a sealed bid (`/devnet`)

- **On screen:**
  1. Click **Live on devnet (Phantom)**. Point at "RPC is devnet (genesis hash checked)".
  2. Open **Open for judges: website redesign (lowest price wins)** and click **Connect Phantom** (label the wallet "demo wallet on devnet").
  3. Under **Place a sealed bid**, type a price (for example `42000`), a line under **Your offer (sealed with the price)** and one under **Technical proposal summary (fingerprint published now)**.
  4. Click **Seal and commit with Phantom**. The status moves from "Waiting for your approval in Phantom…" to "Sending to devnet…" to confirmed.
  5. Save the receipt ("Committed. Now save your receipt."), then click the transaction link and hold on Solana Explorer.
- **Voiceover:**
  - "This is the live app on Solana devnet. It checks the network and the program first."
  - "Bidders connect a Phantom wallet; here, a demo wallet on devnet."
  - "I open a real tender and type a price."
  - "My browser seals it into a SHA-256 commitment with a random salt."
  - "The wallet signs, and the app shows the transaction signature and its status."
  - "Only that sealed commitment goes on chain."
  - "Here is the same transaction on Solana Explorer."

## Scene 5 · The score-lock moment (`/devnet/DTP7Zxzy…`)

- **On screen:** the tender "Office laptops: the score-lock moment" (from the home page). Scroll to **On-chain activity for this tender**: the issuer's proposed and the auditor's co-signed scores, then the **Propose technical score** row marked "Failed (rejected, nothing changed)" with "Technical scores are locked: the reveal phase has started. (CannotScoreAfterRevealStart)". Open it on Explorer.
- **Voiceover:**
  - "Now the score-lock moment."
  - "This tender ran end to end through the app on devnet."
  - "While every price was sealed, the issuer proposed technical scores and a separate auditor co-signed them."
  - "After the reveal started, the issuer tried to change a score."
  - "The program refused: CannotScoreAfterRevealStart."
  - "The failed transaction stays on devnet for anyone to check."

## Scene 6 · Reveal and finalize (`/devnet/6LCZ7dvV…`)

- **On screen:**
  1. The three bids: co-signed scores 82, 74 and 55 against a minimum of 60.
  2. The 45,900 bid shows "Not eligible: co-signed technical score below the minimum".
  3. **Result (final, recorded on devnet):** winning bid 48,500, runner-up 51,200.
  4. Open the finalize transaction on Solana Explorer.
- **Voiceover:**
  - "This finished tender ran on devnet."
  - "At the reveal, each bidder opened their price, and the program checked it against the sealed commitment."
  - "The cheapest bid had a co-signed score below the minimum, so it could not win."
  - "Then anyone could finalize, and the program computed the winner on chain: 48,500."
  - "The finalize transaction is on Solana Explorer, like every other step."

## Scene 7 · Simulator (`/simulator`)

- **On screen:** the simulator with its yellow "Simulator: runs in your browser, nothing is sent to Solana" banner visible.
- **Voiceover:**
  - "A separate simulator runs only in the browser, with nothing on chain,"
  - "to try bonded bids and second-price Vickrey auctions."

## Scene 8 · End card

- **On screen:** BidSeal, the program ID `756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb` (Solana devnet) and the links.
- **Voiceover:** "BidSeal: sealed prices, locked scores, and every step on Solana devnet."

## After recording

- Check that the exported file is under 3:00.
- Upload, then put the link in `README.md` and `docs/SUBMISSION.md` (the `https://youtu.be/GSqSuuRUj0A` placeholder).
