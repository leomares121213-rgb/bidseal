/**
 * Turns wallet, RPC, Anchor and BidSeal program errors into plain messages.
 * Program errors are matched by NAME (looked up from the IDL by code), so a
 * renumbered error code after a program change still maps to the right text.
 */

import { DEVNET_FAUCET_URL, DEVNET_PROGRAM_ID } from "./config";
import { idlErrorByCode, idlErrorByName } from "./idl";

export type DevnetErrorKind = "program" | "anchor" | "wallet" | "funds" | "network" | "app" | "unknown";

export interface DevnetErrorInfo {
  kind: DevnetErrorKind;
  title: string;
  detail: string;
  code?: number;
  name?: string;
}

/** Plain-language text for BidSeal program errors, keyed by the Rust variant name. */
export const PROGRAM_ERROR_TEXT: Record<string, string> = {
  InvalidTitle: "The title must be 1 to 64 bytes long.",
  InvalidCurrency: "The currency label must be 1 to 8 bytes long (for example USDC).",
  AuditorCannotBeIssuer: "The auditor must be a different wallet from the issuer.",
  EmptyRequirementsHash: "The requirements fingerprint cannot be empty.",
  InvalidSchedule:
    "The schedule was rejected: bidding must close in the future, the reveal must start at or after bidding closes, and the reveal must end after it starts.",
  InvalidAmountBounds: "The minimum amount cannot be larger than the maximum amount.",
  InvalidTechnicalScore: "Technical scores and the minimum score must be whole numbers from 0 to 100.",
  InvalidBondAmount: "Bonded tenders need a bond above zero.",
  TenderNotActive: "This tender is already finalized or cancelled.",
  CommitWindowClosed: "Bidding has closed for this tender. Late bids are rejected.",
  InsiderCannotBid:
    "The issuer and auditor wallets cannot bid on their own tender. Switch Phantom to a different account to bid.",
  InvalidCommitment: "The sealed commitment cannot be empty.",
  InvalidTechnicalHash: "The technical proposal fingerprint cannot be empty.",
  BondRequired: "This tender requires a deposit (bond). This app only supports records-only tenders.",
  NotBondedTender: "This tender is records-only and takes no deposit.",
  CannotDisqualifyAfterRevealStart: "Disqualifications are locked once the reveal starts.",
  CannotScoreAfterRevealStart: "Technical scores are locked: the reveal phase has started.",
  BidNotCommitted: "This bid is no longer sealed (it was revealed, disqualified or marked unrevealed).",
  EmptyReasonHash: "The disqualification reason fingerprint cannot be empty.",
  EmptyEvidenceHash: "The evidence fingerprint for the score cannot be empty.",
  DisqualificationNotProposed: "The issuer has not proposed a disqualification for this bid.",
  ReasonHashMismatch: "The auditor's reason does not match the issuer's proposal.",
  TechnicalScoreNotProposed: "The issuer has not proposed a technical score for this bid yet.",
  TechnicalScoreMismatch: "The auditor's score or evidence does not match the issuer's current proposal.",
  RevealNotOpen: "The reveal window has not opened yet. Bids stay sealed until then.",
  RevealWindowClosed: "The reveal window has closed. This bid can no longer be opened.",
  BidderDisqualified: "This bid was disqualified before the reveal and cannot be opened.",
  AlreadyRevealed: "This bid has already been revealed.",
  InvalidBidAmount: "The amount must be greater than zero.",
  CommitmentMismatch:
    "The amount, proposal fingerprint or salt does not match the sealed bid. Use the receipt saved when this bid was committed.",
  RevealStillOpen: "The reveal window is still open. The tender can be finalized once it closes.",
  TenderNotFinalized: "The tender has to be finalized first.",
  BondAlreadySettled: "This bid's bond has already been settled.",
  BondNotClaimable: "This bond cannot be claimed.",
  BidNotUnrevealed: "Only bids that were never revealed can be marked as unrevealed.",
  CannotCancelWithBids: "A tender cannot be cancelled once a sealed bid exists.",
  MathOverflow: "A number was too large for the program.",
  UnauthorizedIssuer: "Only this tender's issuer wallet can do this.",
  UnauthorizedAuditor: "Only this tender's auditor wallet can do this.",
  UnauthorizedRelayer: "Only this tender's relayer can do this.",
  BondBoxInsufficient: "The deposit box does not hold the required bond yet.",
  // No longer returned by the program (reveal_bid is permissionless); kept for old transactions.
  UnauthorizedRevealSigner: "Only the bidder's own wallet could reveal this bid (rule of an earlier program version).",
  TechnicalScoreAlreadyConfirmed:
    "This bid's technical score was already co-signed by the issuer and the auditor. A co-signed score is final.",
  InvalidWindowLength:
    "Each phase (bidding, scoring gap and reveal) must last at least 60 seconds and at most 30 days. If Phantom took a while to approve, the bidding window may have become too short: try again.",
  UnsupportedBondMint: "Bonds must use the program's supported token (devnet USDC).",
  BidAlreadyCommitted:
    "This wallet already has a sealed bid on this tender. Each wallet can bid once, and a sealed bid cannot be changed.",
};

