import { NextRequest, NextResponse } from "next/server";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction } from "@solana/web3.js";
import { config } from "@/lib/config";
import { PollarAuthError, verifyPollarAccessToken } from "@/lib/server/pollar";
import {
  buildClaimBondIx,
  buildCommitManagedBidIx,
  buildRevealBidIx,
  buildSweepBondedBidIx,
  DEFAULT_USDC_MINT,
  findBondBoxPda,
} from "@/lib/solana-program";

function loadRelayerKeypair(): Keypair {
  const raw = process.env.RELAYER_SECRET_KEY?.trim();
  if (!raw) {
    throw new Error("RELAYER_SECRET_KEY is not configured on this server.");
  }
  const bytes = Uint8Array.from(JSON.parse(raw) as number[]);
  return Keypair.fromSecretKey(bytes);
}

/**
 * Relayer API for Google (Pollar) bidders (`POST /api/pollar/relay`). DISABLED BY DEFAULT.
 *
 * BidSeal's Google flow is a preview. While it is, this route refuses every request unless the
 * server sets `POLLAR_RELAY_ENABLED=true`. Known limits if it is ever enabled (see README, "Trust
 * model and limits"): the relayer chooses the commitment it records for a Google bidder and the
 * program cannot check it (S2b); USDC in a bond box that is never swept has no exit (S3); and the
 * relayer pays rent from its own SOL, so requests must be rate-limited (S6).
 *
 * What it does when enabled:
 * - Verifies `token` via Pollar Server API v3 (`verifyPollarAccessToken`) so caller == `verified.solanaAddress`.
 * - Receives only hashes during Commit (`commitmentHex` is computed in the user's browser).
 * - `sweep_bonded_bid` only succeeds if the bond box holds the bond; `claim_bond` refunds only to
 *   `ATA(bidder, bond_mint)`.
 */
export async function POST(req: NextRequest) {
  if (process.env.POLLAR_RELAY_ENABLED !== "true") {
    return NextResponse.json(
      {
        ok: false,
        code: "RELAY_DISABLED",
        message:
          "The Pollar relayer is disabled: Google sign-in is a preview in BidSeal and no relayed transactions are sent.",
      },
      { status: 503 },
    );
  }
  try {
    const body = (await req.json().catch(() => ({}))) as {
      token?: string;
      action?:
        | "prepare_bond_box"
        | "commit_managed_bid"
        | "sweep_bonded_bid"
        | "reveal_managed_bid"
        | "claim_bond";
      tenderAddress?: string;
      commitmentHex?: string;
      technicalHashHex?: string;
      amount?: string;
      proposalHashHex?: string;
      saltHex?: string;
    };

    if (!body.token) {
      return NextResponse.json({ ok: false, message: "Missing Pollar access token." }, { status: 401 });
    }
    if (!body.action || !body.tenderAddress) {
      return NextResponse.json(
        { ok: false, message: "Missing action or tenderAddress." },
        { status: 400 },
      );
    }

    const verified = await verifyPollarAccessToken(body.token);
    const bidder = new PublicKey(verified.solanaAddress);
    const tender = new PublicKey(body.tenderAddress);
    const relayer = loadRelayerKeypair();
    const connection = new Connection(config.rpcUrl, "confirmed");

    const tx = new Transaction();

    switch (body.action) {
      case "prepare_bond_box": {
        const bondBox = findBondBoxPda(tender, bidder);
        const bondBoxAta = getAssociatedTokenAddressSync(DEFAULT_USDC_MINT, bondBox, true);
        tx.add(
          createAssociatedTokenAccountIdempotentInstruction(
            relayer.publicKey,
            bondBoxAta,
            bondBox,
            DEFAULT_USDC_MINT,
          ),
        );
        const signature = await sendAndConfirmTransaction(connection, tx, [relayer], {
          commitment: "confirmed",
        });
        return NextResponse.json({
          ok: true,
          bondBoxPda: bondBox.toBase58(),
          bondBoxUsdcAta: bondBoxAta.toBase58(),
          signature,
          explorerUrl: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
        });
      }

      case "commit_managed_bid": {
        if (!body.commitmentHex || !body.technicalHashHex) {
          return NextResponse.json(
            { ok: false, message: "commitmentHex and technicalHashHex are required." },
            { status: 400 },
          );
        }
        tx.add(
          await buildCommitManagedBidIx(connection, {
            relayer: relayer.publicKey,
            bidder,
            tender,
            commitmentHex: body.commitmentHex,
            technicalHashHex: body.technicalHashHex,
          }),
        );
        break;
      }

      case "sweep_bonded_bid": {
        if (!body.commitmentHex || !body.technicalHashHex) {
          return NextResponse.json(
            { ok: false, message: "commitmentHex and technicalHashHex are required." },
            { status: 400 },
          );
        }
        tx.add(
          await buildSweepBondedBidIx(connection, {
            relayer: relayer.publicKey,
            bidder,
            tender,
            commitmentHex: body.commitmentHex,
            technicalHashHex: body.technicalHashHex,
          }),
        );
        break;
      }

      case "reveal_managed_bid": {
        if (!body.amount || !body.proposalHashHex || !body.saltHex) {
          return NextResponse.json(
            { ok: false, message: "amount, proposalHashHex, and saltHex are required." },
            { status: 400 },
          );
        }
        tx.add(
          await buildRevealBidIx(connection, {
            signer: relayer.publicKey,
            bidder,
            tender,
            amount: BigInt(body.amount),
            proposalHashHex: body.proposalHashHex,
            saltHex: body.saltHex,
          }),
        );
        break;
      }

      case "claim_bond": {
        tx.add(
          await buildClaimBondIx(connection, {
            payer: relayer.publicKey,
            bidder,
            tender,
          }),
        );
        break;
      }
    }

    const signature = await sendAndConfirmTransaction(connection, tx, [relayer], {
      commitment: "confirmed",
    });

    return NextResponse.json({
      ok: true,
      bidder: bidder.toBase58(),
      signature,
      explorerUrl: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
    });
  } catch (err) {
    if (err instanceof PollarAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : "Relayer execution failed." },
      { status: 500 },
    );
  }
}
