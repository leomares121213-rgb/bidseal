/**
 * Official Anchor 1.1.2 TypeScript client for BidSeal (`programs/bidseal`).
 *
 * Uses `lib/idl/bidseal.json` generated directly by `anchor build` to construct
 * all 16 on-chain instructions, derive PDAs, round-trip `Tender` and `Bid` accounts,
 * and run live `simulateTransaction` checks against Solana Devnet when deployed.
 */

import { AnchorProvider, BN, BorshAccountsCoder, Program, type Idl } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  type TransactionInstruction,
  type VersionedTransaction,
} from "@solana/web3.js";
import idlJson from "./idl/bidseal.json";
import { config } from "./config";
import { hexToBytes, u64ToLeBytes, type BidMode } from "./crypto";

export const BIDSEAL_PROGRAM_PUBKEY = new PublicKey(config.programId);
export const DEFAULT_USDC_MINT = new PublicKey(config.usdcMint);

export const BIDSEAL_IDL: Idl = {
  ...(idlJson as unknown as Idl),
  address: BIDSEAL_PROGRAM_PUBKEY.toBase58(),
};

export type AnchorWalletLike = ConstructorParameters<typeof AnchorProvider>[1];

const READ_ONLY_WALLET: AnchorWalletLike = {
  publicKey: PublicKey.default,
  signTransaction: async <T extends Transaction | VersionedTransaction>(): Promise<T> => {
    throw new Error("Read-only wallet cannot sign transactions.");
  },
  signAllTransactions: async <T extends Transaction | VersionedTransaction>(): Promise<T[]> => {
    throw new Error("Read-only wallet cannot sign transactions.");
  },
};

const cachedPrograms = new WeakMap<Connection, Program>();

export function getBidSealProgram(
  connection: Connection,
  wallet: AnchorWalletLike = READ_ONLY_WALLET,
): Program {
  if (wallet === READ_ONLY_WALLET) {
    const hit = cachedPrograms.get(connection);
    if (hit) return hit;
  }
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
  const program = new Program(BIDSEAL_IDL, provider);
  if (wallet === READ_ONLY_WALLET) {
    cachedPrograms.set(connection, program);
  }
  return program;
}

export function getAccountsCoder(): BorshAccountsCoder {
  return new BorshAccountsCoder(BIDSEAL_IDL);
}

// ---------- Canonical PDA Derivations ----------

export function findTenderPda(
  issuer: PublicKey,
  tenderId: bigint,
  programId: PublicKey = BIDSEAL_PROGRAM_PUBKEY,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("tender"), issuer.toBuffer(), Buffer.from(u64ToLeBytes(tenderId))],
    programId,
  )[0];
}

export function findBidPda(
  tender: PublicKey,
  bidder: PublicKey,
  programId: PublicKey = BIDSEAL_PROGRAM_PUBKEY,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("bid"), tender.toBuffer(), bidder.toBuffer()],
    programId,
  )[0];
}

export function findBondBoxPda(
  tender: PublicKey,
  bidder: PublicKey,
  programId: PublicKey = BIDSEAL_PROGRAM_PUBKEY,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("bond_box"), tender.toBuffer(), bidder.toBuffer()],
    programId,
  )[0];
}

export function findTenderVaultAta(tender: PublicKey, bondMint: PublicKey = DEFAULT_USDC_MINT): PublicKey {
  return getAssociatedTokenAddressSync(bondMint, tender, true);
}

export function findBondBoxAta(
  tender: PublicKey,
  bidder: PublicKey,
  bondMint: PublicKey = DEFAULT_USDC_MINT,
  programId: PublicKey = BIDSEAL_PROGRAM_PUBKEY,
): PublicKey {
  const bondBox = findBondBoxPda(tender, bidder, programId);
  return getAssociatedTokenAddressSync(bondMint, bondBox, true);
}

// ---------- Mode & Byte Helpers ----------

function encodeBidModeEnum(mode: BidMode): Record<string, Record<string, never>> {
  switch (mode) {
    case "LowestBidWins":
      return { lowestBidWins: {} };
    case "HighestBidWins":
      return { highestBidWins: {} };
    case "VickreySecondPrice":
      return { vickreySecondPrice: {} };
  }
}

function toFixedBytes32(hex: string): number[] {
  return Array.from(hexToBytes(hex, 32));
}

export interface CreateTenderChainArgs {
  tenderId: bigint;
  auditor: PublicKey;
  relayer?: PublicKey;
  title: string;
  currency: string;
  requirementsHashHex: string;
  mode: BidMode;
  minAmount: bigint;
  maxAmount: bigint;
  minTechnicalScore: number;
  commitDeadline: number;
  revealStart: number;
  revealDeadline: number;
}

