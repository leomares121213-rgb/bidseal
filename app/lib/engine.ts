/**
 * BidSeal SIMULATOR: an in-browser (localStorage) model of the rules in `programs/bidseal`.
 *
 * Nothing in this file talks to Solana. It mirrors the program's 16 instructions, its 3 bidding
 * modes (LowestBidWins, HighestBidWins, VickreySecondPrice), the 150-byte SHA-256 seal (same bytes
 * as `programs/bidseal/src/crypto.rs`), co-signed technical scores and disqualifications, the
 * clearing-price rules, simulated bond accounting, and the program's custom error names and codes
 * (checked against the IDL in `idl-parity.test.ts`). Codes >= 6099 are simulator-only checks.
 *
 * Every engine action is a pure function: it clones the store and either returns a new store or
 * throws a `BidSealProgramError`. UI code must call actions through `runEngineAction` (or the
 * store context's `runAction`), never inside a React state updater.
 */

import { Keypair, PublicKey } from "@solana/web3.js";
import {
  amountMeetsBounds,
  computeBidCommitmentHex,
  computeClearingAmount,
  isBetterAmount,
  isBetterBid,
  sha256Hex,
  type BidMode,
  type SealReceipt,
} from "./crypto";

export const BIDSEAL_PROGRAM_ID = "756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb";

export type TenderStatus = "Active" | "Finalized" | "Cancelled";
export type BidStatus = "Committed" | "Disqualified" | "Revealed" | "Forfeited";
export type TenderPhase = "Commit" | "TechnicalReview" | "Reveal" | "Finalizable" | "Finalized" | "Cancelled";

/** First code used for checks that exist only in the simulator (not in the program's IDL). */
export const SIMULATOR_ONLY_ERROR_CODE_START = 6099;

export class BidSealProgramError extends Error {
  constructor(
    public readonly code: number,
    public readonly nameCode: string,
    message: string,
  ) {
    super(message);
    this.name = "BidSealProgramError";
  }

  /** True when the deployed program has a custom error with the same name and code. */
  get matchesProgramError(): boolean {
    return this.code >= 6000 && this.code < SIMULATOR_ONLY_ERROR_CODE_START;
  }
}

/** A refused simulator action, in a shape the UI can show inline. */
export interface EngineFailure {
  /** Short headline, e.g. "Refused: InsiderCannotBid (error 6010)". */
  title: string;
  /** The rule's message. */
  message: string;
  /** Custom error code (6000+), or null for unexpected errors. */
  code: number | null;
  /** Error name, e.g. "InsiderCannotBid", or null for unexpected errors. */
  name: string | null;
  /** True when the deployed program refuses the same action with the same error name and code. */
  matchesProgramError: boolean;
}

export type EngineOutcome<T> =
  | { ok: true; store: BidSealStore; value: T }
  | { ok: false; error: EngineFailure };

/** Converts anything an engine action throws into an inline, human-readable refusal. */
export function describeEngineError(err: unknown): EngineFailure {
  if (err instanceof BidSealProgramError) {
    return {
      title: `Refused: ${err.nameCode} (error ${err.code})`,
      message: err.message,
      code: err.code,
      name: err.nameCode,
      matchesProgramError: err.matchesProgramError,
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    title: "Action failed",
    message: message || "Unknown error.",
    code: null,
    name: null,
    matchesProgramError: false,
  };
}

/**
 * Runs one engine action against `store` and never throws.
 *
 * `fn` may return either the next store, or `{ store, value }` when the caller needs a result (for
 * example the tender that `createTenderAction` created). The input store is never mutated, so on
 * failure the caller simply keeps the old state and shows `error`.
 */
export function runEngineAction<T = undefined>(
  store: BidSealStore,
  fn: (prev: BidSealStore) => BidSealStore | { store: BidSealStore; value: T },
): EngineOutcome<T> {
  try {
    const result = fn(store);
    if (result && typeof result === "object" && "store" in result && "value" in result) {
      return { ok: true, store: result.store, value: result.value };
    }
    return { ok: true, store: result as BidSealStore, value: undefined as T };
  } catch (err) {
    return { ok: false, error: describeEngineError(err) };
  }
}

export const ERRORS = {
  InvalidTitle: [6000, "InvalidTitle", "Tender title must be 1 to 64 bytes after trimming."],
  InvalidCurrency: [6001, "InvalidCurrency", "Currency code must be 1 to 8 bytes after trimming."],
  AuditorCannotBeIssuer: [6002, "AuditorCannotBeIssuer", "The independent auditor cannot be the same account as the tender issuer."],
  EmptyRequirementsHash: [6003, "EmptyRequirementsHash", "Published requirements hash cannot be empty."],
  InvalidSchedule: [6004, "InvalidSchedule", "Invalid schedule: commit deadline must be in the future, reveal start >= commit deadline, and reveal deadline > reveal start."],
  InvalidAmountBounds: [6005, "InvalidAmountBounds", "Minimum bid bound cannot exceed maximum bid bound."],
  InvalidTechnicalScore: [6006, "InvalidTechnicalScore", "Technical score and minimum threshold must be between 0 and 100."],
  InvalidBondAmount: [6007, "InvalidBondAmount", "Bonded tenders require a bond amount greater than zero."],
  TenderNotActive: [6008, "TenderNotActive", "This tender is no longer active."],
  CommitWindowClosed: [6009, "CommitWindowClosed", "The sealed-bid commit window has closed; late bids are rejected."],
  InsiderCannotBid: [6010, "InsiderCannotBid", "Insiders (the tender issuer and independent auditor) cannot submit bids."],
  InvalidCommitment: [6011, "InvalidCommitment", "Bid commitment hash cannot be empty."],
  InvalidTechnicalHash: [6012, "InvalidTechnicalHash", "Technical proposal hash cannot be empty."],
  BondRequired: [6013, "BondRequired", "This tender requires a refundable bid bond; use commit_bonded_bid."],
  NotBondedTender: [6014, "NotBondedTender", "This tender is records-only and does not lock a bid bond."],
  CannotDisqualifyAfterRevealStart: [6015, "CannotDisqualifyAfterRevealStart", "Disqualification is permanently locked once the reveal phase starts (Two-Envelope rule)."],
  CannotScoreAfterRevealStart: [6016, "CannotScoreAfterRevealStart", "Technical scoring is permanently locked once the reveal phase starts (Two-Envelope rule)."],
  BidNotCommitted: [6017, "BidNotCommitted", "This bid is not in Committed status."],
  EmptyReasonHash: [6018, "EmptyReasonHash", "Disqualification reason hash cannot be empty."],
  EmptyEvidenceHash: [6019, "EmptyEvidenceHash", "Technical score evidence hash cannot be empty."],
  DisqualificationNotProposed: [6020, "DisqualificationNotProposed", "Issuer must propose disqualification before the auditor can confirm it."],
  ReasonHashMismatch: [6021, "ReasonHashMismatch", "Auditor reason hash does not match the issuer's proposed disqualification reason."],
  TechnicalScoreNotProposed: [6022, "TechnicalScoreNotProposed", "Issuer must propose a technical score before the auditor can confirm it."],
  TechnicalScoreMismatch: [6023, "TechnicalScoreMismatch", "Auditor score or evidence hash does not match the issuer's proposed blind score."],
  RevealNotOpen: [6024, "RevealNotOpen", "The reveal window has not opened yet; bids remain cryptographically sealed."],
  RevealWindowClosed: [6025, "RevealWindowClosed", "The reveal window has closed."],
  BidderDisqualified: [6026, "BidderDisqualified", "This bidder was technically disqualified before financial bids were opened."],
  AlreadyRevealed: [6027, "AlreadyRevealed", "This bid has already been revealed."],
  InvalidBidAmount: [6028, "InvalidBidAmount", "Bid amount must be greater than zero."],
  CommitmentMismatch: [6029, "CommitmentMismatch", "Commitment mismatch: revealed amount, proposal hash, or salt does not match the sealed hash."],
  RevealStillOpen: [6030, "RevealStillOpen", "The reveal window is still open; wait until reveal_deadline to finalize."],
  TenderNotFinalized: [6031, "TenderNotFinalized", "This tender is not finalized yet."],
  BondAlreadySettled: [6032, "BondAlreadySettled", "This bid's bond has already been settled."],
  BondNotClaimable: [6033, "BondNotClaimable", "Bond can only be reclaimed by bidders who revealed honestly or were disqualified before reveal."],
  BidNotUnrevealed: [6034, "BidNotUnrevealed", "Only unrevealed committed bids can be forfeited or slashed after finalization."],
  CannotCancelWithBids: [6035, "CannotCancelWithBids", "A tender cannot be cancelled once at least one sealed bid has been submitted."],
  UnauthorizedIssuer: [6037, "UnauthorizedIssuer", "Only the tender issuer can perform this action."],
  UnauthorizedAuditor: [6038, "UnauthorizedAuditor", "Only the independent auditor can perform this action."],
  UnauthorizedRelayer: [6039, "UnauthorizedRelayer", "Only the tender's authorized Pollar relayer can submit managed Google-account actions."],
  BondBoxInsufficient: [6040, "BondBoxInsufficient", "Bidder's personal deposit box does not hold the required refundable bid bond yet."],
  // No longer returned by the program (reveal_bid is permissionless since fix S2a); kept for code parity.
  UnauthorizedRevealSigner: [6041, "UnauthorizedRevealSigner", "Only the bidder (or the authorized relayer for a managed Google account) can reveal this bid."],
  TechnicalScoreAlreadyConfirmed: [6042, "TechnicalScoreAlreadyConfirmed", "This bid's technical score was already co-signed by the issuer and the auditor; it is final."],
  InvalidWindowLength: [6043, "InvalidWindowLength", "Each phase (commit, blind review, reveal) must last at least 60 seconds and at most 30 days."],
  UnsupportedBondMint: [6044, "UnsupportedBondMint", "Bid bonds must use the program's supported bond mint (devnet USDC)."],
  BidAlreadyCommitted: [6045, "BidAlreadyCommitted", "This bidder already has a sealed bid in this tender."],
  // Simulator-only check: the relayer path (commit_managed_bid / sweep_bonded_bid) uses a plain `init`,
  // so on Solana a second managed bid for the same key fails in the System program instead.
  DuplicateBid: [6099, "AccountAlreadyInUse", "This bidder already has a sealed bid on this tender (one bid per bidder)."],
} as const;

/** Program limits on each phase length (programs/bidseal/src/constants.rs, fix S7). */
export const MIN_PHASE_SECS = 60;
export const MAX_PHASE_SECS = 30 * 24 * 60 * 60;

function fail(entry: readonly [number, string, string]): never {
  throw new BidSealProgramError(entry[0], entry[1], entry[2]);
}

export interface DemoActor {
  id: string;
  name: string;
  role: "observer" | "issuer" | "auditor" | "vendor";
  pubkey: string;
  usdcBalance: number;
  org: string;
  email?: string;
  authKind?: "pollar" | "phantom" | "persona";
}

export interface BidRecord {
  tenderAddress: string;
  bidder: string;
  bidderName: string;
  /** True for a Google (Pollar preview) bid, which the program would let the relayer submit and reveal. */
  managed?: boolean;
  commitment: string;
  technicalHash: string;
  technicalSummary: string;
  committedAt: number;
  committedSlot: number;
  status: BidStatus;
  disqualificationProposed: boolean;
  disqualificationReason?: string;
  disqualificationReasonHash?: string;
  proposedTechScore?: number;
  techScoreProposed: boolean;
  techScoreEvidence?: string;
  techScoreEvidenceHash?: string;
  techScore?: number;
  techScored: boolean;
  revealedAmount?: number;
  revealedProposalHash?: string;
  revealedProposalSummary?: string;
  revealedAt?: number;
  meetsBounds?: boolean;
  meetsTechScore?: boolean;
  bondLocked: number;
  bondSettled: boolean;
}

/**
 * One simulator event. `timestamp` and `slot` are simulated values; there is deliberately no
 * transaction signature, because nothing here is sent to Solana.
 */
export interface AuditLogEntry {
  id: string;
  timestamp: number;
  slot: number;
  /** Name of the program instruction this simulator step mirrors. */
  instruction: string;
  actor: string;
  summary: string;
  ok: boolean;
  errorCode?: string;
}

export interface TenderRecord {
  id: string;
  tenderId: number;
  address: string;
  issuer: string;
  issuerName: string;
  auditor: string;
  auditorName: string;
  title: string;
  description: string;
  requirementsText: string;
  requirementsHash: string;
  currency: string;
  mode: BidMode;
  minAmount: number;
  maxAmount: number;
  minTechnicalScore: number;
  bondAmount: number;
  vaultBalance: number;
  commitDeadline: number;
  revealStart: number;
  revealDeadline: number;
  status: TenderStatus;
  bids: BidRecord[];
  eligibleRevealedCount: number;
  hasWinner: boolean;
  winner?: string;
  winnerName?: string;
  winningAmount?: number;
  winningSlot?: number;
  winningProposalHash?: string;
  hasRunnerUp: boolean;
  runnerUpAmount?: number;
  clearingAmount?: number;
  auditLog: AuditLogEntry[];
}

export interface BidSealStore {
  nowSec: number;
  slot: number;
  actors: DemoActor[];
  tenders: TenderRecord[];
  /**
   * Seal receipts (amount + salt) kept in this browser's localStorage. Key: `${tenderAddress}:${bidder}`.
   * The UI shows a receipt only to its own bidder persona.
   */
  localReceipts: Record<string, SealReceipt>;
}

/** Basic shape check for a store loaded from localStorage (old or corrupt data is discarded). */
export function isValidStoreShape(value: unknown): value is BidSealStore {
  if (!value || typeof value !== "object") return false;
  const s = value as Partial<BidSealStore>;
  return (
    typeof s.nowSec === "number" &&
    typeof s.slot === "number" &&
    Array.isArray(s.actors) &&
    Array.isArray(s.tenders) &&
    !!s.localReceipts &&
    typeof s.localReceipts === "object" &&
    s.tenders.every(
      (t) => !!t && typeof t === "object" && typeof t.id === "string" && Array.isArray(t.bids) && Array.isArray(t.auditLog),
    )
  );
}

/** Deterministic demo pubkeys derived from fixed seeds so demo state is stable across reloads. */
export function seededPubkey(tag: string): string {
  const hashHex = sha256Hex(`BIDSEAL_DEMO_KEY:${tag}`);
  const seed = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    seed[i] = parseInt(hashHex.slice(i * 2, i * 2 + 2), 16);
  }
  return Keypair.fromSeed(seed).publicKey.toBase58();
}

