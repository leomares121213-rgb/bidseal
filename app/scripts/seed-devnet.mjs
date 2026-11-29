#!/usr/bin/env node
/**
 * BidSeal devnet seeder (records-only tenders, self-custody bidders). Run with `npm run seed-devnet` or `node scripts/seed-devnet.mjs`.
 *
 * What it does (every step is a real devnet transaction; every signature is printed):
 *   (a) "demo": a short-window tender driven end to end: 3 sealed bids, technical scores
 *       proposed by the issuer and co-signed by the auditor, reveals, finalize.
 *   (b) "judges": tenders whose bidding stays open through Sunday 29 Nov 2026
 *       07:00-14:00 UTC (10:00-17:00 EAT), reveals after, so judges can bid with Phantom.
 *       Two demo bidders place sealed bids so the tenders are not empty; re-run the script
 *       after the reveal opens to reveal them, and after it closes to finalize.
 *
 * Re-runnable: tender ids are derived from --label, salts from each bidder's key, so a
 * re-run finds the same accounts and skips finished steps.
 *
 * Usage (from app/):
 *   node scripts/seed-devnet.mjs [--funder ~/.config/solana/<funded-key>.json] [options]
 *
 * Keys (generated if missing, chmod 600; only public keys are printed):
 *   --key-dir DIR          default ~/.config/solana
 *   --issuer PATH          default <key-dir>/bidseal-demo-issuer.json
 *   --auditor PATH         default <key-dir>/bidseal-demo-auditor.json
 *   --bidders P1,P2,P3     default <key-dir>/bidseal-demo-bidder-{1,2,3}.json
 *   --funder PATH          optional funded key that tops up the demo keys (never printed)
 *
 * Options:
 *   --only demo|judges|all (default all)      --label v1 (change to create fresh tenders)
 *   --commit-sec 150 --review-sec 60 --reveal-sec 150   (demo tender windows)
 *   --judges-open-until 2026-11-29T14:00:00Z  --judges-review-min 15  --judges-reveal-hours 6
 *   --no-wait        do not sleep through the demo tender's phases
 *   --dry-run        print the plan, send nothing
 *   --rpc URL        default https://api.devnet.solana.com (must be devnet: genesis hash is checked)
 *   --program ID     default: address in lib/idl/bidseal.json
 *   --app-url URL    print full links to the app (e.g. https://bidseal.vercel.app)
 *   --allow-localnet allow a localhost RPC (testing against solana-test-validator only)
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const web3 = require("@solana/web3.js");
const anchor = require("@anchor-lang/core");
const { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } = web3;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IDL = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../lib/idl/bidseal.json"), "utf8"));
const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const BID_COMMIT_DOMAIN = Buffer.from("BIDSEAL_BID_V1", "utf8");
const LAMPORTS_PER_SOL = 1_000_000_000;

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests; no network)
// ---------------------------------------------------------------------------

export function sha256(...parts) {
  const h = crypto.createHash("sha256");
  for (const p of parts) h.update(typeof p === "string" ? Buffer.from(p, "utf8") : Buffer.from(p));
  return h.digest();
}

export function u64Le(value) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(value));
  return b;
}

/** SHA-256("BIDSEAL_BID_V1" || tender || bidder || amount u64 LE || proposal_hash || salt), as in lib/crypto.ts. */
export function bidCommitment(tender, bidder, amount, proposalHash, salt) {
  return sha256(BID_COMMIT_DOMAIN, tender.toBytes(), bidder.toBytes(), u64Le(amount), proposalHash, salt);
}

/** Deterministic tender id for (label, kind): first 8 bytes of a hash, little-endian. */
export function seedTenderId(label, kind) {
  return sha256(`bidseal-seed:${label}:${kind}`).readBigUInt64LE(0);
}

/** Deterministic, secret salt: only the holder of the bidder key can recompute it. */
export function seedSalt(bidderSecretKey, tender) {
  return sha256("bidseal-seed-salt:", bidderSecretKey, tender.toBytes());
}

export function findTenderPda(programId, issuer, tenderId) {
  return PublicKey.findProgramAddressSync([Buffer.from("tender"), issuer.toBytes(), u64Le(tenderId)], programId)[0];
}

export function findBidPda(programId, tender, bidder) {
  return PublicKey.findProgramAddressSync([Buffer.from("bid"), tender.toBytes(), bidder.toBytes()], programId)[0];
}

