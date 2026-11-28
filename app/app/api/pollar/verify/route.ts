import { NextRequest, NextResponse } from "next/server";
import { verifyPollarAccessToken, PollarAuthError } from "@/lib/server/pollar";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { token?: string };
    if (!body.token) {
      return NextResponse.json(
        { ok: false, code: "MISSING_TOKEN", message: "Missing Pollar access token." },
        { status: 400 },
      );
    }
    const verified = await verifyPollarAccessToken(body.token);
    return NextResponse.json({ ok: true, user: verified });
  } catch (err) {
    if (err instanceof PollarAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status },
      );
    }
    return NextResponse.json(
      { ok: false, code: "INTERNAL_ERROR", message: "Unexpected verification error." },
      { status: 500 },
    );
  }
}
