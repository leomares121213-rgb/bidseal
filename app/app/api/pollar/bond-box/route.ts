import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { config } from "@/lib/config";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

function deriveAta(owner: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}

/**
 * Address math only: computes the per-bidder deposit box PDA `["bond_box", tender, bidder]` and its
 * USDC associated token account. It moves no funds. The app does NOT pay into bond boxes (Pollar
 * payments are disabled while Google sign-in is a preview; see components/PollarLayer.tsx).
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      tenderAddress?: string;
      bidderAddress?: string;
    };
    if (!body.tenderAddress || !body.bidderAddress) {
      return NextResponse.json(
        { ok: false, message: "tenderAddress and bidderAddress are required." },
        { status: 400 },
      );
    }

    const programId = new PublicKey(config.programId);
    const tender = new PublicKey(body.tenderAddress);
    const bidder = new PublicKey(body.bidderAddress);
    const mint = new PublicKey(config.usdcMint);

    const [bondBoxPda, bump] = PublicKey.findProgramAddressSync(
      [Buffer.from("bond_box"), tender.toBuffer(), bidder.toBuffer()],
      programId,
    );
    const bondBoxUsdcAta = deriveAta(bondBoxPda, mint);

    return NextResponse.json({
      ok: true,
      programId: programId.toBase58(),
      bondBoxPda: bondBoxPda.toBase58(),
      bondBoxBump: bump,
      bondBoxUsdcAta: bondBoxUsdcAta.toBase58(),
      usdcMint: mint.toBase58(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : "Invalid Solana public key." },
      { status: 400 },
    );
  }
}