function flattenAccounts(items) {
  return items.flatMap((item) => ("accounts" in item ? flattenAccounts(item.accounts) : [item]));
}

let ixCoder;
let accCoder;

/** IDL-driven instruction: args encoded by Anchor's coder, account order and flags from the IDL. */
export function buildIx(programId, name, args, accounts) {
  ixCoder ??= new anchor.BorshInstructionCoder(IDL);
  const ix = IDL.instructions.find((i) => i.name === name);
  if (!ix) throw new Error(`IDL has no instruction ${name}`);
  const keys = flattenAccounts(ix.accounts).map((acc) => {
    const pubkey = accounts[acc.name] ?? (acc.address ? new PublicKey(acc.address) : null);
    if (!pubkey) throw new Error(`${name}: missing account "${acc.name}"`);
    return { pubkey, isSigner: Boolean(acc.signer), isWritable: Boolean(acc.writable) };
  });
  for (const key of Object.keys(accounts)) {
    if (!flattenAccounts(ix.accounts).some((a) => a.name === key)) throw new Error(`${name}: IDL has no account "${key}"`);
  }
  return new TransactionInstruction({ programId, keys, data: ixCoder.encode(name, args) });
}

export function decodeAccount(name, data) {
  accCoder ??= new anchor.BorshAccountsCoder(IDL);
  return accCoder.decode(name, data);
}

function bn(value) {
  return new anchor.BN(value.toString());
}

export function createTenderArgs(spec, auditor) {
  return {
    args: {
      tender_id: bn(spec.tenderId),
      auditor,
      relayer: PublicKey.default,
      title: spec.title,
      currency: spec.currency,
      requirements_hash: Array.from(sha256(spec.requirements)),
      mode: { [spec.mode]: {} },
      min_amount: bn(spec.minAmount ?? 0n),
      max_amount: bn(spec.maxAmount ?? 0n),
      min_technical_score: spec.minTechnicalScore ?? 0,
      commit_deadline: bn(spec.commitDeadline),
      reveal_start: bn(spec.revealStart),
      reveal_deadline: bn(spec.revealDeadline),
    },
  };
}

// ---------------------------------------------------------------------------
// CLI plumbing
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const out = { flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out.flags.add(key);
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function expandHome(p) {
  return p.replace(/^~(?=$|\/)/, os.homedir());
}

function loadOrCreateKeypair(file, label) {
  const resolved = expandHome(file);
  if (fs.existsSync(resolved)) {
    const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(resolved, "utf8"))));
    console.log(`  ${label.padEnd(10)} ${kp.publicKey.toBase58()}  (${resolved})`);
    return kp;
  }
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const kp = Keypair.generate();
  fs.writeFileSync(resolved, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600, flag: "wx" });
  fs.chmodSync(resolved, 0o600);
  console.log(`  ${label.padEnd(10)} ${kp.publicKey.toBase58()}  (generated ${resolved}, chmod 600)`);
  return kp;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function explorerTx(sig, cluster) {
  return `https://explorer.solana.com/tx/${sig}?cluster=${cluster}`;
}

function explorerAddress(addr, cluster) {
  return `https://explorer.solana.com/address/${addr}?cluster=${cluster}`;
}

function errorName(code) {
  return IDL.errors?.find((e) => e.code === code);
}

function describeTxError(err, logs) {
  const custom = err?.InstructionError?.[1]?.Custom;
  if (typeof custom === "number") {
    const e = errorName(custom);
    if (e) return `${e.name} (${custom}): ${e.msg}`;
    return `custom program error ${custom}`;
  }
  const fromLogs = (logs ?? []).join("\n").match(/Error Code: (\w+)\. Error Number: (\d+)\. Error Message: ([^\n]+)/);
  if (fromLogs) return `${fromLogs[1]} (${fromLogs[2]}): ${fromLogs[3]}`;
  return JSON.stringify(err);
}

class Chain {
  constructor(connection, cluster, dryRun) {
    this.connection = connection;
    this.cluster = cluster;
    this.dryRun = dryRun;
    this.signatures = [];
  }

  async now() {
    const info = await this.connection.getAccountInfo(web3.SYSVAR_CLOCK_PUBKEY, "confirmed");
    return Number(info.data.readBigInt64LE(32));
  }