/** Derives the program's per-bidder deposit box PDA `["bond_box", tender, bidder]` (address math only). */
export function deriveBondBoxPda(tenderAddress: string, bidderAddress: string): string {
  const programKey = new PublicKey(BIDSEAL_PROGRAM_ID);
  const tenderKey = new PublicKey(tenderAddress);
  const bidderKey = new PublicKey(bidderAddress);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("bond_box"), tenderKey.toBuffer(), bidderKey.toBuffer()],
    programKey,
  )[0].toBase58();
}

export function getTenderPhase(t: TenderRecord, nowSec: number): TenderPhase {
  if (t.status === "Cancelled") return "Cancelled";
  if (t.status === "Finalized") return "Finalized";
  if (nowSec < t.commitDeadline) return "Commit";
  if (nowSec < t.revealStart) return "TechnicalReview";
  if (nowSec < t.revealDeadline) return "Reveal";
  return "Finalizable";
}

export function createInitialStore(): BidSealStore {
  const baseNow = 1_800_000_000;
  let slot = 10_000;

  const actors: DemoActor[] = [
    {
      id: "observer",
      name: "Public Auditor / Watchdog",
      role: "observer",
      pubkey: seededPubkey("observer"),
      usdcBalance: 0,
      org: "Public watchdog (demo persona)",
    },
    {
      id: "issuer",
      name: "Procurement Director",
      role: "issuer",
      pubkey: seededPubkey("issuer"),
      usdcBalance: 0,
      org: "Buying agency (demo persona)",
    },
    {
      id: "auditor",
      name: "Independent Audit Board",
      role: "auditor",
      pubkey: seededPubkey("auditor"),
      usdcBalance: 0,
      org: "Independent audit board (demo persona)",
    },
    {
      id: "vendor_a",
      name: "Helios Compute Systems",
      role: "vendor",
      pubkey: seededPubkey("vendor_a"),
      usdcBalance: 2_500,
      org: "Enterprise Hardware Integrator · Zurich",
    },
    {
      id: "vendor_b",
      name: "Nordic Grid Technologies",
      role: "vendor",
      pubkey: seededPubkey("vendor_b"),
      usdcBalance: 2_500,
      org: "ISO-9001 Infrastructure Partner · Stockholm",
    },
    {
      id: "vendor_c",
      name: "Pacific Crest Engineering",
      role: "vendor",
      pubkey: seededPubkey("vendor_c"),
      usdcBalance: 2_500,
      org: "Global Turnkey Supplier · Singapore",
    },
    {
      id: "vendor_ghost",
      name: "Apex Shell Ventures",
      role: "vendor",
      pubkey: seededPubkey("vendor_ghost"),
      usdcBalance: 2_500,
      org: "Unverified bidder (demo persona)",
    },
  ];

  const actorById = (id: string) => actors.find((a) => a.id === id)!;
  const issuer = actorById("issuer");
  const auditor = actorById("auditor");
  const va = actorById("vendor_a");
  const vb = actorById("vendor_b");
  const vc = actorById("vendor_c");
  const vg = actorById("vendor_ghost");

  const localReceipts: Record<string, SealReceipt> = {};

  function seedBid(
    tender: TenderRecord,
    vendor: DemoActor,
    amount: number,
    proposalSummary: string,
    technicalSummary: string,
    saltSeed: string,
    commitOffset: number,
  ): BidRecord {
    slot += 7;
    const proposalHash = sha256Hex(proposalSummary);
    const technicalHash = sha256Hex(technicalSummary);
    const salt = sha256Hex(`SALT:${saltSeed}`);
    const commitment = computeBidCommitmentHex({
      tender: tender.address,
      bidder: vendor.pubkey,
      amount: BigInt(amount),
      proposalHashHex: proposalHash,
      saltHex: salt,
    });

    localReceipts[`${tender.address}:${vendor.pubkey}`] = {
      version: "bidseal-seal-v1",
      tender: tender.address,
      tenderTitle: tender.title,
      bidder: vendor.pubkey,
      bidderLabel: vendor.name,
      amount: String(amount),
      currency: tender.currency,
      proposalSummary,
      proposalHash,
      technicalSummary,
      technicalHash,
      salt,
      commitment,
      sealedAtIso: new Date((baseNow + commitOffset) * 1000).toISOString(),
    };

    if (tender.bondAmount > 0) {
      vendor.usdcBalance -= tender.bondAmount;
      tender.vaultBalance += tender.bondAmount;
    }

    tender.auditLog.push({
      id: `log-${tender.id}-${vendor.id}`,
      timestamp: baseNow + commitOffset,
      slot,
      instruction: tender.bondAmount > 0 ? "commit_bonded_bid" : "commit_bid",
      actor: vendor.name,
      summary: `Submitted sealed bid ${commitment.slice(0, 12)}… (price hidden)${tender.bondAmount > 0 ? ` + ${tender.bondAmount} ${tender.currency} simulated bond` : ""}`,
      ok: true,
    });

    return {
      tenderAddress: tender.address,
      bidder: vendor.pubkey,
      bidderName: vendor.name,
      commitment,
      technicalHash,
      technicalSummary,
      committedAt: baseNow + commitOffset,
      committedSlot: slot,
      status: "Committed",
      disqualificationProposed: false,
      techScoreProposed: false,
      techScored: false,
      bondLocked: tender.bondAmount,
      bondSettled: tender.bondAmount === 0,
    };
  }

  // Tender 1: Global Enterprise AI Cluster RFP (Currently in Blind Envelope-1 Technical Scoring & Review!)
  const req1 = [
    "RFP REF: GICC-2026-AI-512",
    "Scope: Supply, liquid-cool, and commission a 512x NVIDIA H200 GPU training cluster with InfiniBand NDR fabric (99.95% SLA).",
    "Technical floor: a technical score co-signed below 75/100 excludes the bid (ISO-27001, Tier-III uptime references, 24/7 global hardware spares).",
    "Evaluation rule: lowest valid price among bids not excluded by the technical floor. Budget range: 8,000,000 - 18,000,000 USD.",
  ].join("\n");
  const t1Address = seededPubkey("tender:1");
  const t1: TenderRecord = {
    id: "1",
    tenderId: 1,
    address: t1Address,
    issuer: issuer.pubkey,
    issuerName: issuer.name,
    auditor: auditor.pubkey,
    auditorName: auditor.name,
    title: "Enterprise AI Cluster — 512x H200 GPUs",
    description:
      "Minimum technical score (75/100), then lowest price, similar to World Bank Least-Cost Selection. Prices stay sealed while the issuer and auditor score the technical offers.",
    requirementsText: req1,
    requirementsHash: sha256Hex(req1),
    currency: "USD",
    mode: "LowestBidWins",
    minAmount: 8_000_000,
    maxAmount: 18_000_000,
    minTechnicalScore: 75,
    bondAmount: 0,
    vaultBalance: 0,
    commitDeadline: baseNow - 600,
    revealStart: baseNow + 1_800, // Currently in Envelope 1 Blind Technical Scoring!
    revealDeadline: baseNow + 5_400,
    status: "Active",
    bids: [],
    eligibleRevealedCount: 0,
    hasWinner: false,
    hasRunnerUp: false,
    auditLog: [
      {
        id: "log-t1-init",
        timestamp: baseNow - 3_600,
        slot: slot++,
        instruction: "create_tender",
        actor: issuer.name,
        summary: `Froze requirements hash ${sha256Hex(req1).slice(0, 12)}… (LowestBidWins, min tech score 75/100, USD)`,
        ok: true,
      },
    ],
  };

  const b1a = seedBid(
    t1,
    va,
    14_800_000,
    "Helios Compute Turnkey: 512x H200 SXM, direct liquid cooling, 5yr NBD spare parts.",
    "ISO-27001 + SOC2 Type II certified, 6 hyperscale cluster references, 99.98% uptime track record.",
    "t1-va",
    -2400,
  );
  // Pre-seed Helios as dual-signed 88/100 so judges immediately see how confirmed blind scores look
  const ev1a = "Rubric A: Architecture 36/40, Cooling 27/30, SLA & Spares 25/30 -> 88/100";
  b1a.proposedTechScore = 88;
  b1a.techScoreProposed = true;
  b1a.techScoreEvidence = ev1a;
  b1a.techScoreEvidenceHash = sha256Hex(ev1a);
  b1a.techScore = 88;
  b1a.techScored = true;

  const b1b = seedBid(
    t1,
    vb,
    13_650_000,
    "Nordic Grid Compute: 512x H200 HGX + immersion cooling, 90-day delivery, 5yr SLA.",
    "ISO-27001 & ISO-9001 certified, 4 European sovereign AI deployments, audited Tier-III partner.",
    "t1-vb",
    -2100,
  );
  // Pre-seed Nordic as proposed 91/100 (awaiting Independent Auditor co-signature!)
  const ev1b = "Rubric B: Architecture 38/40, Immersion Cooling 28/30, SLA 25/30 -> 91/100";
  b1b.proposedTechScore = 91;
  b1b.techScoreProposed = true;
  b1b.techScoreEvidence = ev1b;
  b1b.techScoreEvidenceHash = sha256Hex(ev1b);

  const b1c = seedBid(
    t1,
    vc,
    15_400_000,
    "Pacific Crest AI Pod: 512x H200 + Quantum-2 switches, 110-day delivery.",
    "ISO-9001 certified, 3 regional HPC builds, standard air-cooled rack design.",
    "t1-vc",
    -1800,
  );

  const b1g = seedBid(
    t1,
    vg,
    9_200_000,
    "Apex Shell lowball hardware quote with gray-market warranties.",
    "NO ISO-27001 certificate, zero verified GPU cluster references, offshore shell registration.",
    "t1-vg",
    -1500,
  );
  // Pre-seed Apex Shell as dual-signed 54/100 (< 75 floor!) so even if not disqualified, they cannot win!
  const ev1g = "Rubric D: Missing ISO-27001 & unverified hardware provenance -> 54/100 (below 75 floor)";
  b1g.proposedTechScore = 54;
  b1g.techScoreProposed = true;
  b1g.techScoreEvidence = ev1g;
  b1g.techScoreEvidenceHash = sha256Hex(ev1g);
  b1g.techScore = 54;
  b1g.techScored = true;

  t1.bids.push(b1a, b1b, b1c, b1g);
  t1.auditLog.push(
    {
      id: "log-t1-score-a",
      timestamp: baseNow - 420,
      slot: slot++,
      instruction: "confirm_technical_score",
      actor: auditor.name,
      summary: "Co-signed blind Envelope-1 technical score 88/100 for Helios Compute Systems (PASS >= 75)",
      ok: true,
    },
    {
      id: "log-t1-score-g",
      timestamp: baseNow - 380,
      slot: slot++,
      instruction: "confirm_technical_score",
      actor: auditor.name,
      summary: "Co-signed blind Envelope-1 technical score 54/100 for Apex Shell Ventures (BELOW 75 floor)",
      ok: true,
    },
    {
      id: "log-t1-score-b-prop",
      timestamp: baseNow - 300,
      slot: slot++,
      instruction: "propose_technical_score",
      actor: issuer.name,
      summary: "Proposed blind score 91/100 for Nordic Grid Technologies (awaiting Independent Auditor co-sign)",
      ok: true,
    },
  );

  // Tender 2: Bonded Vickrey Second-Price Auction (Commit window OPEN — user can seal their own bid!)
  const req2 = [
    "AUCTION REF: SPEC-5G-2026-EU7",
    "Asset: 40 MHz Mid-Band 5G Regional Spectrum Block (3.5 GHz band, 15-year commercial license).",
    "Auction mechanism: Vickrey (second-price) sealed auction. The highest valid bid wins and pays the second-highest valid bid, or the 85,000 USDC reserve if it is the only valid bid.",
    "Bid bond (simulated): 500 test USDC per bid. Bidders who reveal get it back; the bonds of unrevealed bids are burned.",
  ].join("\n");
  const t2Address = seededPubkey("tender:2");
  const t2: TenderRecord = {
    id: "2",
    tenderId: 2,
    address: t2Address,
    issuer: issuer.pubkey,
    issuerName: issuer.name,
    auditor: auditor.pubkey,
    auditorName: auditor.name,
    title: "5G Regional Spectrum Block (Vickrey Auction)",
    description:
      "Vickrey (second-price) sealed auction with a 500 USDC simulated bond. The highest valid bid wins and pays the second-highest; in the textbook private-value model, bidding your true value is a weakly dominant strategy. Bidding is open.",
    requirementsText: req2,
    requirementsHash: sha256Hex(req2),
    currency: "USDC",
    mode: "VickreySecondPrice",
    minAmount: 85_000,
    maxAmount: 0,
    minTechnicalScore: 0,
    bondAmount: 500,
    vaultBalance: 0,
    commitDeadline: baseNow + 3_600, // OPEN for new sealed bids!
    revealStart: baseNow + 5_400,
    revealDeadline: baseNow + 9_000,
    status: "Active",
    bids: [],
    eligibleRevealedCount: 0,
    hasWinner: false,
    hasRunnerUp: false,
    auditLog: [
      {
        id: "log-t2-init",
        timestamp: baseNow - 1_200,
        slot: slot++,
        instruction: "create_bonded_tender",
        actor: issuer.name,
        summary: "Published Vickrey auction terms (500 USDC simulated bond, 85,000 USDC reserve)",
        ok: true,
      },
    ],
  };
  t2.bids.push(
    seedBid(
      t2,
      va,
      142_000,
      "Helios Telecom Spectrum Bid: 142,000 USDC true valuation for 40 MHz regional block.",
      "Licensed EU/EEA Telecom Operator #EU-8841 + solvency letter.",
      "t2-va",
      -900,
    ),
    seedBid(
      t2,
      vb,
      118_000,
      "Nordic Grid Wireless Bid: 118,000 USDC for private industrial 5G backbone.",
      "Nordic Carrier Permit #SE-2091 + audited financials.",
      "t2-vb",
      -750,
    ),
    seedBid(
      t2,
      vg,
      190_000,
      "Apex Shell decoy bid (will refuse to reveal to test automatic 500 USDC bond slashing!).",
      "Offshore holding filing #009.",
      "t2-vg",
      -600,
    ),
  );

  // Tender 3: an already-finalized tender (shows revealed seals, red-flag heuristics and the JSON export)
  const req3 = [
    "TENDER REF: PORT-RTM-2026-CRANE-09",
    "Scope: Supply & retrofit 12 autonomous electric yard cranes with lidar collision avoidance and fleet telemetry.",
    "Rule: lowest valid bid; a technical score co-signed below 70/100 excludes a bid. Max budget: 4,500,000 EUR.",
  ].join("\n");
  const t3Address = seededPubkey("tender:3");
  const t3: TenderRecord = {
    id: "3",
    tenderId: 3,
    address: t3Address,
    issuer: issuer.pubkey,
    issuerName: issuer.name,
    auditor: auditor.pubkey,
    auditorName: auditor.name,
    title: "European Port Autonomous Crane Fleet RFP",
    description:
      "A finished tender: revealed seals, co-signed technical scores, red-flag heuristics (inspired by the OECD checklist) and an OCDS-inspired JSON export.",
    requirementsText: req3,
    requirementsHash: sha256Hex(req3),
    currency: "EUR",
    mode: "LowestBidWins",
    minAmount: 1_500_000,
    maxAmount: 4_500_000,
    minTechnicalScore: 70,
    bondAmount: 0,
    vaultBalance: 0,
    commitDeadline: baseNow - 7_200,
    revealStart: baseNow - 5_400,
    revealDeadline: baseNow - 1_800,
    status: "Finalized",
    bids: [],
    eligibleRevealedCount: 3,
    hasWinner: true,
    hasRunnerUp: true,
    auditLog: [
      {
        id: "log-t3-init",
        timestamp: baseNow - 10_800,
        slot: slot++,
        instruction: "create_tender",
        actor: issuer.name,
        summary: "Published crane tender (LowestBidWins, min tech 70/100, max 4,500,000 EUR)",
        ok: true,
      },
    ],
  };

  const b3a = seedBid(
    t3,
    va,
    3_850_000,
    "Helios Maritime Automation: 12x autonomous gantry retrofit + 5yr maintenance.",
    "CE Machinery Directive + ISO-13849 safety certified, 4 port automation deployments.",
    "t3-va",
    -9000,
  );
  const b3b = seedBid(
    t3,
    vb,
    3_420_000,
    "Nordic Grid Crane Suite: LiDAR + optical telemetry + regenerative drive packs, 5yr SLA.",
    "ISO-9001 & IEC-61508 SIL-3 certified, 6 European container terminal retrofits.",
    "t3-vb",
    -8600,
  );
  const b3c = seedBid(
    t3,
    vc,
    3_910_000,
    "Pacific Crest Port Robotics: 12x autonomous crane kits with remote operator consoles.",
    "ISO-9001 certified, 5 Asia-Pacific port retrofits.",
    "t3-vc",
    -8400,
  );
  const b3g = seedBid(t3, vg, 2_500_000, "Never revealed ghost bid.", "Minimal offshore filing.", "t3-vg", -8200);

  for (const [b, amt, score, sum] of [
    [b3a, 3_850_000, 84, "Helios Maritime Automation: 12x autonomous gantry retrofit + 5yr maintenance."],
    [b3b, 3_420_000, 92, "Nordic Grid Crane Suite: LiDAR + optical telemetry + regenerative drive packs, 5yr SLA."],
    [b3c, 3_910_000, 81, "Pacific Crest Port Robotics: 12x autonomous crane kits with remote operator consoles."],
  ] as const) {
    b.proposedTechScore = score;
    b.techScoreProposed = true;
    b.techScore = score;
    b.techScored = true;
    b.techScoreEvidence = `Blind Envelope-1 technical audit passed (${score}/100)`;
    b.techScoreEvidenceHash = sha256Hex(b.techScoreEvidence);
    b.status = "Revealed";
    b.revealedAmount = amt;
    b.revealedProposalHash = sha256Hex(sum);
    b.revealedProposalSummary = sum;
    b.revealedAt = baseNow - 3_800;
    b.meetsBounds = true;
    b.meetsTechScore = true;
  }

  b3g.status = "Forfeited";
  t3.bids.push(b3a, b3b, b3c, b3g);
  t3.winner = vb.pubkey;
  t3.winnerName = vb.name;
  t3.winningAmount = 3_420_000;
  t3.runnerUpAmount = 3_850_000;
  t3.clearingAmount = 3_420_000;
  t3.winningSlot = b3b.committedSlot;
  t3.winningProposalHash = b3b.revealedProposalHash;
  t3.auditLog.push(
    {
      id: "log-t3-rev-a",
      timestamp: baseNow - 4_000,
      slot: slot++,
      instruction: "reveal_bid",
      actor: va.name,
      summary: "Verified 150-byte SHA-256 seal → revealed 3,850,000 EUR (Tech 84/100 PASS)",
      ok: true,
    },
    {
      id: "log-t3-rev-b",
      timestamp: baseNow - 3_800,
      slot: slot++,
      instruction: "reveal_bid",
      actor: vb.name,
      summary: "Verified 150-byte SHA-256 seal → revealed 3,420,000 EUR (Tech 92/100 PASS · NEW LEADER)",
      ok: true,
    },
    {
      id: "log-t3-rev-c",
      timestamp: baseNow - 3_600,
      slot: slot++,
      instruction: "reveal_bid",
      actor: vc.name,
      summary: "Verified 150-byte SHA-256 seal → revealed 3,910,000 EUR (Tech 81/100 PASS)",
      ok: true,
    },
    {
      id: "log-t3-fin",
      timestamp: baseNow - 1_750,
      slot: slot++,
      instruction: "finalize_tender",
      actor: "Public Auditor / Watchdog",
      summary: "Permissionless finalize → Winner: Nordic Grid Technologies at 3,420,000 EUR (Runner-up: 3,850,000 EUR)",
      ok: true,
    },
    {
      id: "log-t3-forfeit",
      timestamp: baseNow - 1_700,
      slot: slot++,
      instruction: "mark_unrevealed",
      actor: "Public Auditor / Watchdog",
      summary: "Flagged Apex Shell Ventures as Forfeited (failed to reveal sealed bid)",
      ok: true,
    },
  );

  return {
    nowSec: baseNow,
    slot,
    actors,
    tenders: [t1, t2, t3],
    localReceipts,
  };
}