const ANCHOR_ERROR_TEXT: Record<string, string> = {
  AccountNotInitialized: "The account does not exist on devnet (for example, no sealed bid from this wallet on this tender).",
  AccountOwnedByWrongProgram: "An account belongs to a different program than expected.",
  AccountDiscriminatorMismatch: "An account has an unexpected type. The app and the deployed program may be out of sync.",
  AccountDidNotDeserialize: "An account could not be read. The app and the deployed program may be out of sync.",
  InstructionFallbackNotFound: "The deployed program does not know this instruction. The app and the program are out of sync.",
  InstructionDidNotDeserialize: "The program could not read the request. The app and the program are out of sync.",
  DeclaredProgramIdMismatch: "The program at this address was built for a different program id.",
  ConstraintSeeds: "An address check failed (seeds). The app and the program may be out of sync.",
  ConstraintHasOne: "An account relationship check failed (for example, wrong tender for this bid).",
  ConstraintSigner: "A required signature is missing.",
  ConstraintMut: "An account that must be writable was passed read-only.",
};

/** Anchor framework error codes (anchor-lang ErrorCode), checked against @anchor-lang/core in tests. */
export const ANCHOR_ERROR_CODES: Record<string, number> = {
  InstructionMissing: 100,
  InstructionFallbackNotFound: 101,
  InstructionDidNotDeserialize: 102,
  InstructionDidNotSerialize: 103,
  ConstraintMut: 2000,
  ConstraintHasOne: 2001,
  ConstraintSigner: 2002,
  ConstraintRaw: 2003,
  ConstraintOwner: 2004,
  ConstraintRentExempt: 2005,
  ConstraintSeeds: 2006,
  ConstraintExecutable: 2007,
  ConstraintAssociated: 2009,
  ConstraintAssociatedInit: 2010,
  ConstraintClose: 2011,
  ConstraintAddress: 2012,
  ConstraintZero: 2013,
  ConstraintTokenMint: 2014,
  ConstraintTokenOwner: 2015,
  ConstraintSpace: 2019,
  RequireViolated: 2500,
  AccountDiscriminatorAlreadySet: 3000,
  AccountDiscriminatorNotFound: 3001,
  AccountDiscriminatorMismatch: 3002,
  AccountDidNotDeserialize: 3003,
  AccountDidNotSerialize: 3004,
  AccountNotEnoughKeys: 3005,
  AccountNotMutable: 3006,
  AccountOwnedByWrongProgram: 3007,
  InvalidProgramId: 3008,
  InvalidProgramExecutable: 3009,
  AccountNotSigner: 3010,
  AccountNotSystemOwned: 3011,
  AccountNotInitialized: 3012,
  AccountNotProgramData: 3013,
  AccountNotAssociatedTokenAccount: 3014,
  AccountSysvarMismatch: 3015,
  DeclaredProgramIdMismatch: 4100,
  TryingToInitPayerAsProgramAccount: 4101,
  InvalidNumericConversion: 4102,
};

