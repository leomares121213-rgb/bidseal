import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as getActionsJson } from "../app/actions.json/route";
import { GET as getTenderAction, POST as postTenderAction } from "../app/api/actions/tender/route";
import { POST as postBondBox } from "../app/api/pollar/bond-box/route";
import {
  claimTestUsdcAction,
  commitBidAction,
  createInitialStore,
  deriveBondBoxPda,
  ensureUserActorAction,
  seededPubkey,
} from "./engine";
import { computeBidCommitmentHex, sha256Hex } from "./crypto";
import { createQrSvgDataUrl } from "./qr";
import { isValidSolanaPubkey, verifyPollarAccessToken } from "./server/pollar";

describe("Pollar 0.12.0 onboarding, deposit-box PDA, QR, and Solana Actions / Blinks", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("provisions a Google (Pollar) user, funds test USDC, derives matching bond_box PDA, and records a managed bid", async () => {
    let store = createInitialStore();
    const googleAddr = seededPubkey("pollar-google:bids@aurora.io");

    store = ensureUserActorAction(store, {
      pubkey: googleAddr,
      name: "Aurora Infrastructure",
      org: "Enterprise Supplier",
      role: "vendor",
      email: "bids@aurora.io",
      authKind: "pollar",
    });
    store = claimTestUsdcAction(store, { pubkey: googleAddr, amount: 1_500 });

    const t2 = store.tenders.find((t) => t.id === "2")!;
    const pdaClient = deriveBondBoxPda(t2.address, googleAddr);

    const req = new NextRequest("http://localhost:3005/api/pollar/bond-box", {
      method: "POST",
      body: JSON.stringify({ tenderAddress: t2.address, bidderAddress: googleAddr }),
    });
    const res = await postBondBox(req);
    const json = (await res.json()) as { ok: boolean; bondBoxPda: string; bondBoxUsdcAta: string };
    expect(json.ok).toBe(true);
    expect(json.bondBoxPda).toBe(pdaClient);
    expect(isValidSolanaPubkey(json.bondBoxUsdcAta)).toBe(true);

    const commitment = computeBidCommitmentHex({
      tender: t2.address,
      bidder: googleAddr,
      amount: 135_000n,
      proposalHashHex: sha256Hex("Aurora 5G Proposal"),
      saltHex: sha256Hex("Aurora Salt"),
    });
    store = commitBidAction(store, {
      tenderId: "2",
      bidderPubkey: googleAddr,
      commitment,
      technicalHash: sha256Hex("Aurora Tech"),
      technicalSummary: "Aurora Tech",
      managed: true,
      bondBoxSwept: true,
    });

    const updatedT2 = store.tenders.find((t) => t.id === "2")!;
    const googleBid = updatedT2.bids.find((b) => b.bidder === googleAddr)!;
    expect(googleBid.managed).toBe(true);
    expect(googleBid.bondLocked).toBe(500);
    expect(store.actors.find((a) => a.pubkey === googleAddr)!.usdcBalance).toBe(1_000);
  });

  it("verifies Pollar v3 tokens via x-pollar-api-key and handles multichain Solana wallet lookup", async () => {
    await expect(verifyPollarAccessToken("tok_test")).rejects.toMatchObject({
      code: "POLLAR_NOT_CONFIGURED",
    });

    vi.stubEnv("POLLAR_SECRET_KEY", "sec_testnet_demo");
    const sampleSol = seededPubkey("verified-pollar-wallet");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          content: {
            userId: "usr_123",
            applicationId: "app_123",
            network: "testnet",
            wallet: { type: "internal", address: sampleSol },
            profile: { email: "vendor@global.org" },
            authProvider: "google",
          },
        }),
        { status: 200 },
      ),
    );

    const user = await verifyPollarAccessToken("valid_jwt_token");
    expect(user.solanaAddress).toBe(sampleSol);
    expect(user.email).toBe("vendor@global.org");
    expect(user.authProvider).toBe("google");
  });

  it("serves spec-compliant /actions.json, Solana Action GET/POST, and vector SVG QR codes", async () => {
    const rulesRes = await getActionsJson();
    const rulesBody = (await rulesRes.json()) as { rules: Array<{ pathPattern: string; apiPath: string }> };
    expect(rulesBody.rules[0].pathPattern).toBe("/tender/*");

    const getReq = new NextRequest("http://localhost:3005/api/actions/tender?id=2");
    const getRes = await getTenderAction(getReq);
    expect(getRes.headers.get("X-Action-Version")).toBe("2.2.1");
    const card = (await getRes.json()) as { title: string; links: { actions: unknown[] } };
    expect(card.title).toContain("5G Regional Spectrum Block");
    expect(card.links.actions.length).toBeGreaterThanOrEqual(2);

    const postReq = new NextRequest("http://localhost:3005/api/actions/tender?id=2&act=attest", {
      method: "POST",
      body: JSON.stringify({ account: seededPubkey("action-caller") }),
    });
    const postRes = await postTenderAction(postReq);
    const postBody = (await postRes.json()) as { transaction: string; message: string };
    expect(postBody.transaction.length).toBeGreaterThan(60);

    const qrUrl = createQrSvgDataUrl("https://bidseal.example/tender/2");
    expect(qrUrl.startsWith("data:image/svg+xml;utf8,")).toBe(true);
  });
});
