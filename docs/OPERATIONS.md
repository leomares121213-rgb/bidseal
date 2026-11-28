# BidSeal — Operations & Deployment Runbook

This guide covers local verification, configuring **Pollar Test Mode (`0.12.0`)**, deploying the 16-instruction Solana Anchor program to Devnet when ready, and deploying the Next.js web application to Vercel.

---

## 1. Zero-Setup Local Verification (Offline / No Keys Needed)

BidSeal runs out-of-the-box in **Interactive Protocol Mode** with full Pollar Google onboarding preview, gasless `bond_box` PDA simulation, and all 31 automated tests:

```bash
# 1. Compile the Solana BPF binary & run all 16 Rust + LiteSVM integration tests
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"
anchor build && cargo test

# 2. Sync IDL, run all 15 Vitest suites, TypeScript check, and production build
cd app
npm run sync-idl
npm test && npx tsc --noEmit && npm run build

# 3. Launch at http://localhost:3005
npm run dev
```

---

## 2. Enabling Live Pollar Google Sign-In & Gasless USDC (`dashboard.pollar.xyz`)

1. Sign in to [dashboard.pollar.xyz](https://dashboard.pollar.xyz) and create an application in **Test Mode (Solana Devnet)**.
2. Enable **Google** under *Authentication Providers* and whitelist:
   - `http://localhost:3005`
   - Your production Vercel domain (e.g. `https://bidseal.vercel.app`)
3. Enable **Sponsored Gas (Solana Devnet)** so `sendPayment({ chain: "SOLANA" })` covers transaction fees for zero-SOL Google accounts.
4. Copy `app/.env.example` to `app/.env.local` and populate your keys:

```env
NEXT_PUBLIC_RPC_URL=https://api.devnet.solana.com
NEXT_PUBLIC_PROGRAM_ID=756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb
NEXT_PUBLIC_USDC_MINT=4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU
NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY=pub_testnet_...
POLLAR_SECRET_KEY=sec_testnet_...
POLLAR_SERVER_URL=https://server.api.pollar.xyz
RELAYER_SECRET_KEY=
NEXT_PUBLIC_APP_URL=http://localhost:3005
```

When `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` is set, `PollarLayer.tsx` automatically switches from preview onboarding to `<PollarProvider apiKey={...}>` (`@pollar/react@0.12.0`).

---

## 3. Deploying `bidseal` to Solana Devnet (When Ready)

> **Wallet Safety Note:** Deploying a ~330 KB BPF program on Solana Devnet temporarily locks ~2.3 devnet SOL as rent-exempt program storage. Use a dedicated deployer keypair so shared wallets remain untouched.

```bash
# 1. Generate a dedicated BidSeal deployer keypair & fund on Devnet
solana-keygen new -o ~/.config/solana/bidseal-deployer.json
solana airdrop 3 --keypair ~/.config/solana/bidseal-deployer.json --url devnet

# 2. Build & deploy the verified BPF binary (756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb)
anchor build
anchor deploy --provider.cluster devnet --provider.wallet ~/.config/solana/bidseal-deployer.json

# 3. Generate a dedicated Pollar relayer keypair (~0.2 SOL) for gasless sweep_bonded_bid & reveal
solana-keygen new -o ~/.config/solana/bidseal-relayer.json
solana airdrop 1 --keypair ~/.config/solana/bidseal-relayer.json --url devnet
# Add RELAYER_SECRET_KEY=$(cat ~/.config/solana/bidseal-relayer.json) to app/.env.local

# 4. Seed two live showcase tenders on Devnet and print Explorer proof links
cd app
SOLANA_KEYPAIR=~/.config/solana/bidseal-deployer.json npm run init-devnet
```

---

## 4. Deploying the Web App to Vercel

1. Set the Vercel **Root Directory** to `app`.
2. Add the environment variables from `app/.env.local` (`NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY`, `POLLAR_SECRET_KEY`, `RELAYER_SECRET_KEY`, `NEXT_PUBLIC_APP_URL`).
3. Deploy — `/actions.json`, `/api/actions/tender`, `/api/pollar/verify`, `/api/pollar/bond-box`, `/api/pollar/relay`, `/opengraph-image`, and `/awards/[id]` PDF certificates work immediately on Vercel's Node runtime.