  async send(label, instructions, payer, extraSigners = []) {
    if (this.dryRun) {
      console.log(`    [dry-run] ${label}`);
      return null;
    }
    for (let attempt = 1; attempt <= 3; attempt++) {
      const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash("confirmed");
      const tx = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(...instructions);
      tx.sign(payer, ...extraSigners);
      const raw = tx.serialize();
      let signature;
      try {
        signature = await this.connection.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 3 });
      } catch (err) {
        const logs = err?.logs ?? (typeof err?.getLogs === "function" ? await err.getLogs(this.connection).catch(() => []) : []);
        const sim = err?.transactionError ?? err?.message;
        throw new Error(`${label} rejected: ${describeTxError(sim?.InstructionError ? sim : null, logs) || err.message}\n${(logs ?? []).slice(-6).join("\n")}`);
      }
      const started = Date.now();
      while (Date.now() - started < 90_000) {
        const { value } = await this.connection.getSignatureStatuses([signature]);
        const status = value[0];
        if (status?.err) {
          const txInfo = await this.connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }).catch(() => null);
          throw new Error(`${label} failed on-chain: ${describeTxError(status.err, txInfo?.meta?.logMessages)}\n  ${explorerTx(signature, this.cluster)}`);
        }
        if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
          console.log(`    ✓ ${label}\n      ${signature}\n      ${explorerTx(signature, this.cluster)}`);
          this.signatures.push({ label, signature });
          return signature;
        }
        if ((Date.now() - started) % 4000 < 1100) {
          this.connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
        }
        const height = await this.connection.getBlockHeight("confirmed");
        if (height > lastValidBlockHeight) break;
        await sleep(1000);
      }
      console.log(`    … ${label}: not confirmed in time (attempt ${attempt}); retrying with a fresh blockhash`);
    }
    throw new Error(`${label}: could not confirm after 3 attempts`);
  }

  async account(name, address) {
    const info = await this.connection.getAccountInfo(address, "confirmed");
    if (!info) return null;
    return decodeAccount(name, info.data);
  }
}

function variantOf(value) {
  return typeof value === "string" ? value : Object.keys(value ?? {})[0];
}

// ---------------------------------------------------------------------------
// Tender plans
// ---------------------------------------------------------------------------

const DEMO_OFFERS = [
  { amount: 48_500n, offer: "Full IT support, 4h on-site response, 12 months", technical: "Team of 6, ISO 27001, 3 similar contracts", score: 82 },
  { amount: 51_200n, offer: "IT support with remote-first helpdesk, 12 months", technical: "Team of 4, ISO 9001, 2 similar contracts", score: 74 },
  { amount: 45_900n, offer: "IT support, business hours only, 12 months", technical: "Team of 2, no certification, 1 similar contract", score: 55 },
];