const anchorNameByCode = new Map<number, string>(
  Object.entries(ANCHOR_ERROR_CODES).map(([name, code]) => [code, name]),
);

function programErrorInfo(code: number | undefined, name: string | undefined): DevnetErrorInfo | null {
  let resolvedName = name;
  let resolvedCode = code;
  if (resolvedCode === undefined && resolvedName) resolvedCode = idlErrorByName(resolvedName)?.code;
  if (!resolvedName && resolvedCode !== undefined) resolvedName = idlErrorByCode(resolvedCode)?.name;
  if (resolvedName && (PROGRAM_ERROR_TEXT[resolvedName] || idlErrorByName(resolvedName))) {
    return {
      kind: "program",
      title: "Rejected by the BidSeal program",
      detail: PROGRAM_ERROR_TEXT[resolvedName] ?? idlErrorByName(resolvedName)?.msg ?? resolvedName,
      code: resolvedCode,
      name: resolvedName,
    };
  }
  if (resolvedCode !== undefined && resolvedCode < 6000) {
    const anchorName = resolvedName ?? anchorNameByCode.get(resolvedCode);
    if (anchorName) {
      return {
        kind: "anchor",
        title: "Rejected by an account check",
        detail:
          ANCHOR_ERROR_TEXT[anchorName] ??
          `The program's account checks rejected this (${anchorName}). The app and the deployed program may be out of sync.`,
        code: resolvedCode,
        name: anchorName,
      };
    }
  }
  return null;
}

function collectLogs(err: unknown, logs?: readonly string[] | null): string[] {
  const out: string[] = [...(logs ?? [])];
  if (err && typeof err === "object") {
    const maybe = err as { logs?: unknown; transactionLogs?: unknown };
    if (Array.isArray(maybe.logs)) out.push(...maybe.logs.map(String));
    if (Array.isArray(maybe.transactionLogs)) out.push(...maybe.transactionLogs.map(String));
  }
  return out;
}

function errorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object") {
    const maybe = err as { message?: unknown };
    if (typeof maybe.message === "string") return maybe.message;
    try {
      return JSON.stringify(err);
    } catch {
      return String(err);
    }
  }
  return String(err);
}

/** Finds a custom error code in a transaction error object such as {InstructionError:[0,{Custom:6009}]}. */
export function customCodeFromTransactionError(txErr: unknown): number | undefined {
  if (!txErr || typeof txErr !== "object") return undefined;
  const instructionError = (txErr as { InstructionError?: unknown }).InstructionError;
  if (Array.isArray(instructionError) && instructionError.length === 2) {
    const inner = instructionError[1] as { Custom?: unknown } | string;
    if (inner && typeof inner === "object" && typeof inner.Custom === "number") return inner.Custom;
  }
  return undefined;
}

function transactionErrorName(txErr: unknown): string | undefined {
  if (typeof txErr === "string") return txErr;
  if (txErr && typeof txErr === "object") {
    const instructionError = (txErr as { InstructionError?: unknown }).InstructionError;
    if (Array.isArray(instructionError) && typeof instructionError[1] === "string") return instructionError[1];
    const keys = Object.keys(txErr as object);
    if (keys.length === 1 && keys[0] !== "InstructionError") return keys[0];
  }
  return undefined;
}

export interface DecodeOptions {
  /** Raw transaction error from simulation or confirmation. */
  transactionError?: unknown;
  /** Program logs, when available. */
  logs?: readonly string[] | null;
  /** The instruction being sent, to word "already exists" errors precisely. */
  instruction?: string;
}