function cloneStore(store: BidSealStore): BidSealStore {
  return JSON.parse(JSON.stringify(store)) as BidSealStore;
}

function findTender(store: BidSealStore, tenderId: string): TenderRecord {
  const t = store.tenders.find((x) => x.id === tenderId || x.address === tenderId);
  if (!t) throw new Error(`Tender ${tenderId} not found.`);
  return t;
}

function findActor(store: BidSealStore, pubkey: string): DemoActor | undefined {
  return store.actors.find((a) => a.pubkey === pubkey);
}

/** Ensures a signed-in Google (Pollar) or Phantom user has a registered actor profile in the store. */
export function ensureUserActorAction(
  store: BidSealStore,
  params: {
    pubkey: string;
    name: string;
    org: string;
    role: DemoActor["role"];
    email?: string;
    authKind: "pollar" | "phantom";
  },
): BidSealStore {
  const existing = store.actors.find((a) => a.pubkey === params.pubkey);
  if (existing) {
    if (existing.name === params.name && existing.org === params.org && existing.authKind === params.authKind) {
      return store;
    }
    const next = cloneStore(store);
    const target = next.actors.find((a) => a.pubkey === params.pubkey)!;
    target.name = params.name;
    target.org = params.org;
    target.role = params.role;
    target.email = params.email;
    target.authKind = params.authKind;
    return next;
  }

  const next = cloneStore(store);
  next.actors.unshift({
    id: `${params.authKind}-${params.pubkey.slice(0, 8)}`,
    name: params.name,
    role: params.role,
    pubkey: params.pubkey,
    usdcBalance: 0,
    org: params.org,
    email: params.email,
    authKind: params.authKind,
  });
  return next;
}

