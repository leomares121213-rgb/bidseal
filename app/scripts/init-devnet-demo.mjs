#!/usr/bin/env node
/**
 * BidSeal — Solana Devnet Demo Tender Initializer
 *
 * Initializes two live showcase tenders on Solana Devnet once `bidseal.so` is deployed:
 *   1. Records-Only Reverse RFP (LowestBidWins, Blind Two-Envelope QCBS)
 *   2. Vickrey Second-Price Auction (VickreySecondPrice, Records-Only demo mode for instant judge testing)
 *
 * Usage (only run when ready to publish on Devnet):
 *   SOLANA_KEYPAIR=~/.config/solana/id.json node scripts/init-devnet-demo.mjs
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { Connection, Keypair, PublicKey, SystemProgram, clusterApiUrl } from "@solana/web3.js";
import { AnchorProvider, BN, Program } from "@anchor-lang/core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const idlPath = path.resolve(__dirname, "../lib/idl/bidseal.json");
const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));

const PROGRAM_ID = new PublicKey(idl.address);
const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || clusterApiUrl("devnet");
const KEYPAIR_PATH = (process.env.SOLANA_KEYPAIR || path.join(os.homedir(), ".config/solana/id.json")).replace(
  /^~/,
  os.homedir()
);

function sha256Bytes(text) {
  return Array.from(crypto.createHash("sha256").update(text, "utf8").digest());
}

function u64LeBuffer(value) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(value));
  return buf;
}

class NodeWallet {
  constructor(payer) {
    this.payer = payer;
    this.publicKey = payer.publicKey;
  }
  async signTransaction(tx) {
    tx.partialSign(this.payer);
    return tx;
  }
  async signAllTransactions(txs) {
    for (const tx of txs) tx.partialSign(this.payer);
    return txs;
  }
}

async function main() {
  if (!fs.existsSync(KEYPAIR_PATH)) {
    console.error(`Missing Solana keypair at ${KEYPAIR_PATH}. Set SOLANA_KEYPAIR=/path/to/keypair.json`);
    process.exit(1);
  }

  const secret = Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR_PATH, "utf8")));
  const issuer = Keypair.fromSecretKey(secret);
  const auditor = Keypair.generate();

  const connection = new Connection(RPC_URL, "confirmed");
  const programAccount = await connection.getAccountInfo(PROGRAM_ID);
  if (!programAccount || !programAccount.executable) {
    console.error(
      `Program ${PROGRAM_ID.toBase58()} is not deployed on ${RPC_URL} yet.\n` +
        `Deploy first from repo root: anchor deploy --provider.cluster devnet`
    );
    process.exit(1);
  }

  const provider = new AnchorProvider(connection, new NodeWallet(issuer), {
    commitment: "confirmed",
  });
  const program = new Program(idl, provider);

  const nowSec = Math.floor(Date.now() / 1000);
  const baseId = BigInt(nowSec);

  const demoTenders = [
    {
      tenderId: baseId,
      title: "Enterprise AI Compute Cluster Procurement (256x H200 GPUs)",
      mode: { lowestBidWins: {} },
      ceilingOrReserveAmount: new BN(180_000),
      minTechnicalScore: 70,
      revealStartOffsetSec: 3600 * 12,
      revealEndOffsetSec: 3600 * 36,
    },
    {
      tenderId: baseId + 1n,
      title: "Private 5G Industrial Spectrum Lease — Vickrey 2nd-Price Auction",
      mode: { vickreySecondPrice: {} },
      ceilingOrReserveAmount: new BN(200_000),
      minTechnicalScore: 0,
      revealStartOffsetSec: 3600 * 8,
      revealEndOffsetSec: 3600 * 32,
    },
  ];

  console.log(`Initializing ${demoTenders.length} BidSeal tenders on ${RPC_URL}...`);
  console.log(`Issuer:  ${issuer.publicKey.toBase58()}`);
  console.log(`Auditor: ${auditor.publicKey.toBase58()}\n`);

  for (const spec of demoTenders) {
    const [tenderPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("tender"),
        issuer.publicKey.toBuffer(),
        u64LeBuffer(spec.tenderId),
      ],
      PROGRAM_ID
    );

    const txSig = await program.methods
      .createRecordsTender(
        new BN(spec.tenderId.toString()),
        auditor.publicKey,
        spec.mode,
        sha256Bytes(spec.title),
        new BN(nowSec + spec.revealStartOffsetSec),
        new BN(nowSec + spec.revealEndOffsetSec),
        spec.ceilingOrReserveAmount,
        spec.minTechnicalScore,
        1
      )
      .accountsStrict({
        issuer: issuer.publicKey,
        tender: tenderPda,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    console.log(`✓ Created "${spec.title}"`);
    console.log(`  Tender ID : ${spec.tenderId.toString()}`);
    console.log(`  Tender PDA: https://explorer.solana.com/address/${tenderPda.toBase58()}?cluster=devnet`);
    console.log(`  Tx Sig    : https://explorer.solana.com/tx/${txSig}?cluster=devnet\n`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