export function decodeDevnetError(err: unknown, options: DecodeOptions = {}): DevnetErrorInfo {
  const logs = collectLogs(err, options.logs);
  const message = errorMessage(err);
  const joinedLogs = logs.join("\n");
  const errName = err && typeof err === "object" ? String((err as { name?: unknown }).name ?? "") : "";

  // 1. Wallet errors (Phantom popup closed or rejected).
  if (/user rejected|rejected the request|request rejected|user denied|declined/i.test(message)) {
    return { kind: "wallet", title: "Cancelled in your wallet", detail: "You declined the request in Phantom. Nothing was sent." };
  }
  if (/WalletNotConnected|wallet not connected/i.test(`${errName} ${message}`)) {
    return { kind: "wallet", title: "Wallet not connected", detail: "Connect Phantom first, then try again." };
  }
  if (/^Wallet/.test(errName) && !/custom program error/i.test(message)) {
    return {
      kind: "wallet",
      title: "Wallet error",
      detail: `Phantom reported: ${message || errName}. Check that Phantom is unlocked and set to devnet.`,
    };
  }

  // 2. BidSeal / Anchor program errors.
  const anchorLog = joinedLogs.match(/Error Code: (\w+)\. Error Number: (\d+)\./);
  const hexMatch = `${message}\n${joinedLogs}`.match(/custom program error: 0x([0-9a-f]+)/i);
  const code =
    customCodeFromTransactionError(options.transactionError) ??
    customCodeFromTransactionError((err as { transactionError?: unknown } | null)?.transactionError) ??
    (anchorLog ? Number(anchorLog[2]) : undefined) ??
    (hexMatch ? parseInt(hexMatch[1], 16) : undefined);
  const name = anchorLog?.[1];

  if (/already in use/i.test(joinedLogs) || (code === 0 && /system program|11111111111111111111111111111111/i.test(joinedLogs))) {
    return {
      kind: "program",
      title: "Already exists on devnet",
      detail:
        options.instruction === "commit_bid"
          ? PROGRAM_ERROR_TEXT.BidAlreadyCommitted
          : options.instruction === "create_tender"
            ? "A tender with this id already exists for this issuer. Try again to use a new id."
            : "The account this action creates already exists.",
      name: "AccountAlreadyInUse",
    };
  }

  if (code !== undefined && (code >= 100 || name)) {
    const info = programErrorInfo(code, name);
    if (info) return info;
  }

  // 3. Funding problems.
  const txErrName = transactionErrorName(options.transactionError) ?? "";
  const fundsText = `${txErrName} ${message} ${joinedLogs}`;
  if (
    /AccountNotFound|InsufficientFundsForFee|InsufficientFundsForRent|insufficient lamports|insufficient funds|no record of a prior credit/i.test(
      fundsText,
    )
  ) {
    return {
      kind: "funds",
      title: "Not enough devnet SOL",
      detail: `This wallet needs a little devnet SOL for fees and account rent (free test SOL, no real value). Get some at ${DEVNET_FAUCET_URL}, then try again.`,
    };
  }

  // 4. Program not deployed / wrong program.
  if (/ProgramAccountNotFound|program that does not exist|invalid program id|Unsupported program id/i.test(fundsText)) {
    return {
      kind: "app",
      title: "Program not found on devnet",
      detail: `The BidSeal program ${DEVNET_PROGRAM_ID.toBase58()} is not deployed on this cluster.`,
    };
  }

  // 5. Expiry and network.
  if (/BlockhashNotFound|block height exceeded|expired|TransactionExpired/i.test(fundsText)) {
    return {
      kind: "network",
      title: "Transaction expired",
      detail: "The transaction did not land in time, so nothing changed. Please try again.",
    };
  }
  if (/429|too many requests|rate limit/i.test(message)) {
    return { kind: "network", title: "Devnet RPC is busy", detail: "The public devnet RPC is rate-limiting requests. Wait a few seconds and try again." };
  }
  if (/failed to fetch|network ?error|fetch failed|ECONNREFUSED|timed? ?out/i.test(message)) {
    return { kind: "network", title: "Network problem", detail: "Could not reach the Solana devnet RPC. Check your connection and try again." };
  }

  if (code !== undefined) {
    const info = programErrorInfo(code, name);
    if (info) return info;
  }

  return {
    kind: "unknown",
    title: "Something went wrong",
    detail: message ? message.slice(0, 400) : "Unknown error.",
    code,
    name: name ?? (txErrName || undefined),
  };
}