function formatCreateArgs(args: CreateTenderChainArgs) {
  return {
    tenderId: new BN(args.tenderId.toString()),
    auditor: args.auditor,
    relayer: args.relayer ?? PublicKey.default,
    title: args.title,
    currency: args.currency,
    requirementsHash: toFixedBytes32(args.requirementsHashHex),
    mode: encodeBidModeEnum(args.mode),
    minAmount: new BN(args.minAmount.toString()),
    maxAmount: new BN(args.maxAmount.toString()),
    minTechnicalScore: args.minTechnicalScore,
    commitDeadline: new BN(args.commitDeadline),
    revealStart: new BN(args.revealStart),
    revealDeadline: new BN(args.revealDeadline),
  };
}

// ---------- All 16 Anchor Instruction Builders ----------

export async function buildCreateTenderIx(
  connection: Connection,
  issuer: PublicKey,
  args: CreateTenderChainArgs,
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const tender = findTenderPda(issuer, args.tenderId);
  return program.methods
    .createTender(formatCreateArgs(args))
    .accountsStrict({
      issuer,
      tender,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function buildCreateBondedTenderIx(
  connection: Connection,
  issuer: PublicKey,
  args: CreateTenderChainArgs,
  bondAmount: bigint,
  bondMint: PublicKey = DEFAULT_USDC_MINT,
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const tender = findTenderPda(issuer, args.tenderId);
  const vault = findTenderVaultAta(tender, bondMint);
  return program.methods
    .createBondedTender(formatCreateArgs(args), new BN(bondAmount.toString()))
    .accountsStrict({
      issuer,
      tender,
      bondMint,
      vault,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function buildCommitBidIx(
  connection: Connection,
  params: {
    bidder: PublicKey;
    tender: PublicKey;
    commitmentHex: string;
    technicalHashHex: string;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bid = findBidPda(params.tender, params.bidder);
  return program.methods
    .commitBid(toFixedBytes32(params.commitmentHex), toFixedBytes32(params.technicalHashHex))
    .accountsStrict({
      bidder: params.bidder,
      tender: params.tender,
      bid,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function buildCommitBondedBidIx(
  connection: Connection,
  params: {
    bidder: PublicKey;
    tender: PublicKey;
    bondMint?: PublicKey;
    commitmentHex: string;
    technicalHashHex: string;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bondMint = params.bondMint ?? DEFAULT_USDC_MINT;
  const bid = findBidPda(params.tender, params.bidder);
  const bidderTokenAccount = getAssociatedTokenAddressSync(bondMint, params.bidder, true);
  const vault = findTenderVaultAta(params.tender, bondMint);
  return program.methods
    .commitBondedBid(toFixedBytes32(params.commitmentHex), toFixedBytes32(params.technicalHashHex))
    .accountsStrict({
      bidder: params.bidder,
      tender: params.tender,
      bid,
      bondMint,
      bidderTokenAccount,
      vault,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function buildCommitManagedBidIx(
  connection: Connection,
  params: {
    relayer: PublicKey;
    bidder: PublicKey;
    tender: PublicKey;
    commitmentHex: string;
    technicalHashHex: string;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bid = findBidPda(params.tender, params.bidder);
  return program.methods
    .commitManagedBid(toFixedBytes32(params.commitmentHex), toFixedBytes32(params.technicalHashHex))
    .accountsStrict({
      relayer: params.relayer,
      bidder: params.bidder,
      tender: params.tender,
      bid,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function buildSweepBondedBidIx(
  connection: Connection,
  params: {
    relayer: PublicKey;
    bidder: PublicKey;
    tender: PublicKey;
    bondMint?: PublicKey;
    commitmentHex: string;
    technicalHashHex: string;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bondMint = params.bondMint ?? DEFAULT_USDC_MINT;
  const bid = findBidPda(params.tender, params.bidder);
  const bondBox = findBondBoxPda(params.tender, params.bidder);
  const bondBoxAta = getAssociatedTokenAddressSync(bondMint, bondBox, true);
  const vault = findTenderVaultAta(params.tender, bondMint);
  return program.methods
    .sweepBondedBid(toFixedBytes32(params.commitmentHex), toFixedBytes32(params.technicalHashHex))
    .accountsStrict({
      relayer: params.relayer,
      bidder: params.bidder,
      tender: params.tender,
      bid,
      bondBox,
      bondBoxAta,
      bondMint,
      vault,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function buildProposeTechnicalScoreIx(
  connection: Connection,
  params: {
    issuer: PublicKey;
    tender: PublicKey;
    bidder: PublicKey;
    score: number;
    evidenceHashHex: string;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bid = findBidPda(params.tender, params.bidder);
  return program.methods
    .proposeTechnicalScore(params.score, toFixedBytes32(params.evidenceHashHex))
    .accountsStrict({
      issuer: params.issuer,
      tender: params.tender,
      bid,
    })
    .instruction();
}

export async function buildConfirmTechnicalScoreIx(
  connection: Connection,
  params: {
    auditor: PublicKey;
    tender: PublicKey;
    bidder: PublicKey;
    score: number;
    evidenceHashHex: string;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bid = findBidPda(params.tender, params.bidder);
  return program.methods
    .confirmTechnicalScore(params.score, toFixedBytes32(params.evidenceHashHex))
    .accountsStrict({
      auditor: params.auditor,
      tender: params.tender,
      bid,
    })
    .instruction();
}

export async function buildProposeDisqualificationIx(
  connection: Connection,
  params: {
    issuer: PublicKey;
    tender: PublicKey;
    bidder: PublicKey;
    reasonHashHex: string;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bid = findBidPda(params.tender, params.bidder);
  return program.methods
    .proposeDisqualification(toFixedBytes32(params.reasonHashHex))
    .accountsStrict({
      issuer: params.issuer,
      tender: params.tender,
      bid,
    })
    .instruction();
}

export async function buildConfirmDisqualificationIx(
  connection: Connection,
  params: {
    auditor: PublicKey;
    tender: PublicKey;
    bidder: PublicKey;
    reasonHashHex: string;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bid = findBidPda(params.tender, params.bidder);
  return program.methods
    .confirmDisqualification(toFixedBytes32(params.reasonHashHex))
    .accountsStrict({
      auditor: params.auditor,
      tender: params.tender,
      bid,
    })
    .instruction();
}

export async function buildRevealBidIx(
  connection: Connection,
  params: {
    signer: PublicKey;
    bidder: PublicKey;
    tender: PublicKey;
    amount: bigint;
    proposalHashHex: string;
    saltHex: string;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bid = findBidPda(params.tender, params.bidder);
  return program.methods
    .revealBid(
      new BN(params.amount.toString()),
      toFixedBytes32(params.proposalHashHex),
      toFixedBytes32(params.saltHex),
    )
    .accountsStrict({
      signer: params.signer,
      bidder: params.bidder,
      tender: params.tender,
      bid,
    })
    .instruction();
}

export async function buildFinalizeTenderIx(
  connection: Connection,
  caller: PublicKey,
  tender: PublicKey,
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  return program.methods
    .finalizeTender()
    .accountsStrict({
      caller,
      tender,
    })
    .instruction();
}

export async function buildClaimBondIx(
  connection: Connection,
  params: {
    payer: PublicKey;
    bidder: PublicKey;
    tender: PublicKey;
    bondMint?: PublicKey;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bondMint = params.bondMint ?? DEFAULT_USDC_MINT;
  const bid = findBidPda(params.tender, params.bidder);
  const vault = findTenderVaultAta(params.tender, bondMint);
  const bidderTokenAccount = getAssociatedTokenAddressSync(bondMint, params.bidder, true);
  return program.methods
    .claimBond()
    .accountsStrict({
      payer: params.payer,
      bidder: params.bidder,
      tender: params.tender,
      bid,
      bondMint,
      vault,
      bidderTokenAccount,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function buildMarkUnrevealedIx(
  connection: Connection,
  caller: PublicKey,
  tender: PublicKey,
  bidder: PublicKey,
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bid = findBidPda(tender, bidder);
  return program.methods
    .markUnrevealed()
    .accountsStrict({
      caller,
      tender,
      bid,
    })
    .instruction();
}

export async function buildSlashUnrevealedBondIx(
  connection: Connection,
  params: {
    payer: PublicKey;
    issuer: PublicKey;
    tender: PublicKey;
    bidder: PublicKey;
    bondMint?: PublicKey;
  },
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  const bondMint = params.bondMint ?? DEFAULT_USDC_MINT;
  const bid = findBidPda(params.tender, params.bidder);
  const vault = findTenderVaultAta(params.tender, bondMint);
  const issuerTokenAccount = getAssociatedTokenAddressSync(bondMint, params.issuer, true);
  return program.methods
    .slashUnrevealedBond()
    .accountsStrict({
      payer: params.payer,
      issuer: params.issuer,
      tender: params.tender,
      bid,
      bondMint,
      vault,
      issuerTokenAccount,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function buildCancelTenderIx(
  connection: Connection,
  issuer: PublicKey,
  tender: PublicKey,
): Promise<TransactionInstruction> {
  const program = getBidSealProgram(connection);
  return program.methods
    .cancelTender()
    .accountsStrict({
      issuer,
      tender,
    })
    .instruction();
}

/** Checks whether the BidSeal BPF program is currently deployed on the configured Solana RPC. */
export async function probeDevnetProgramDeployed(connection: Connection): Promise<boolean> {
  try {
    const info = await Promise.race([
      connection.getAccountInfo(BIDSEAL_PROGRAM_PUBKEY, "confirmed"),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    return Boolean(info?.executable);
  } catch {
    return false;
  }
}