/** Adds simulated test USDC to an account's simulator balance (no tokens are minted or sent anywhere). */
export function claimTestUsdcAction(
  store: BidSealStore,
  params: { pubkey: string; amount?: number },
): BidSealStore {
  const next = cloneStore(store);
  const grant = params.amount ?? 1_500;
  let actor = next.actors.find((a) => a.pubkey === params.pubkey);
  if (!actor) {
    actor = {
      id: `user-${params.pubkey.slice(0, 8)}`,
      name: `Account ${params.pubkey.slice(0, 6)}`,
      role: "vendor",
      pubkey: params.pubkey,
      usdcBalance: 0,
      org: "Simulator account",
    };
    next.actors.unshift(actor);
  }
  actor.usdcBalance += grant;
  next.slot += 1;
  return next;
}

export function createTenderAction(
  store: BidSealStore,
  params: {
    issuerPubkey: string;
    auditorPubkey: string;
    title: string;
    description: string;
    requirementsText: string;
    requirementsHashOverride?: string;
    currency: string;
    mode: BidMode;
    minAmount: number;
    maxAmount: number;
    minTechnicalScore?: number;
    bondAmount: number;
    commitDurationSec: number;
    techReviewDurationSec: number;
    revealDurationSec: number;
  },
): { store: BidSealStore; tender: TenderRecord } {
  const next = cloneStore(store);
  const title = params.title.trim();
  const currency = params.currency.trim().toUpperCase();
  const minTech = params.minTechnicalScore ?? 0;

  if (!title || new TextEncoder().encode(title).length > 64) fail(ERRORS.InvalidTitle);
  if (!currency || new TextEncoder().encode(currency).length > 8) fail(ERRORS.InvalidCurrency);
  if (params.auditorPubkey === params.issuerPubkey) fail(ERRORS.AuditorCannotBeIssuer);
  if (!params.requirementsText.trim() && !params.requirementsHashOverride) fail(ERRORS.EmptyRequirementsHash);
  if (!Number.isInteger(minTech) || minTech < 0 || minTech > 100) fail(ERRORS.InvalidTechnicalScore);
  if (params.commitDurationSec <= 0 || params.techReviewDurationSec < 0 || params.revealDurationSec <= 0) {
    fail(ERRORS.InvalidSchedule);
  }
  for (const length of [params.commitDurationSec, params.techReviewDurationSec, params.revealDurationSec]) {
    if (length < MIN_PHASE_SECS || length > MAX_PHASE_SECS) fail(ERRORS.InvalidWindowLength);
  }
  if (params.minAmount > 0 && params.maxAmount > 0 && params.minAmount > params.maxAmount) {
    fail(ERRORS.InvalidAmountBounds);
  }
  if (params.bondAmount < 0) fail(ERRORS.InvalidBondAmount);

  const newNum = next.tenders.reduce((m, t) => Math.max(m, t.tenderId), 0) + 1;
  const address = seededPubkey(`tender:${newNum}:${next.nowSec}`);
  const reqHash = params.requirementsHashOverride ?? sha256Hex(params.requirementsText.trim());
  const commitDeadline = next.nowSec + params.commitDurationSec;
  const revealStart = commitDeadline + params.techReviewDurationSec;
  const revealDeadline = revealStart + params.revealDurationSec;
  const issuerActor = findActor(next, params.issuerPubkey);
  const auditorActor = findActor(next, params.auditorPubkey);
  next.slot += 1;

  const tender: TenderRecord = {
    id: String(newNum),
    tenderId: newNum,
    address,
    issuer: params.issuerPubkey,
    issuerName: issuerActor?.name ?? "Issuer",
    auditor: params.auditorPubkey,
    auditorName: auditorActor?.name ?? "Auditor",
    title,
    description: params.description.trim() || "Sealed-bid tender (simulator).",
    requirementsText: params.requirementsText.trim(),
    requirementsHash: reqHash,
    currency,
    mode: params.mode,
    minAmount: params.minAmount,
    maxAmount: params.maxAmount,
    minTechnicalScore: minTech,
    bondAmount: params.bondAmount,
    vaultBalance: 0,
    commitDeadline,
    revealStart,
    revealDeadline,
    status: "Active",
    bids: [],
    eligibleRevealedCount: 0,
    hasWinner: false,
    hasRunnerUp: false,
    auditLog: [
      {
        id: `log-create-${newNum}`,
        timestamp: next.nowSec,
        slot: next.slot,
        instruction: params.bondAmount > 0 ? "create_bonded_tender" : "create_tender",
        actor: issuerActor?.name ?? params.issuerPubkey,
        summary: `Froze requirements hash ${reqHash.slice(0, 12)}… (${params.mode}${minTech > 0 ? `, min tech ${minTech}/100` : ""}, ${params.bondAmount > 0 ? `${params.bondAmount} ${currency} bond` : "Records-Only"})`,
        ok: true,
      },
    ],
  };

  next.tenders.unshift(tender);
  return { store: next, tender };
}