function planTenders(opts, chainNow) {
  const plans = [];
  if (opts.only === "all" || opts.only === "demo") {
    const createdAt = chainNow;
    plans.push({
      kind: "demo",
      title: "Demo: office IT support 2027 (lowest compliant price)",
      currency: "USDC",
      mode: "LowestBidWins",
      requirements:
        "BidSeal demo tender. Office IT support for 12 months. Minimum technical score 60, scored blind by the issuer and co-signed by the auditor before any price opens.",
      minAmount: 0n,
      maxAmount: 60_000n,
      minTechnicalScore: 60,
      commitDeadline: createdAt + opts.commitSec,
      revealStart: createdAt + opts.commitSec + opts.reviewSec,
      revealDeadline: createdAt + opts.commitSec + opts.reviewSec + opts.revealSec,
      bids: DEMO_OFFERS.map((o, i) => ({ bidderIndex: i, ...o })),
      scores: true,
      wait: opts.wait,
    });
  }
  if (opts.only === "all" || opts.only === "judges") {
    const commitDeadline = opts.judgesOpenUntil;
    const revealStart = commitDeadline + opts.judgesReviewMin * 60;
    const revealDeadline = revealStart + Math.round(opts.judgesRevealHours * 3600);
    plans.push({
      kind: "judges-procurement",
      title: "Open for judges: website redesign (lowest price wins)",
      currency: "USDC",
      mode: "LowestBidWins",
      requirements:
        "BidSeal judging tender. Redesign of a five-page website. Anyone with Phantom on devnet may place one sealed bid per wallet. Records-only: no funds move.",
      minAmount: 0n,
      maxAmount: 50_000n,
      minTechnicalScore: 0,
      commitDeadline,
      revealStart,
      revealDeadline,
      bids: [
        { bidderIndex: 0, amount: 18_400n, offer: "Seeded demo bid A", technical: "Seeded demo dossier A" },
        { bidderIndex: 1, amount: 21_750n, offer: "Seeded demo bid B", technical: "Seeded demo dossier B" },
      ],
      scores: false,
      wait: false,
    });
    plans.push({
      kind: "judges-vickrey",
      title: "Open for judges: second-price (Vickrey) auction of a test item",
      currency: "USDC",
      mode: "VickreySecondPrice",
      requirements:
        "BidSeal judging auction. Highest sealed bid wins and pays the second-highest bid (reserve 100). Records-only: no funds move.",
      minAmount: 100n,
      maxAmount: 0n,
      minTechnicalScore: 0,
      commitDeadline,
      revealStart,
      revealDeadline,
      bids: [
        { bidderIndex: 1, amount: 640n, offer: "Seeded demo bid C", technical: "Seeded demo dossier C" },
        { bidderIndex: 2, amount: 515n, offer: "Seeded demo bid D", technical: "Seeded demo dossier D" },
      ],
      scores: false,
      wait: false,
    });
  }
  for (const plan of plans) plan.tenderId = seedTenderId(opts.label, plan.kind);
  return plans;
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

async function advanceTender(chain, programId, plan, keys, chainNow) {
  const { issuer, auditor, bidders } = keys;
  const tenderPda = findTenderPda(programId, issuer.publicKey, plan.tenderId);
  let tender = await chain.account("Tender", tenderPda);

  if (!tender) {
    if (chainNow >= plan.commitDeadline) {
      console.log(`    skip: bidding would already be closed (${new Date(plan.commitDeadline * 1000).toISOString()}); not creating`);
      return { tenderPda, done: true };
    }
    await chain.send(
      `create_tender "${plan.title}"`,
      [
        buildIx(programId, "create_tender", createTenderArgs(plan, auditor.publicKey), {
          issuer: issuer.publicKey,
          tender: tenderPda,
          system_program: SystemProgram.programId,
        }),
      ],
      issuer,
    );
    if (chain.dryRun) return { tenderPda, done: true };
    tender = await chain.account("Tender", tenderPda);
  } else {
    console.log(`    tender exists (status ${variantOf(tender.status)}, ${tender.commit_count} bids)`);
  }

  const schedule = {
    commit: Number(tender.commit_deadline.toString()),
    revealStart: Number(tender.reveal_start.toString()),
    revealEnd: Number(tender.reveal_deadline.toString()),
  };
  const status = variantOf(tender.status);
  if (status !== "Active") return { tenderPda, done: true, status };

  const now = await chain.now();
  // Bids
  for (const bidPlan of plan.bids) {
    const bidder = bidders[bidPlan.bidderIndex];
    if (!bidder) continue;
    const bidPda = findBidPda(programId, tenderPda, bidder.publicKey);
    const bid = await chain.account("Bid", bidPda);
    bidPlan.bidPda = bidPda;
    bidPlan.bidder = bidder;
    bidPlan.proposalHash = sha256(bidPlan.offer);
    bidPlan.salt = seedSalt(bidder.secretKey, tenderPda);
    bidPlan.commitment = bidCommitment(tenderPda, bidder.publicKey, bidPlan.amount, bidPlan.proposalHash, bidPlan.salt);
    bidPlan.onChain = bid;
    if (!bid && now < schedule.commit) {
      await chain.send(
        `commit_bid by bidder ${bidPlan.bidderIndex + 1} (sealed ${bidPlan.amount} ${plan.currency})`,
        [
          buildIx(
            programId,
            "commit_bid",
            { commitment: Array.from(bidPlan.commitment), technical_hash: Array.from(sha256(bidPlan.technical)) },
            { bidder: bidder.publicKey, tender: tenderPda, bid: bidPda, system_program: SystemProgram.programId },
          ),
        ],
        bidder,
      );
      bidPlan.onChain = await chain.account("Bid", bidPda);
    }
  }

  // Blind technical scores (issuer proposes, auditor co-signs) before the reveal opens.
  if (plan.scores && (await chain.now()) < schedule.revealStart) {
    for (const bidPlan of plan.bids) {
      if (!bidPlan.onChain || variantOf(bidPlan.onChain.status) !== "Committed" || bidPlan.score === undefined) continue;
      const evidence = Array.from(sha256(`Evaluation of bidder ${bidPlan.bidderIndex + 1}: ${bidPlan.technical}`));
      if (!bidPlan.onChain.tech_score_proposed) {
        await chain.send(
          `propose_technical_score ${bidPlan.score} for bidder ${bidPlan.bidderIndex + 1} (issuer)`,
          [
            buildIx(programId, "propose_technical_score", { score: bidPlan.score, evidence_hash: evidence }, {
              issuer: issuer.publicKey,
              tender: tenderPda,
              bid: bidPlan.bidPda,
            }),
          ],
          issuer,
        );
        bidPlan.onChain = await chain.account("Bid", bidPlan.bidPda);
      }
      if (bidPlan.onChain?.tech_score_proposed && !bidPlan.onChain.tech_scored) {
        await chain.send(
          `confirm_technical_score ${bidPlan.onChain.proposed_tech_score} for bidder ${bidPlan.bidderIndex + 1} (auditor)`,
          [
            buildIx(
              programId,
              "confirm_technical_score",
              { score: bidPlan.onChain.proposed_tech_score, evidence_hash: Array.from(bidPlan.onChain.tech_score_evidence_hash) },
              { auditor: auditor.publicKey, tender: tenderPda, bid: bidPlan.bidPda },
            ),
          ],
          auditor,
        );
        bidPlan.onChain = await chain.account("Bid", bidPlan.bidPda);
      }
    }
  }

  // Reveals
  const nowReveal = await chain.now();
  if (nowReveal >= schedule.revealStart && nowReveal < schedule.revealEnd) {
    for (const bidPlan of plan.bids) {
      if (!bidPlan.onChain || variantOf(bidPlan.onChain.status) !== "Committed") continue;
      if (!Buffer.from(bidPlan.onChain.commitment).equals(bidPlan.commitment)) {
        console.log(`    skip reveal for bidder ${bidPlan.bidderIndex + 1}: on-chain seal differs from this script's values`);
        continue;
      }
      await chain.send(
        `reveal_bid by bidder ${bidPlan.bidderIndex + 1} (${bidPlan.amount} ${plan.currency})`,
        [
          buildIx(
            programId,
            "reveal_bid",
            { amount: bn(bidPlan.amount), proposal_hash: Array.from(bidPlan.proposalHash), salt: Array.from(bidPlan.salt) },
            { signer: bidPlan.bidder.publicKey, bidder: bidPlan.bidder.publicKey, tender: tenderPda, bid: bidPlan.bidPda },
          ),
        ],
        bidPlan.bidder,
      );
    }
  }

  // Finalize (permissionless; the issuer pays the fee here)
  const nowFinal = await chain.now();
  if (nowFinal >= schedule.revealEnd) {
    await chain.send(
      "finalize_tender",
      [buildIx(programId, "finalize_tender", {}, { caller: issuer.publicKey, tender: tenderPda })],
      issuer,
    );
    return { tenderPda, done: true, status: "Finalized" };
  }

  const nextAt = [schedule.commit, schedule.revealStart, schedule.revealEnd].find((t) => t > nowFinal);
  return { tenderPda, done: false, nextAt, schedule };
}

async function ensureFunding(chain, keys, plans, funder) {
  const conn = chain.connection;
  const tenderRent = await conn.getMinimumBalanceForRentExemption(430);
  const bidRent = await conn.getMinimumBalanceForRentExemption(290);
  const fee = 10_000;
  const need = new Map();
  const add = (kp, lamports) => need.set(kp, (need.get(kp) ?? 0) + lamports);
  add(keys.issuer, 5_000_000);
  add(keys.auditor, 2_000_000);
  for (const plan of plans) {
    add(keys.issuer, tenderRent + fee * 10);
    for (const bid of plan.bids) {
      const kp = keys.bidders[bid.bidderIndex];
      if (kp) {
        add(kp, bidRent + fee * 3);
        need.set(kp, Math.max(need.get(kp), 3_000_000));
      }
    }
  }
  const short = [];
  for (const [kp, lamports] of need) {
    const balance = await conn.getBalance(kp.publicKey, "confirmed");
    if (balance < lamports) short.push({ kp, missing: lamports - balance + 2_000_000, balance });
  }
  if (short.length === 0) {
    console.log("  all demo keys have enough SOL");
    return true;
  }
  for (const s of short) {
    console.log(`  ${s.kp.publicKey.toBase58()} has ${(s.balance / LAMPORTS_PER_SOL).toFixed(4)} SOL, needs +${(s.missing / LAMPORTS_PER_SOL).toFixed(4)}`);
  }
  if (!funder) {
    console.log("\n  Not enough SOL. Re-run with --funder <path to a funded devnet key>, or send SOL to the addresses above.");
    return false;
  }
  const total = short.reduce((sum, s) => sum + s.missing, 0);
  const funderBalance = await conn.getBalance(funder.publicKey, "confirmed");
  if (funderBalance < total + 10_000) {
    console.log(`\n  Funder ${funder.publicKey.toBase58()} has ${(funderBalance / LAMPORTS_PER_SOL).toFixed(4)} SOL; ${(total / LAMPORTS_PER_SOL).toFixed(4)} SOL needed.`);
    return false;
  }
  await chain.send(
    `fund ${short.length} demo key(s) with ${(total / LAMPORTS_PER_SOL).toFixed(4)} SOL from the funder`,
    short.map((s) => SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: s.kp.publicKey, lamports: s.missing })),
    funder,
  );
  return true;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const rpc = args.rpc ?? process.env.SEED_RPC_URL ?? "https://api.devnet.solana.com";
  const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(rpc);
  const programId = new PublicKey(args.program ?? process.env.NEXT_PUBLIC_PROGRAM_ID ?? IDL.address);
  const keyDir = expandHome(args["key-dir"] ?? "~/.config/solana");
  const opts = {
    only: args.only ?? "all",
    label: args.label ?? "v1",
    commitSec: Number(args["commit-sec"] ?? 150),
    reviewSec: Number(args["review-sec"] ?? 60),
    revealSec: Number(args["reveal-sec"] ?? 150),
    judgesOpenUntil: Math.floor(Date.parse(args["judges-open-until"] ?? "2026-11-29T14:00:00Z") / 1000),
    judgesReviewMin: Number(args["judges-review-min"] ?? 15),
    judgesRevealHours: Number(args["judges-reveal-hours"] ?? 6),
    wait: !args.flags.has("no-wait"),
  };
  const dryRun = args.flags.has("dry-run");
  if (!["all", "demo", "judges"].includes(opts.only)) throw new Error("--only must be demo, judges or all");
  if (!Number.isFinite(opts.judgesOpenUntil)) throw new Error("--judges-open-until must be an ISO date");
  // The program rejects any phase shorter than 60 s or longer than 30 days (InvalidWindowLength).
  // Bidding is measured from when create_tender lands, so it gets 30 s of slack.
  if (!(opts.commitSec >= 90 && opts.reviewSec >= 60 && opts.revealSec >= 60)) {
    throw new Error("Demo windows too short: use --commit-sec >= 90, --review-sec >= 60 and --reveal-sec >= 60.");
  }
  if (!(opts.judgesReviewMin >= 1 && opts.judgesRevealHours * 3600 >= 60 && opts.judgesRevealHours <= 24 * 30)) {
    throw new Error("Judges windows: --judges-review-min >= 1 and --judges-reveal-hours between 1/60 and 720.");
  }

  const connection = new Connection(rpc, "confirmed");
  const genesis = await connection.getGenesisHash();
  let cluster = "devnet";
  if (genesis !== DEVNET_GENESIS_HASH) {
    if (!(isLocal && args.flags.has("allow-localnet"))) {
      throw new Error(`Refusing to run: ${rpc} is not Solana devnet (genesis ${genesis}).`);
    }
    cluster = `custom&customUrl=${encodeURIComponent(rpc)}`;
    console.log(`! Local test validator (${rpc}); Explorer links use a custom cluster.`);
  }
  const program = await connection.getAccountInfo(programId, "confirmed");
  if (!program?.executable) {
    throw new Error(`Program ${programId.toBase58()} is not deployed on ${rpc}. Deploy it first.`);
  }
  console.log(`BidSeal seeder · ${rpc} · program ${programId.toBase58()}\n  ${explorerAddress(programId.toBase58(), cluster)}`);

  console.log("\nKeys (public keys only):");
  const issuer = loadOrCreateKeypair(args.issuer ?? path.join(keyDir, "bidseal-demo-issuer.json"), "issuer");
  const auditor = loadOrCreateKeypair(args.auditor ?? path.join(keyDir, "bidseal-demo-auditor.json"), "auditor");
  const bidderPaths = (args.bidders ?? [1, 2, 3].map((n) => path.join(keyDir, `bidseal-demo-bidder-${n}.json`)).join(","))
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const bidders = bidderPaths.map((p, i) => loadOrCreateKeypair(p, `bidder ${i + 1}`));
  const funder = args.funder ? loadOrCreateKeypairExisting(args.funder) : null;
  const all = [issuer, auditor, ...bidders].map((k) => k.publicKey.toBase58());
  if (new Set(all).size !== all.length) throw new Error("Issuer, auditor and bidders must all be different keys.");
  if (bidders.length < 3) throw new Error("Pass three bidder keys (--bidders P1,P2,P3).");

  const chain = new Chain(connection, cluster, dryRun);
  const chainNow = await chain.now();
  const plans = planTenders(opts, chainNow);

  console.log("\nFunding:");
  if (!dryRun && !(await ensureFunding(chain, { issuer, auditor, bidders }, plans, funder))) process.exit(2);

  const results = [];
  for (const plan of plans) {
    const tenderPda = findTenderPda(programId, issuer.publicKey, plan.tenderId);
    console.log(`\n▶ ${plan.kind}: ${plan.title}\n  tender ${tenderPda.toBase58()} (id ${plan.tenderId})\n  ${explorerAddress(tenderPda.toBase58(), cluster)}`);
    console.log(
      `  bidding until ${new Date(plan.commitDeadline * 1000).toISOString()}, reveal ${new Date(plan.revealStart * 1000).toISOString()} → ${new Date(plan.revealDeadline * 1000).toISOString()} (for a new tender)`,
    );
    let result = await advanceTender(chain, programId, plan, { issuer, auditor, bidders }, await chain.now());
    while (!result.done && plan.wait && !dryRun) {
      const now = await chain.now();
      const waitSec = Math.max(1, result.nextAt - now + 2);
      console.log(`    waiting ${waitSec}s for the next phase (cluster clock)…`);
      await sleep(waitSec * 1000);
      result = await advanceTender(chain, programId, plan, { issuer, auditor, bidders }, await chain.now());
    }
    if (!result.done) {
      console.log(
        `    next step at ${new Date(result.nextAt * 1000).toISOString()}; re-run this script then to reveal/finalize`,
      );
    }
    results.push({ plan, ...result });
  }

  console.log("\nSummary:");
  for (const r of results) {
    const t = await chain.account("Tender", r.tenderPda).catch(() => null);
    const appPath = `/devnet/${r.tenderPda.toBase58()}`;
    console.log(`  • ${r.plan.title}`);
    console.log(`    ${explorerAddress(r.tenderPda.toBase58(), cluster)}`);
    console.log(`    app: ${args["app-url"] ? `${args["app-url"].replace(/\/$/, "")}${appPath}` : appPath}`);
    if (t) {
      const s = variantOf(t.status);
      let line = `    status ${s} · ${t.commit_count} sealed · ${t.revealed_count} revealed`;
      if (s === "Finalized") {
        line += t.has_winner
          ? ` · winner ${t.winner.toBase58()} · winning ${t.winning_amount.toString()} · clearing ${t.clearing_amount.toString()}${t.has_runner_up ? ` · runner-up ${t.runner_up_amount.toString()}` : ""}`
          : " · no winner";
      }
      console.log(line);
    }
  }
  console.log(`\n${chain.signatures.length} transaction(s) sent in this run.`);
}

function loadOrCreateKeypairExisting(file) {
  const resolved = expandHome(file);
  if (!fs.existsSync(resolved)) throw new Error(`--funder file not found: ${resolved}`);
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(resolved, "utf8"))));
  console.log(`  ${"funder".padEnd(10)} ${kp.publicKey.toBase58()}  (${resolved})`);
  return kp;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`\n✗ ${err?.message ?? err}`);
    process.exit(1);
  });
}
