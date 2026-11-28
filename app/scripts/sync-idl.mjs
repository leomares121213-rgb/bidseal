#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(__dirname, "../../target/idl/bidseal.json");
const dst = path.resolve(__dirname, "../lib/idl/bidseal.json");

if (!fs.existsSync(src)) {
  console.error(`Missing Anchor IDL at ${src}. Run "anchor build" in the repo root first.`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(dst), { recursive: true });
fs.copyFileSync(src, dst);
console.log(`Synced Anchor IDL -> ${dst}`);