export function commitBidAction(
  store: BidSealStore,
  params: {
    tenderId: string;
    bidderPubkey: string;
    commitment: string;
    technicalHash: string;
    technicalSummary: string;
    managed?: boolean;
    bondBoxSwept?: boolean;
    receipt?: SealReceipt;
  },
): BidSealStore {
  const next = cloneStore(store);
  const tender = findTender(next, params.tenderId);

  if (tender.status !== "Active") fail(ERRORS.TenderNotActive);
  if (next.nowSec >= tender.commitDeadline) fail(ERRORS.CommitWindowClosed);
  if (params.bidderPubkey === tender.issuer || params.bidderPubkey === tender.auditor) {
    fail(ERRORS.InsiderCannotBid);
  }
  if (!params.commitment || /^0+$/.test(params.commitment)) fail(ERRORS.InvalidCommitment);
  if (!params.technicalHash || /^0+$/.test(params.technicalHash)) fail(ERRORS.InvalidTechnicalHash);

  const actor = findActor(next, params.bidderPubkey);
  const isManaged = Boolean(params.managed || actor?.authKind === "pollar");

  const existing = tender.bids.find((b) => b.bidder === params.bidderPubkey);
  if (existing) {
    // Relayer path: plain `init` on-chain, so a second managed bid fails (simulator-only code).
    if (isManaged) fail(ERRORS.DuplicateBid);
    // Fix S5: a bid the key's owner signed can never be replaced...
    if (!existing.managed || existing.status !== "Committed") fail(ERRORS.BidAlreadyCommitted);
    // ...but the owner replaces a relayer-created (managed) bid before the deadline. Reviews of the
    // replaced dossier are void; an already-credited bond stays locked (no second bond).
    next.slot += 3;
    existing.managed = false;
    existing.commitment = params.commitment.toLowerCase();
    existing.technicalHash = params.technicalHash.toLowerCase();
    existing.technicalSummary = params.technicalSummary.trim() || "Technical dossier hash attached.";
    existing.committedAt = next.nowSec;
    existing.committedSlot = next.slot;
    existing.disqualificationProposed = false;
    existing.disqualificationReason = undefined;
    existing.disqualificationReasonHash = undefined;
    existing.proposedTechScore = undefined;
    existing.techScoreProposed = false;
    existing.techScoreEvidence = undefined;
    existing.techScoreEvidenceHash = undefined;
    existing.techScore = undefined;
    existing.techScored = false;
    tender.auditLog.push({
      id: `log-replace-${next.slot}`,
      timestamp: next.nowSec,
      slot: next.slot,
      instruction: tender.bondAmount > 0 ? "commit_bonded_bid" : "commit_bid",
      actor: existing.bidderName,
      summary: `Owner replaced a relayer-created bid with its own signed seal ${existing.commitment.slice(0, 12)}…`,
      ok: true,
    });
    if (params.receipt) next.localReceipts[`${tender.address}:${params.bidderPubkey}`] = params.receipt;
    return next;
  }

  if (tender.bondAmount > 0) {
    if (isManaged && params.bondBoxSwept === false) {
      fail(ERRORS.BondBoxInsufficient);
    }
    if (!actor || actor.usdcBalance < tender.bondAmount) {
      if (isManaged) fail(ERRORS.BondBoxInsufficient);
      throw new BidSealProgramError(
        6100,
        "InsufficientBondBalance",
        `Insufficient balance for ${tender.bondAmount} ${tender.currency} refundable bond. Claim free test USDC first.`,
      );
    }
    actor.usdcBalance -= tender.bondAmount;
    tender.vaultBalance += tender.bondAmount;
  }

  next.slot += 3;
  const bid: BidRecord = {
    tenderAddress: tender.address,
    bidder: params.bidderPubkey,
    bidderName: actor?.name ?? params.bidderPubkey.slice(0, 8),
    managed: isManaged,
    commitment: params.commitment.toLowerCase(),
    technicalHash: params.technicalHash.toLowerCase(),
    technicalSummary: params.technicalSummary.trim() || "Technical dossier hash attached.",
    committedAt: next.nowSec,
    committedSlot: next.slot,
    status: "Committed",
    disqualificationProposed: false,
    techScoreProposed: false,
    techScored: false,
    bondLocked: tender.bondAmount,
    bondSettled: tender.bondAmount === 0,
  };

  const ixName = isManaged
    ? tender.bondAmount > 0
      ? "sweep_bonded_bid"
      : "commit_managed_bid"
    : tender.bondAmount > 0
      ? "commit_bonded_bid"
      : "commit_bid";

  tender.bids.push(bid);
  tender.auditLog.push({
    id: `log-commit-${next.slot}`,
    timestamp: next.nowSec,
    slot: next.slot,
    instruction: ixName,
    actor: bid.bidderName,
    summary: isManaged
      ? `Google (preview) sealed bid ${bid.commitment.slice(0, 12)}… recorded as a relayer submission${tender.bondAmount > 0 ? ` with a ${tender.bondAmount} ${tender.currency} simulated bond` : ""}`
      : `Sealed bid ${bid.commitment.slice(0, 12)}… committed (price hidden)`,
    ok: true,
  });

  if (params.receipt) {
    next.localReceipts[`${tender.address}:${params.bidderPubkey}`] = params.receipt;
  }

  return next;
}

export function proposeTechnicalScoreAction(
  store: BidSealStore,
  params: {
    tenderId: string;
    callerPubkey: string;
    bidderPubkey: string;
    score: number;
    evidenceText: string;
  },
): BidSealStore {
  const next = cloneStore(store);
  const tender = findTender(next, params.tenderId);
  if (params.callerPubkey !== tender.issuer) fail(ERRORS.UnauthorizedIssuer);
  if (tender.status !== "Active") fail(ERRORS.TenderNotActive);
  if (next.nowSec >= tender.revealStart) fail(ERRORS.CannotScoreAfterRevealStart);

  const bid = tender.bids.find((b) => b.bidder === params.bidderPubkey);
  if (!bid || bid.status !== "Committed") fail(ERRORS.BidNotCommitted);
  // Fix S1: once the auditor has co-signed, the score is final (re-proposing used to void it).
  if (bid.techScored) fail(ERRORS.TechnicalScoreAlreadyConfirmed);
  if (!Number.isInteger(params.score) || params.score < 0 || params.score > 100) {
    fail(ERRORS.InvalidTechnicalScore);
  }
  if (!params.evidenceText.trim()) fail(ERRORS.EmptyEvidenceHash);

  const evidenceHash = sha256Hex(params.evidenceText.trim());
  bid.proposedTechScore = params.score;
  bid.techScoreProposed = true;
  bid.techScoreEvidence = params.evidenceText.trim();
  bid.techScoreEvidenceHash = evidenceHash;

  next.slot += 2;
  tender.auditLog.push({
    id: `log-prop-score-${next.slot}`,
    timestamp: next.nowSec,
    slot: next.slot,
    instruction: "propose_technical_score",
    actor: tender.issuerName,
    summary: `Proposed blind Envelope-1 score ${params.score}/100 for ${bid.bidderName} (awaiting Auditor co-signature)`,
    ok: true,
  });
  return next;
}

