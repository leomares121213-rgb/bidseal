import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as postRelay } from "../app/api/pollar/relay/route";
import { loadRelayerKeypair } from "../app/api/pollar/relay/relayer-key";

const APP_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(APP_ROOT, "..");

function walk(dir: string, keep: (file: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, keep, out);
    else if (keep(full)) out.push(full);
  }
  return out;
}

const isSource = (f: string) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f);
const notDevnet = (f: string) => !f.includes(`${path.sep}devnet${path.sep}`) && !path.basename(f).startsWith("Devnet");

describe("preview gates: Google (Pollar) path sends nothing", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("the relayer API refuses every request unless POLLAR_RELAY_ENABLED=true", async () => {
    vi.stubEnv("POLLAR_RELAY_ENABLED", "");
    const res = await postRelay(
      new NextRequest("http://localhost:3005/api/pollar/relay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: "any", action: "commit_managed_bid", tenderAddress: Keypair.generate().publicKey.toBase58() }),
      }),
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as { ok: boolean; code: string };
    expect(body).toMatchObject({ ok: false, code: "RELAY_DISABLED" });
  });

  it("a malformed relayer secret never appears in an error message (S6)", () => {
    const leaky = '[12, 34, "do-not-leak-this-secret"';
    let message = "";
    try {
      loadRelayerKeypair(leaky);
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    }
    expect(message).toMatch(/malformed/);
    expect(message).not.toContain("do-not-leak");

    // 64 numbers that are not a real keypair: refused without echoing them
    expect(() => loadRelayerKeypair(JSON.stringify(new Array(64).fill(7)))).toThrow(/value not shown/);
    expect(() => loadRelayerKeypair("")).toThrow(/not configured/);

    const kp = Keypair.generate();
    expect(loadRelayerKeypair(JSON.stringify(Array.from(kp.secretKey))).publicKey.equals(kp.publicKey)).toBe(true);
  });

  it("no app code sends a Pollar payment or transaction (finding A1)", () => {
    const files = [
      ...walk(path.join(APP_ROOT, "app"), isSource),
      ...walk(path.join(APP_ROOT, "components"), isSource),
      ...walk(path.join(APP_ROOT, "lib"), isSource),
    ];
    const offenders = files.filter((f) => {
      const src = readFileSync(f, "utf8");
      // sendPayment is Pollar's payment call; submitTransaction / submitTx only matter where Pollar is used.
      return /\.sendPayment\s*\(/.test(src) || (/pollar/i.test(src) && /\.(submitTransaction|submitTx)\s*\(/.test(src));
    });
    expect(offenders.map((f) => path.relative(APP_ROOT, f))).toEqual([]);
    expect(readFileSync(path.join(APP_ROOT, "components", "PollarLayer.tsx"), "utf8")).toContain(
      "export const POLLAR_BOND_PAYMENTS_ENABLED = false;",
    );
  });
});

describe("honest copy", () => {
  it("every simulator page shows the simulator label", () => {
    const notice = readFileSync(path.join(APP_ROOT, "components", "SimulatorNotice.tsx"), "utf8");
    expect(notice).toContain('"Simulator: runs in your browser, nothing is sent to Solana"');

    const pages = [
      "page.tsx",
      "simulator/page.tsx",
      "tender/[id]/page.tsx",
      "new/page.tsx",
      "workspace/page.tsx",
      "awards/page.tsx",
      "cheat/page.tsx",
    ];
    for (const page of pages) {
      const src = readFileSync(path.join(APP_ROOT, "app", page), "utf8");
      expect(src, page).toMatch(/SimulatorBadge|SimulatorBanner|SIMULATOR_LABEL/);
    }
    // The printable certificate carries its own sentence (it is printed without the navbar).
    expect(readFileSync(path.join(APP_ROOT, "app", "awards", "[id]", "page.tsx"), "utf8")).toContain(
      "Simulator record: computed in a web browser, not read from Solana.",
    );
  });

  it("simulator pages show no transaction hashes or Explorer transaction links", () => {
    const uiFiles = [
      ...walk(path.join(APP_ROOT, "app"), (f) => isSource(f) && /page\.tsx$/.test(f)),
      ...walk(path.join(APP_ROOT, "components"), isSource),
    ].filter(notDevnet);
    const offenders = uiFiles.filter((f) => /txHash|explorer\.solana\.com\/tx\//.test(readFileSync(f, "utf8")));
    expect(offenders.map((f) => path.relative(APP_ROOT, f))).toEqual([]);
  });

  it("UI copy and docs avoid the overclaims the review listed", () => {
    const banned: [RegExp, string][] = [
      [/nobel[- ]winning|nobel laureate/i, "Nobel-winning"],
      [/mathematically impossible/i, "mathematically impossible"],
      [/trustless/i, "trustless"],
      [/\bQCBS\b/, "QCBS"],
      [/OCDS 1\.1\.5/, "OCDS 1.1.5"],
      [/official pdf/i, "Official PDF"],
      [/(blocked|sealed|refused) on-chain|on-chain audit trail|verified details|devnet bpf live/i, "on-chain label"],
      [/(\$|US\$)\s?2\s?(T|trillion)\b|\b2 trillion\b/i, "$2T"],
      [/\b6\s?%?\s?[–-]\s?15\s?%/, "6-15% savings"],
      [/4! = 24|24 (reveal )?permutations/, "4! = 24"],
      [/compute_vickrey_clearing|forfeit_unrevealed_bond/, "old function name"],
      [/encrypted receipt/i, "encrypted receipts"],
    ];
    const files = [
      ...walk(path.join(APP_ROOT, "app"), isSource),
      ...walk(path.join(APP_ROOT, "components"), isSource),
      path.join(APP_ROOT, "lib", "engine.ts"),
      path.join(APP_ROOT, "lib", "analytics.ts"),
      path.join(REPO_ROOT, "README.md"),
      ...walk(path.join(REPO_ROOT, "docs"), (f) => f.endsWith(".md") && path.basename(f) !== "SPEC.md"),
    ].filter(notDevnet);

    const hits: string[] = [];
    for (const file of files) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (line.includes("Do not say")) return; // the video script lists the phrases to avoid
          for (const [re, label] of banned) {
            if (re.test(line)) hits.push(`${path.relative(REPO_ROOT, file)}:${i + 1} ${label}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });
});
