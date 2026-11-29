# BidSeal: operations runbook

How to verify BidSeal locally, use the live devnet flow, reproduce the devnet deployment and seed data, and deploy the web app. Never print or commit secret keys: pass keypair **file paths** to commands and keep `.env` files out of git.

## 1. Verify locally (no keys needed)

```bash
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.avm/bin:$PATH"

# Program: build, then the Rust unit tests and the LiteSVM tests that load target/deploy/bidseal.so
anchor build && cargo test

# App: lint (ESLint with eslint-config-next), type check, the Vitest suite (counts in the README's Tests table), production build
cd app
npm install
npm run lint && npx tsc --noEmit && npm test && npm run build
npm run dev        # http://localhost:3005
```

- Toolchain used: Anchor 1.1.2, Solana CLI 3.1.10, Rust 1.89.0 (`rust-toolchain.toml`), Node 24.
- `npm run check-idl` checks the app's IDL copy (`app/lib/idl/bidseal.json`) against the TypeScript instruction builders and the simulator's error names and codes; `npm run sync-idl` refreshes the copy after `anchor build`.
- With no keys at all, the live devnet pages (`/devnet`) still read public devnet data, and the simulator works everywhere else.

## 2. Use the live devnet flow (`/devnet`)

1. Install Phantom. In Settings → Developer Settings, turn on Testnet Mode and choose **Solana Devnet**.
2. Get a little devnet SOL from https://faucet.solana.com, or click **Try a 0.5 SOL airdrop** on `/devnet` (the public faucet is often rate-limited).
3. Open `/devnet`. Browse tenders without a wallet; connect Phantom to create a tender, bid, score, reveal or finalize.
4. Every action shows its signature and a Solana Explorer link. Tenders made here are records-only (`bond_amount = 0`): no tokens move, and devnet SOL has no monetary value.

To try every role yourself, use three Phantom accounts: one issuer, one auditor (it must differ from the issuer) and at least one bidder. The issuer and auditor wallets cannot bid; other wallets they control can. With only two accounts, click **No second wallet? Use a random auditor address** on `/devnet/new`: nobody holds that key, so no score can be co-signed on that tender and every bid stays eligible.

## 3. The devnet deployment (already done)

| Item | Value |
| :--- | :--- |
| Program ID | `756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb` (keypair: `target/deploy/bidseal-keypair.json`) |
| ProgramData | `ECBjjPE9EUuzxQ3Rw3T6Rh5zu5D7N3diNnt8RKb3iw4d`, 471,312 bytes, last deployed in slot 527,364,324 |
| Upgrade authority | `HBbWM3DhCEpwm6MkM1MptfxKVR6NPcrdRTP89G24QgC2` |
| Binary | SHA-256 `eed24fba83191bcc363e5d02c102e3b143208e49f13516371114771fdbad70be` (`target/deploy/bidseal.so`) |

Check it yourself:

```bash
solana program show 756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb --url devnet
solana program dump 756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb /tmp/bidseal-devnet.so --url devnet
shasum -a 256 /tmp/bidseal-devnet.so target/deploy/bidseal.so
```

To upgrade it later, build first, then deploy with the upgrade authority's keypair file. About 2.4 devnet SOL stays locked as rent in the ProgramData account (`solana program show` reports the balance), and an upgrade needs roughly that much again while the new binary sits in a buffer account:

```bash
anchor build
solana program deploy target/deploy/bidseal.so \
  --program-id target/deploy/bidseal-keypair.json \
  --upgrade-authority /path/to/upgrade-authority.json \
  --keypair /path/to/funded-payer.json \
  --url devnet
```

Use a dedicated, hand-funded deployer key so other projects' wallets are untouched.

## 4. Seed demo tenders (`app/scripts/seed-devnet.mjs`)

The tenders and transactions in [`PROOF.md`](PROOF.md) were created by this script with generated demo keys, not by outside users.

```bash
cd app
node scripts/seed-devnet.mjs --dry-run                              # print the plan, send nothing
node scripts/seed-devnet.mjs --funder /path/to/funded-key.json      # create or continue the demo tenders
```

- It generates the issuer, auditor and bidder keys in `~/.config/solana/bidseal-demo-*.json` if they are missing (chmod 600) and prints only public keys.
- It checks the devnet genesis hash before sending anything, and it can be re-run: it finds the same accounts and skips finished steps. Run it again after a reveal window opens to reveal the seeded bids, and after it closes to finalize.
- `npm run seed-devnet -- --dry-run` runs the same script through npm. The older `init-devnet-demo.mjs` (review finding B1) has been removed.

## 5. Google sign-in through Pollar (preview only)

Google sign-in is a **preview** in BidSeal:

- Without keys, the sign-in dialog creates a simulator account and no Google login happens.
- With `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` set (and `POLLAR_SECRET_KEY` for `/api/pollar/verify`), Google sign-in uses your Pollar address, but bids still run in the simulator. This path has not been tested with live keys.
- BidSeal **never** sends a Pollar payment: there is no `sendPayment` call (see `app/components/PollarLayer.tsx`). USDC sent to a bond box that is never swept has no exit (review finding S3), so do not send real USDC to bond boxes.
- The relayer API (`/api/pollar/relay`) answers `503 RELAY_DISABLED` unless the server sets `POLLAR_RELAY_ENABLED=true`. Leave it off. If enabled, the relayer chooses the commitment it records for a Google bidder (S2b) and pays rent from its own SOL (S6).

## 6. Deploy the web app (Vercel)

1. Set the project's **Root Directory** to `app`.
2. Set `NEXT_PUBLIC_APP_URL` to the production URL so link previews (og:image) use absolute URLs. On Vercel, `VERCEL_PROJECT_PRODUCTION_URL` is used if it is unset.
3. Optional: `NEXT_PUBLIC_RPC_URL` (defaults to `https://api.devnet.solana.com`) and `NEXT_PUBLIC_PROGRAM_ID` (defaults to the program above). The public devnet RPC rate-limits each IP (about 10 `getTransaction` calls per 10 seconds), so for the demo set `NEXT_PUBLIC_DEVNET_RPC_URL` to a dedicated devnet RPC; the `/devnet` pages refuse to send if its genesis hash is not devnet's.
4. For the public demo, do **not** set `RELAYER_SECRET_KEY` or `POLLAR_RELAY_ENABLED`. Pollar keys are optional and keep the Google path a preview.
5. After deploying, open `/devnet` and check that the wallet bar shows "RPC is devnet (genesis hash checked)" and "Program deployed".