export function confirmTechnicalScoreAction(
  store: BidSealStore,
  params: {
    tenderId: string;
    callerPubkey: string;
    bidderPubkey: string;
    score: number;
    evidenceHash: string;
  },
): BidSealStore {
  const next = cloneStore(store);
  const tender = findTender(next, params.tenderId);
  if (params.callerPubkey !== tender.auditor) fail(ERRORS.UnauthorizedAuditor);
  if (tender.status !== "Active") fail(ERRORS.TenderNotActive);
  if (next.nowSec >= tender.revealStart) fail(ERRORS.CannotScoreAfterRevealStart);

  const bid = tender.bids.find((b) => b.bidder === params.bidderPubkey);
  if (!bid || bid.status !== "Committed") fail(ERRORS.BidNotCommitted);
  if (!bid.techScoreProposed) fail(ERRORS.TechnicalScoreNotProposed);
  if (bid.proposedTechScore !== params.score || bid.techScoreEvidenceHash !== params.evidenceHash) {
    fail(ERRORS.TechnicalScoreMismatch);
  }

  bid.techScore = params.score;
  bid.techScored = true;

  next.slot += 2;
  tender.auditLog.push({
    id: `log-conf-score-${next.slot}`,
    timestamp: next.nowSec,
    slot: next.slot,
    instruction: "confirm_technical_score",
    actor: tender.auditorName,
    summary: `Co-signed blind score ${params.score}/100 for ${bid.bidderName} before financial prices opened`,
    ok: true,
  });
  return next;
}

export function proposeDisqualificationAction(
  store: BidSealStore,
  params: { tenderId: string; callerPubkey: string; bidderPubkey: string; reasonText: string },
): BidSealStore {
  const next = cloneStore(store);
  const tender = findTender(next, params.tenderId);
  if (params.callerPubkey !== tender.issuer) fail(ERRORS.UnauthorizedIssuer);
  if (tender.status !== "Active") fail(ERRORS.TenderNotActive);
  if (next.nowSec >= tender.revealStart) fail(ERRORS.CannotDisqualifyAfterRevealStart);

  const bid = tender.bids.find((b) => b.bidder === params.bidderPubkey);
  if (!bid || bid.status !== "Committed") fail(ERRORS.BidNotCommitted);
  if (!params.reasonText.trim()) fail(ERRORS.EmptyReasonHash);

  const reasonHash = sha256Hex(params.reasonText.trim());
  bid.disqualificationProposed = true;
  bid.disqualificationReason = params.reasonText.trim();
  bid.disqualificationReasonHash = reasonHash;
  next.slot += 2;
  tender.auditLog.push({
    id: `log-prop-dq-${next.slot}`,
    timestamp: next.nowSec,
    slot: next.slot,
    instruction: "propose_disqualification",
    actor: tender.issuerName,
    summary: `Proposed blind Envelope-1 disqualification for ${bid.bidderName} (awaiting independent Auditor confirmation)`,
    ok: true,
  });
  return next;
}

export function confirmDisqualificationAction(
  store: BidSealStore,
  params: { tenderId: string; callerPubkey: string; bidderPubkey: string; reasonHash: string },
): BidSealStore {
  const next = cloneStore(store);
  const tender = findTender(next, params.tenderId);
  if (params.callerPubkey !== tender.auditor) fail(ERRORS.UnauthorizedAuditor);
  if (tender.status !== "Active") fail(ERRORS.TenderNotActive);
  if (next.nowSec >= tender.revealStart) fail(ERRORS.CannotDisqualifyAfterRevealStart);

  const bid = tender.bids.find((b) => b.bidder === params.bidderPubkey);
  if (!bid || bid.status !== "Committed") fail(ERRORS.BidNotCommitted);
  if (!bid.disqualificationProposed) fail(ERRORS.DisqualificationNotProposed);
  if (bid.disqualificationReasonHash !== params.reasonHash) fail(ERRORS.ReasonHashMismatch);

  bid.status = "Disqualified";
  next.slot += 2;
  tender.auditLog.push({
    id: `log-conf-dq-${next.slot}`,
    timestamp: next.nowSec,
    slot: next.slot,
    instruction: "confirm_disqualification",
    actor: tender.auditorName,
    summary: `Co-signed blind Envelope-1 disqualification for ${bid.bidderName} before prices were revealed`,
    ok: true,
  });
  return next;
}

export function revealBidAction(
  store: BidSealStore,
  params: {
    tenderId: string;
    bidderPubkey: string;
    amount: number;
    proposalHash: string;
    proposalSummary?: string;
    salt: string;
  },
): BidSealStore {
  const next = cloneStore(store);
  const tender = findTender(next, params.tenderId);
  if (tender.status !== "Active") fail(ERRORS.TenderNotActive);
  if (next.nowSec < tender.revealStart) fail(ERRORS.RevealNotOpen);
  if (next.nowSec >= tender.revealDeadline) fail(ERRORS.RevealWindowClosed);

  const bid = tender.bids.find((b) => b.bidder === params.bidderPubkey);
  if (!bid) throw new BidSealProgramError(6101, "BidNotFound", "No sealed commitment found for this bidder.");
  // Fix S2a: reveal is permissionless. The preimage binds tender + bidder + amount + proposal + salt,
  // so whoever holds the receipt can open the bid, but only exactly as it was sealed.
  if (bid.status === "Disqualified") fail(ERRORS.BidderDisqualified);
  if (bid.status !== "Committed") fail(ERRORS.AlreadyRevealed);
  if (!Number.isInteger(params.amount) || params.amount <= 0) fail(ERRORS.InvalidBidAmount);

  const expected = computeBidCommitmentHex({
    tender: tender.address,
    bidder: bid.bidder,
    amount: BigInt(params.amount),
    proposalHashHex: params.proposalHash,
    saltHex: params.salt,
  });
  if (expected !== bid.commitment) fail(ERRORS.CommitmentMismatch);

  const meetsBounds = amountMeetsBounds(BigInt(params.amount), BigInt(tender.minAmount), BigInt(tender.maxAmount));
  // Fix S1: only a score co-signed BELOW the floor excludes a bid; unscored or one-signature bids stay eligible.
  const meetsTechScore =
    tender.minTechnicalScore === 0 || !bid.techScored || (bid.techScore ?? 0) >= tender.minTechnicalScore;

  bid.status = "Revealed";
  bid.revealedAmount = params.amount;
  bid.revealedProposalHash = params.proposalHash.toLowerCase();
  bid.revealedProposalSummary = params.proposalSummary ?? "Proposal hash matched the seal.";
  bid.revealedAt = next.nowSec;
  bid.meetsBounds = meetsBounds;
  bid.meetsTechScore = meetsTechScore;

  let isLeader = false;
  if (meetsBounds && meetsTechScore) {
    tender.eligibleRevealedCount += 1;

    if (
      isBetterBid({
        mode: tender.mode,
        candidateAmount: BigInt(params.amount),
        candidateSlot: BigInt(bid.committedSlot),
        candidateBidder: bid.bidder,
        hasCurrent: tender.hasWinner,
        currentAmount: BigInt(tender.winningAmount ?? 0),
        currentSlot: BigInt(tender.winningSlot ?? 0),
        currentBidder: tender.winner ?? bid.bidder,
      })
    ) {
      if (tender.hasWinner && tender.winningAmount !== undefined) {
        tender.hasRunnerUp = true;
        tender.runnerUpAmount = tender.winningAmount;
      }
      tender.hasWinner = true;
      tender.winner = bid.bidder;
      tender.winnerName = bid.bidderName;
      tender.winningAmount = params.amount;
      tender.winningSlot = bid.committedSlot;
      tender.winningProposalHash = bid.revealedProposalHash;
      isLeader = true;
    } else if (
      !tender.hasRunnerUp ||
      isBetterAmount(tender.mode, BigInt(params.amount), BigInt(tender.runnerUpAmount ?? 0))
    ) {
      tender.hasRunnerUp = true;
      tender.runnerUpAmount = params.amount;
    }

    tender.clearingAmount = Number(
      computeClearingAmount({
        mode: tender.mode,
        winningAmount: BigInt(tender.winningAmount ?? 0),
        hasRunnerUp: tender.hasRunnerUp,
        runnerUpAmount: BigInt(tender.runnerUpAmount ?? 0),
        minAmount: BigInt(tender.minAmount),
      }),
    );
  }

  next.slot += 2;
  const note = !meetsTechScore
    ? ` (ineligible: co-signed technical score ${bid.techScore} < ${tender.minTechnicalScore})`
    : !meetsBounds
      ? " (outside budget/reserve)"
      : isLeader
        ? tender.mode === "VickreySecondPrice"
          ? ` (NEW LEADER · Vickrey clearing: ${tender.clearingAmount?.toLocaleString("en-US")} ${tender.currency})`
          : " (NEW LEADER)"
        : "";

  tender.auditLog.push({
    id: `log-reveal-${next.slot}`,
    timestamp: next.nowSec,
    slot: next.slot,
    instruction: "reveal_bid",
    actor: bid.bidderName,
    summary: `Unsealed & verified 150-byte hash → ${params.amount.toLocaleString("en-US")} ${tender.currency}${note}`,
    ok: true,
  });
  return next;
}

export function finalizeTenderAction(
  store: BidSealStore,
  params: { tenderId: string; callerPubkey: string },
): BidSealStore {
  const next = cloneStore(store);
  const tender = findTender(next, params.tenderId);
  if (tender.status !== "Active") fail(ERRORS.TenderNotActive);
  if (next.nowSec < tender.revealDeadline) fail(ERRORS.RevealStillOpen);

  tender.status = "Finalized";
  next.slot += 2;
  const actor = findActor(next, params.callerPubkey);
  tender.auditLog.push({
    id: `log-fin-${next.slot}`,
    timestamp: next.nowSec,
    slot: next.slot,
    instruction: "finalize_tender",
    actor: actor?.name ?? "Permissionless Caller",
    summary: tender.hasWinner
      ? tender.mode === "VickreySecondPrice"
        ? `Finalized permissionlessly → Winner: ${tender.winnerName} (Bid ${tender.winningAmount?.toLocaleString("en-US")} ${tender.currency}, Vickrey Clearing Price: ${tender.clearingAmount?.toLocaleString("en-US")} ${tender.currency})`
        : `Finalized permissionlessly → Winner: ${tender.winnerName} (${tender.winningAmount?.toLocaleString("en-US")} ${tender.currency})`
      : "Finalized permissionlessly → No compliant bids met technical & reserve rules",
    ok: true,
  });
  return next;
}

