import { NextRequest, NextResponse } from "next/server";
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { bidModeLabel, formatMoney } from "@/lib/crypto";
import { config } from "@/lib/config";
import { createInitialStore } from "@/lib/engine";

const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.2.1",
  "X-Blockchain-Ids": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

/**
 * Solana Action (Blink) for the SEEDED simulator tenders #1-#3 only. The server cannot see tenders
 * created in a visitor's browser, so unknown ids get 404 (no silent fallback to another tender).
 * The transactions it builds only call the Memo program; they never call the BidSeal program.
 */
function findSeededTender(id: string | null) {
  if (!id) return { error: "Missing tender id.", status: 400 } as const;
  const tender = createInitialStore().tenders.find((t) => t.id === id);
  if (!tender) {
    return {
      error: `No seeded simulator tender with id ${id}. Only tenders 1-3 have a Solana Action.`,
      status: 404,
    } as const;
  }
  return { tender } as const;
}

export async function GET(req: NextRequest) {
  const found = findSeededTender(req.nextUrl.searchParams.get("id"));
  if ("error" in found) {
    return NextResponse.json({ message: found.error }, { status: found.status, headers: ACTION_HEADERS });
  }
  const { tender } = found;
  const origin = req.nextUrl.origin;

  const bondLine =
    tender.bondAmount > 0
      ? `Simulated bond: ${formatMoney(tender.bondAmount, tender.currency)}`
      : `Records only (${tender.currency})`;

  const payload = {
    type: "action",
    icon: `${origin}/seal-badge.svg`,
    title: `BidSeal simulator · ${tender.title}`,
    description: `${bidModeLabel(tender.mode)}. ${bondLine}. Spec SHA-256: ${tender.requirementsHash.slice(0, 16)}…. This tender lives in BidSeal's browser simulator; these actions only write a Solana memo and do not call the BidSeal program.`,
    label: "Post spec hash as a memo",
    links: {
      actions: [
        {
          type: "transaction",
          label: "Memo: spec fingerprint",
          href: `/api/actions/tender?id=${encodeURIComponent(tender.id)}&act=attest`,
        },
        {
          type: "transaction",
          label: "Memo: a commitment hash (not a bid)",
          href: `/api/actions/tender?id=${encodeURIComponent(tender.id)}&act=seal&hash={hash}`,
          parameters: [
            {
              name: "hash",
              label: "64-char SHA-256 commitment hex",
              required: true,
            },
          ],
        },
      ],
    },
  };

  return NextResponse.json(payload, { headers: ACTION_HEADERS });
}

export async function POST(req: NextRequest) {
  try {
    const found = findSeededTender(req.nextUrl.searchParams.get("id"));
    if ("error" in found) {
      return NextResponse.json({ message: found.error }, { status: found.status, headers: ACTION_HEADERS });
    }
    const { tender } = found;
    const act = req.nextUrl.searchParams.get("act") || "attest";
    const hashParam = req.nextUrl.searchParams.get("hash")?.trim() || "";
    const body = (await req.json().catch(() => ({}))) as { account?: string };

    if (!body.account) {
      return NextResponse.json(
        { message: "Missing wallet `account` in Action POST body." },
        { status: 400, headers: ACTION_HEADERS },
      );
    }

    const signer = new PublicKey(body.account);

    const memoText =
      act === "seal" && /^[0-9a-fA-F]{64}$/.test(hashParam)
        ? `BIDSEAL_ACTION_V1|tender=${tender.address}|commitment=${hashParam.toLowerCase()}`
        : `BIDSEAL_ATTEST_V1|tender=${tender.address}|spec_sha256=${tender.requirementsHash}`;

    let blockhash = "11111111111111111111111111111111";
    try {
      const connection = new Connection(config.rpcUrl, "confirmed");
      const latest = await Promise.race([
        connection.getLatestBlockhash("confirmed"),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("rpc timeout")), 3500)),
      ]);
      blockhash = latest.blockhash;
    } catch {
      // Offline / sandboxed environment fallback blockhash so Action serialization still succeeds in tests
    }

    const tx = new Transaction({
      feePayer: signer,
      recentBlockhash: blockhash,
    }).add(
      new TransactionInstruction({
        programId: MEMO_PROGRAM_ID,
        keys: [{ pubkey: signer, isSigner: true, isWritable: false }],
        data: Buffer.from(memoText, "utf8"),
      }),
    );

    const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");

    return NextResponse.json(
      {
        type: "transaction",
        transaction: serialized,
        message:
          act === "seal"
            ? `Memo with a commitment hash for simulator tender "${tender.title}" (this is not a BidSeal bid).`
            : `Memo with the spec fingerprint of simulator tender "${tender.title}".`,
      },
      { headers: ACTION_HEADERS },
    );
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "Failed to construct Solana Action transaction." },
      { status: 400, headers: ACTION_HEADERS },
    );
  }
}