export function claimBondAction(
  store: BidSealStore,
  params: { tenderId: string; bidderPubkey: string },
): BidSealStore {
  const next = cloneStore(store);
  const tender = findTender(next, params.tenderId);
  if (tender.bondAmount <= 0) fail(ERRORS.NotBondedTender);
  const bid = tender.bids.find((b) => b.bidder === params.bidderPubkey);
  if (!bid) throw new BidSealProgramError(6101, "BidNotFound", "Bid not found.");
  if (bid.bondLocked <= 0 || bid.bondSettled) fail(ERRORS.BondAlreadySettled);

  const eligible = bid.status === "Disqualified" || (tender.status === "Finalized" && bid.status === "Revealed");
  if (!eligible) fail(ERRORS.BondNotClaimable);

  bid.bondSettled = true;
  tender.vaultBalance -= bid.bondLocked;
  const actor = findActor(next, bid.bidder);
  if (actor) actor.usdcBalance += bid.bondLocked;

  next.slot += 2;
  tender.auditLog.push({
    id: `log-claim-${next.slot}`,
    timestamp: next.nowSec,
    slot: next.slot,
    instruction: "claim_bond",
    actor: bid.bidderName,
    summary: `Refunded ${bid.bondLocked} ${tender.currency} simulated bond to ${bid.bidderName}`,
    ok: true,
  });
  return next;
}

export function forfeitOrSlashAction(
  store: BidSealStore,
  params: { tenderId: string; callerPubkey: string; bidderPubkey: string },
): BidSealStore {
  const next = cloneStore(store);
  const tender = findTender(next, params.tenderId);
  if (tender.status !== "Finalized") fail(ERRORS.TenderNotFinalized);
  const bid = tender.bids.find((b) => b.bidder === params.bidderPubkey);
  if (!bid || bid.status !== "Committed") fail(ERRORS.BidNotUnrevealed);

  const slashed = bid.bondLocked;
  bid.status = "Forfeited";
  bid.bondSettled = true;
  if (slashed > 0) {
    // The program burns slashed bonds (they used to be paid to the issuer): nobody receives them.
    tender.vaultBalance -= slashed;
  }

  next.slot += 2;
  const caller = findActor(next, params.callerPubkey);
  tender.auditLog.push({
    id: `log-slash-${next.slot}`,
    timestamp: next.nowSec,
    slot: next.slot,
    instruction: slashed > 0 ? "slash_unrevealed_bond" : "mark_unrevealed",
    actor: caller?.name ?? "Permissionless Caller",
    summary:
      slashed > 0
        ? `Unrevealed bid by ${bid.bidderName}: ${slashed} ${tender.currency} simulated bond burned (nobody receives it)`
        : `Marked the unrevealed bid by ${bid.bidderName} as forfeited`,
    ok: true,
  });
  return next;
}

export function cancelTenderAction(
  store: BidSealStore,
  params: { tenderId: string; callerPubkey: string },
): BidSealStore {
  const next = cloneStore(store);
  const tender = findTender(next, params.tenderId);
  if (params.callerPubkey !== tender.issuer) fail(ERRORS.UnauthorizedIssuer);
  if (tender.status !== "Active") fail(ERRORS.TenderNotActive);
  if (tender.bids.length > 0) fail(ERRORS.CannotCancelWithBids);

  tender.status = "Cancelled";
  next.slot += 2;
  tender.auditLog.push({
    id: `log-cancel-${next.slot}`,
    timestamp: next.nowSec,
    slot: next.slot,
    instruction: "cancel_tender",
    actor: tender.issuerName,
    summary: "Tender cancelled cleanly before any bids were submitted",
    ok: true,
  });
  return next;
}

export type PhaseJumpTarget = "Commit" | "TechnicalReview" | "Reveal" | "Finalizable";

const PHASE_ORDER: Record<PhaseJumpTarget, number> = { Commit: 0, TechnicalReview: 1, Reveal: 2, Finalizable: 3 };

/**
 * True when the simulator clock can fast-forward this tender to `target`. Like Solana's clock, the
 * simulator clock only moves forward, so a closed phase can never be reopened.
 */
export function canJumpToPhase(store: BidSealStore, tenderId: string, target: PhaseJumpTarget): boolean {
  const tender = store.tenders.find((x) => x.id === tenderId || x.address === tenderId);
  if (!tender || tender.status !== "Active") return false;
  const phase = getTenderPhase(tender, store.nowSec);
  if (phase === "Finalized" || phase === "Cancelled") return false;
  return PHASE_ORDER[target] > PHASE_ORDER[phase];
}

/**
 * Fast-forwards the simulator's shared clock (all tenders) into `target` for one tender.
 * Throws `ClockOnlyMovesForward` instead of moving time backwards.
 */
export function jumpToPhase(store: BidSealStore, tenderId: string, target: PhaseJumpTarget): BidSealStore {
  if (!canJumpToPhase(store, tenderId, target)) {
    throw new BidSealProgramError(
      6102,
      "ClockOnlyMovesForward",
      "The simulator clock only moves forward, like Solana's clock: this tender is already in or past that phase. Reset the simulator to start over.",
    );
  }
  const next = cloneStore(store);
  const tender = findTender(next, tenderId);
  let targetSec = next.nowSec;
  if (target === "TechnicalReview") {
    targetSec = Math.max(tender.commitDeadline, Math.min(tender.commitDeadline + 60, tender.revealStart - 60));
  } else if (target === "Reveal") {
    targetSec = Math.min(tender.revealStart + 60, tender.revealDeadline - 1);
  } else if (target === "Finalizable") {
    targetSec = tender.revealDeadline + 60;
  }
  next.nowSec = Math.max(next.nowSec + 1, targetSec);
  next.slot += 25;
  return next;
}

/** Where the same refusal is asserted against the compiled program (LiteSVM tests in Rust). */
export interface ProgramTestRef {
  file: string;
  test: string;
}

const PROGRAM_TESTS = "programs/bidseal/tests/test_bidseal.rs";
const PROGRAM_ATTACK_TESTS = "programs/bidseal/tests/test_attacks.rs";

export interface CheatScenarioResult {
  id: string;
  title: string;
  attackerStory: string;
  instruction: string;
  blocked: boolean;
  errorCode: string;
  errorMessage: string;
  /** The rule that refuses the attack (what the simulator checks, mirroring the program). */
  whyImpossible: string;
  /** Rust test that asserts the same error on the compiled program, or null if none does yet. */
  programTest: ProgramTestRef | null;
}

/**
 * Runs 12 rigging attempts against the in-browser SIMULATOR (not against Solana) and returns the
 * error each one gets. `programTest` names the Rust test that checks the same refusal on the
 * compiled program.
 */
export function runAdversarialCheatSuite(): CheatScenarioResult[] {
  const base = createInitialStore();
  const issuer = base.actors.find((a) => a.id === "issuer")!;
  const auditor = base.actors.find((a) => a.id === "auditor")!;
  const va = base.actors.find((a) => a.id === "vendor_a")!;
  const vb = base.actors.find((a) => a.id === "vendor_b")!;
  const vc = base.actors.find((a) => a.id === "vendor_c")!;
  const vg = base.actors.find((a) => a.id === "vendor_ghost")!;

  const runCapture = (fn: () => void): { blocked: boolean; code: string; msg: string } => {
    try {
      fn();
      return { blocked: false, code: "OK", msg: "Unexpectedly succeeded" };
    } catch (e) {
      if (e instanceof BidSealProgramError) {
        return { blocked: true, code: `Error ${e.code}: ${e.nameCode}`, msg: e.message };
      }
      return { blocked: true, code: "Error", msg: String(e) };
    }
  };

  // 1. Insider bribery / self-bidding
  const atk1 = runCapture(() => {
    commitBidAction(base, {
      tenderId: "2",
      bidderPubkey: issuer.pubkey,
      commitment: sha256Hex("insider"),
      technicalHash: sha256Hex("insider-tech"),
      technicalSummary: "Insider shell",
    });
  });

  // 2. Late bid injection after commit_deadline
  const atk2 = runCapture(() => {
    commitBidAction(base, {
      tenderId: "1",
      bidderPubkey: seededPubkey("late_friend"),
      commitment: sha256Hex("late"),
      technicalHash: sha256Hex("late-tech"),
      technicalSummary: "Late connected vendor",
    });
  });

  // 3. Price tampering during reveal (shaving $1 after seeing rival)
  const t1Reveal = jumpToPhase(base, "1", "Reveal");
  const rVa = t1Reveal.localReceipts[`${t1Reveal.tenders[0].address}:${va.pubkey}`];
  const atk3 = runCapture(() => {
    revealBidAction(t1Reveal, {
      tenderId: "1",
      bidderPubkey: va.pubkey,
      amount: Number(rVa.amount) - 1,
      proposalHash: rVa.proposalHash,
      salt: rVa.salt,
    });
  });

  // 4. Copying a rival's sealed hash to front-run/steal their bid
  const t2WithCopy = commitBidAction(base, {
    tenderId: "2",
    bidderPubkey: vc.pubkey,
    commitment: base.tenders[1].bids[0].commitment,
    technicalHash: sha256Hex("stolen"),
    technicalSummary: "Copied seal",
  });
  const t2Reveal = jumpToPhase(t2WithCopy, "2", "Reveal");
  const r2Va = t2Reveal.localReceipts[`${t2Reveal.tenders[1].address}:${va.pubkey}`];
  const atk4 = runCapture(() => {
    revealBidAction(t2Reveal, {
      tenderId: "2",
      bidderPubkey: vc.pubkey,
      amount: Number(r2Va.amount),
      proposalHash: r2Va.proposalHash,
      salt: r2Va.salt,
    });
  });

  // 5. Post-reveal selective disqualification
  const atk5 = runCapture(() => {
    proposeDisqualificationAction(t1Reveal, {
      tenderId: "1",
      callerPubkey: issuer.pubkey,
      bidderPubkey: vb.pubkey,
      reasonText: "Fabricated compliance excuse after seeing lowest bid",
    });
  });

  // 6. Unilateral disqualification without independent Auditor
  const t1Proposed = proposeDisqualificationAction(base, {
    tenderId: "1",
    callerPubkey: issuer.pubkey,
    bidderPubkey: vg.pubkey,
    reasonText: "Missing ISO-27001 certification",
  });
  const atk6 = runCapture(() => {
    confirmDisqualificationAction(t1Proposed, {
      tenderId: "1",
      callerPubkey: issuer.pubkey,
      bidderPubkey: vg.pubkey,
      reasonHash: sha256Hex("Missing ISO-27001 certification"),
    });
  });

  // 7. Cancelling tender after sealed bids arrived
  const atk7 = runCapture(() => {
    cancelTenderAction(base, { tenderId: "1", callerPubkey: issuer.pubkey });
  });

  // 8. Ghost bidder refuses to reveal and tries to reclaim 500 USDC bond
  const t2Done = finalizeTenderAction(jumpToPhase(base, "2", "Finalizable"), {
    tenderId: "2",
    callerPubkey: auditor.pubkey,
  });
  const atk8 = runCapture(() => {
    claimBondAction(t2Done, { tenderId: "2", bidderPubkey: vg.pubkey });
  });

  // 9. Post-reveal technical score inflation (re-scoring a friend after seeing prices)
  const atk9 = runCapture(() => {
    proposeTechnicalScoreAction(t1Reveal, {
      tenderId: "1",
      callerPubkey: issuer.pubkey,
      bidderPubkey: vg.pubkey,
      score: 95,
      evidenceText: "Retroactively inflated friend's score from 54 -> 95 after seeing prices",
    });
  });

  // 10. Unilateral technical score confirmation without Independent Auditor
  const atk10 = runCapture(() => {
    confirmTechnicalScoreAction(base, {
      tenderId: "1",
      callerPubkey: issuer.pubkey, // Not the auditor!
      bidderPubkey: vb.pubkey,
      score: 91,
      evidenceHash: base.tenders[0].bids[1].techScoreEvidenceHash ?? "",
    });
  });

  // 11. Compromised relayer tries to sweep a Google bidder's deposit box without real USDC inside
  const atk11 = runCapture(() => {
    commitBidAction(base, {
      tenderId: "2",
      bidderPubkey: seededPubkey("empty_pollar_user"),
      commitment: sha256Hex("pollar-unfunded"),
      technicalHash: sha256Hex("pollar-tech"),
      technicalSummary: "Unfunded Pollar bid",
      managed: true,
      bondBoxSwept: false,
    });
  });

  // 12. The issuer alone voids the auditor's co-signed score by re-proposing it (review finding S1)
  const atk12 = runCapture(() => {
    proposeTechnicalScoreAction(base, {
      tenderId: "1",
      callerPubkey: issuer.pubkey,
      bidderPubkey: va.pubkey, // Helios: co-signed 88/100 in the seed data
      score: 40,
      evidenceText: "Re-score Helios below the floor just before reveal",
    });
  });

  const t = (test: string, file: string = PROGRAM_TESTS): ProgramTestRef => ({ file, test });

  return [
    {
      id: "atk-insider",
      title: "1. The issuer bids on its own tender",
      attackerStory: "The buying official tries to submit a sealed bid with the issuer key.",
      instruction: "commit_bonded_bid",
      blocked: atk1.blocked,
      errorCode: atk1.code,
      errorMessage: atk1.msg,
      whyImpossible:
        "The issuer and auditor keys cannot bid (InsiderCannotBid). Other keys they control can, so this stops only the obvious case.",
      programTest: t("adversarial_attacks_are_all_rejected_on_chain"),
    },
    {
      id: "atk-late",
      title: "2. A late bid after the deadline",
      attackerStory: "A favoured supplier tries to slip a sealed bid in after the commit deadline.",
      instruction: "commit_bid",
      blocked: atk2.blocked,
      errorCode: atk2.code,
      errorMessage: atk2.msg,
      whyImpossible: "Every commit requires now < commit_deadline (the program reads Solana's Clock).",
      programTest: t("adversarial_attacks_are_all_rejected_on_chain"),
    },
    {
      id: "atk-tamper",
      title: "3. Changing a price by 1 at reveal",
      attackerStory: "After seeing a rival's price, a supplier tries to reveal its own bid 1 unit lower.",
      instruction: "reveal_bid",
      blocked: atk3.blocked,
      errorCode: atk3.code,
      errorMessage: atk3.msg,
      whyImpossible:
        "The seal is SHA-256 over 150 bytes (tender, bidder, amount, proposal hash, salt); any change gives a different hash.",
      programTest: t("adversarial_attacks_are_all_rejected_on_chain"),
    },
    {
      id: "atk-copy",
      title: "4. Copying a rival's seal",
      attackerStory: "An attacker copies Helios Compute's 32-byte commitment and tries to reveal it as its own.",
      instruction: "reveal_bid",
      blocked: atk4.blocked,
      errorCode: atk4.code,
      errorMessage: atk4.msg,
      whyImpossible: "The bidder's address is inside the sealed bytes, so a copied hash cannot be opened by another key.",
      programTest: t("adversarial_attacks_are_all_rejected_on_chain"),
    },
    {
      id: "atk-post-dq",
      title: "5. Disqualifying the winner after prices open",
      attackerStory: "Once prices are revealed and an outsider leads, the official tries to disqualify them.",
      instruction: "propose_disqualification",
      blocked: atk5.blocked,
      errorCode: atk5.code,
      errorMessage: atk5.msg,
      whyImpossible: "Disqualification is only possible before reveal_start.",
      programTest: t("two_envelope_disqualification_requires_auditor_and_locks_at_reveal"),
    },
    {
      id: "atk-single-dq",
      title: "6. Disqualifying without the auditor",
      attackerStory: "The issuer tries to confirm its own disqualification proposal.",
      instruction: "confirm_disqualification",
      blocked: atk6.blocked,
      errorCode: atk6.code,
      errorMessage: atk6.msg,
      whyImpossible: "Only the auditor key (which must differ from the issuer) can confirm, and only the same reason hash.",
      programTest: t("two_envelope_disqualification_requires_auditor_and_locks_at_reveal"),
    },
    {
      id: "atk-cancel",
      title: "7. Cancelling because the favourite will lose",
      attackerStory: "The agency tries to cancel a tender after sealed bids have arrived.",
      instruction: "cancel_tender",
      blocked: atk7.blocked,
      errorCode: atk7.code,
      errorMessage: atk7.msg,
      whyImpossible: "cancel_tender only works while the tender has zero bids.",
      programTest: t("adversarial_attacks_are_all_rejected_on_chain"),
    },
    {
      id: "atk-ghost-bond",
      title: "8. A bidder who never reveals takes its bond back",
      attackerStory: "A decoy bidder seals a bid, never reveals it, then tries to reclaim its 500 USDC bond.",
      instruction: "claim_bond",
      blocked: atk8.blocked,
      errorCode: atk8.code,
      errorMessage: atk8.msg,
      whyImpossible:
        "Only bidders who revealed (or were disqualified before reveal) can claim. Unrevealed bonds are burned, so nobody (not even the issuer) profits from a bid that never opens.",
      programTest: t("bonded_escrow_refunds_honest_bidders_and_slashes_ghost_bidder"),
    },
    {
      id: "atk-score-inflate",
      title: "9. Raising a technical score after prices open",
      attackerStory:
        "After prices open, an official sees that a friend bid lowest but scored 54/100 (floor 75) and tries to re-score it to 95.",
      instruction: "propose_technical_score",
      blocked: atk9.blocked,
      errorCode: atk9.code,
      errorMessage: atk9.msg,
      whyImpossible: "Technical scores can only be proposed or confirmed before reveal_start (CannotScoreAfterRevealStart).",
      programTest: t("blind_envelope1_technical_scoring_locks_at_reveal_and_blocks_score_inflation"),
    },
    {
      id: "atk-score-unilateral",
      title: "10. Confirming a score without the auditor",
      attackerStory: "The issuer tries to confirm a 91/100 technical score on its own.",
      instruction: "confirm_technical_score",
      blocked: atk10.blocked,
      errorCode: atk10.code,
      errorMessage: atk10.msg,
      whyImpossible:
        "Only the auditor key can confirm, and only the exact (score, evidence hash) the issuer proposed (has_one = auditor @ UnauthorizedAuditor).",
      programTest: t("blind_envelope1_technical_scoring_locks_at_reveal_and_blocks_score_inflation"),
    },
    {
      id: "atk-pollar-unfunded",
      title: "11. Recording a Google bid with an empty bond box",
      attackerStory: "The relayer tries to record a 500 USDC bonded Google bid when no USDC reached the bidder's bond box.",
      instruction: "sweep_bonded_bid",
      blocked: atk11.blocked,
      errorCode: atk11.code,
      errorMessage: atk11.msg,
      whyImpossible:
        "sweep_bonded_bid checks the bond box balance. In this simulator the box is a flag; the program reads the real token account.",
      programTest: t("pollar_google_managed_bids_and_per_bidder_bond_box_security"),
    },
    {
      id: "atk-void-cosigned-score",
      title: "12. Voiding the auditor's co-signed score",
      attackerStory:
        "Just before reveal, the issuer re-proposes Helios Compute's co-signed 88/100 as 40/100 to push it below the 75 floor without the auditor.",
      instruction: "propose_technical_score",
      blocked: atk12.blocked,
      errorCode: atk12.code,
      errorMessage: atk12.msg,
      whyImpossible:
        "A co-signed score is final (TechnicalScoreAlreadyConfirmed). Before the review fix S1, re-proposing silently cancelled the auditor's signature.",
      programTest: t("s1_single_official_can_no_longer_exclude_a_bidder", PROGRAM_ATTACK_TESTS),
    },
  ];
}
