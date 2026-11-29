import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  Gavel,
  Lock,
  MonitorSmartphone,
  Radio,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  Users,
} from "lucide-react";
import { SIMULATOR_LABEL } from "@/components/SimulatorNotice";
import { config } from "@/lib/config";

const explorerAddress = (address: string) => `https://explorer.solana.com/address/${address}?cluster=devnet`;
const shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

// Tenders on Solana devnet, listed in docs/PROOF.md with every transaction signature.
const VICKREY_TENDER = "9EfeYtBDjc4SYYqt1VaWXbGDU127tqWsTkbbEmWS5QMh";
const DEVNET_EXAMPLES = [
  {
    address: "6LCZ7dvVZ9jWBgwD3YxhpixzFZb8BZYGjKs9ZZ8z3pS5",
    tag: "Finished · seeded by script",
    title: "Office IT support: every step on devnet",
    body: "3 sealed bids, co-signed scores 82, 74 and 55. The lowest price (45,900) was excluded by its co-signed 55, below the minimum of 60, so 48,500 won.",
  },
  {
    address: "DTP7Zxzy5en7VLxuxmUDgWCJz8E1igcfbSSaqaUneNSN",
    tag: "Finished · run through this web app",
    title: "Office laptops: the score-lock moment",
    body: "Created at /devnet/new and driven through the app's own pages by a scripted test wallet. A score change sent after the reveal started was refused by the program (CannotScoreAfterRevealStart); 4,200 won.",
  },
  {
    address: "6tmS5FbQtPb69dcjRXxtgtdvSVBvnN5xY5aq7BxtQESh",
    tag: "Open for sealed bids",
    title: "Website redesign: lowest price wins",
    body: "Bidding closes 1 Dec 2026, 18:00 UTC. Connect Phantom on devnet to place your own sealed bid; the receipt to reveal it stays in your browser.",
  },
];

const RULES = [
  {
    icon: EyeOff,
    title: "Prices sealed in the browser",
    body: "The bidder's browser publishes only a 32-byte SHA-256 hash of tender, bidder, price, proposal hash and a random 256-bit salt. The price stays private until the bid is revealed.",
  },
  {
    icon: Users,
    title: "Scores locked before prices open",
    body: "A technical score counts only when the issuer and a separate auditor both sign it. A co-signed score is final, and no score can be proposed or confirmed once reveal starts.",
  },
  {
    icon: Gavel,
    title: "The award follows the rules",
    body: "Each reveal must match its seal. The program picks the winner (lowest price, highest price, or Vickrey: highest bid pays the second-highest) and anyone can finalize after the deadline.",
  },
  {
    icon: ShieldCheck,
    title: "Anyone can check it",
    body: "The seals, co-signed scores and award are public program accounts that anyone can read and recompute, without trusting whoever ran the tender. That, not secrecy alone, is why it runs on Solana.",
  },
];

const LIMITS = [
  "If the issuer and auditor collude, they can co-sign any score or disqualification before reveal. (Neither can exclude a bid alone: only a score both sign below the minimum does.)",
  "Reveals happen one by one, so a company with several sealed bids can open only the one that just wins (a “last look”).",
  "Nothing stops suppliers from agreeing prices in advance, or an official from writing the specification around one supplier.",
  "The program is upgradeable: whoever holds its upgrade authority can replace the code. Check the authority on Explorer before trusting a result.",
  "Google sign-in (Pollar) is a preview: a relayer would record those bids and could alter their commitment, so it is not live here.",
];

export default function HomePage() {
  const programId = config.programId;

  return (
    <div className="space-y-12">
      {/* Hero */}
      <section className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 p-7 text-white shadow-lg sm:p-11">
        <div className="grid gap-10 lg:grid-cols-[1.25fr_1fr] lg:items-center">
          <div>
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1 text-xs font-medium text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                <span className="size-1.5 rounded-full bg-emerald-400" /> Deployed on Solana devnet
              </span>
              <a
                href={explorerAddress(programId)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono hover:text-white hover:underline"
              >
                Program {shortAddress(programId)} <ExternalLink className="size-3" />
              </a>
            </div>

            <h1 className="mt-5 text-3xl font-semibold leading-[1.12] tracking-tight sm:text-5xl">
              Tenders with sealed prices and scores locked before opening.
            </h1>

            <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
              In a tender, the classic ways to steer a contract are leaking rivals&apos; prices before the deadline and
              changing technical scores once prices are known. BidSeal seals each price in the bidder&apos;s browser and
              locks co-signed technical scores before any price opens.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href="/devnet"
                className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
              >
                <Radio className="size-4" /> Live on devnet (Phantom) <ArrowRight className="size-4" />
              </Link>
              <Link
                href="/simulator"
                className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/15"
              >
                <MonitorSmartphone className="size-4" /> Simulator (no wallet)
              </Link>
            </div>
          </div>

          {/* What is real, stated plainly */}
          <div className="space-y-3 text-xs leading-relaxed">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/40 p-4 text-emerald-50">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <CheckCircle2 className="size-4 text-emerald-400" /> Real: Solana devnet
              </p>
              <p className="mt-1">
                The BidSeal Anchor program (16 instructions) is deployed on devnet. On the{" "}
                <Link href="/devnet" className="font-semibold text-white underline-offset-2 hover:underline">
                  Live devnet
                </Link>{" "}
                pages every BidSeal action is a transaction you sign in Phantom, and the app shows its signature, status
                and history with Explorer links.
              </p>
            </div>
            <div className="rounded-2xl border border-amber-300/40 bg-amber-950/30 p-4 text-amber-50">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <MonitorSmartphone className="size-4 text-amber-300" /> {SIMULATOR_LABEL}
              </p>
              <p className="mt-1">
                The{" "}
                <Link href="/simulator" className="font-semibold text-white underline-offset-2 hover:underline">
                  Simulator
                </Link>{" "}
                pages run the same rules in your browser so you can try every role without a wallet. Balances, USDC,
                addresses and slots there are simulated.
              </p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/5 p-4 text-slate-200">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <Lock className="size-4 text-slate-300" /> Not live
              </p>
              <p className="mt-1">
                No tokens move: live tenders are records-only (no bond). USDC bid bonds are implemented and tested in
                the program but only simulated in the app. Google sign-in (Pollar) is a preview.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Real tenders on devnet */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand">On Solana devnet now</p>
            <h2 className="mt-0.5 text-2xl font-semibold tracking-tight text-ink">See real tenders, then bid on one</h2>
          </div>
          <Link href="/devnet" className="text-sm font-semibold text-brand hover:underline">
            All devnet tenders →
          </Link>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {DEVNET_EXAMPLES.map((ex) => (
            <div key={ex.address} className="flex flex-col justify-between rounded-3xl border border-line bg-card p-5 shadow-2xs">
              <div>
                <span className="rounded-full border border-brand/20 bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand-deep">
                  {ex.tag}
                </span>
                <h3 className="mt-3 text-base font-semibold tracking-tight text-ink">{ex.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted">{ex.body}</p>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
                <Link href={`/devnet/${ex.address}`} className="font-semibold text-brand hover:underline">
                  Open in the app →
                </Link>
                <a
                  href={explorerAddress(ex.address)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-muted hover:text-ink"
                >
                  {shortAddress(ex.address)} <ExternalLink className="size-3" />
                </a>
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-muted">
          Also open until the same time: a{" "}
          <Link href={`/devnet/${VICKREY_TENDER}`} className="font-semibold text-brand hover:underline">
            second-price (Vickrey) auction
          </Link>
          . These tenders were made with our own demo keys and a scripted test wallet, not by outside users; every
          signature is listed in <code className="rounded bg-paper px-1 py-0.5">docs/PROOF.md</code> in the repository.
        </p>
      </section>

      {/* What the program enforces */}
      <section>
        <h2 className="text-lg font-semibold text-ink">What the program enforces</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {RULES.map((p) => {
            const Icon = p.icon;
            return (
              <div key={p.title} className="rounded-2xl border border-line bg-card p-5 shadow-2xs">
                <span className="grid size-9 place-items-center rounded-xl bg-brand-soft text-brand-deep">
                  <Icon className="size-4" />
                </span>
                <h3 className="mt-3.5 text-sm font-semibold text-ink">{p.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted">{p.body}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Known limits */}
      <section className="rounded-3xl border border-amber-300 bg-gold-soft/50 p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
          <TriangleAlert className="size-5 text-gold" /> What it does not prevent
        </h2>
        <ul className="mt-3 grid gap-2 text-xs leading-relaxed text-amber-950 md:grid-cols-2">
          {LIMITS.map((l) => (
            <li key={l} className="rounded-xl bg-white/70 px-3 py-2">
              {l}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-amber-950">The README has the full trust model and the open review findings.</p>
      </section>

      {/* Simulator: the secondary path */}
      <section className="rounded-3xl border border-line bg-card p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gold">
              <MonitorSmartphone className="size-3.5" /> {SIMULATOR_LABEL}
            </p>
            <h2 className="mt-1 text-lg font-semibold text-ink">No wallet? Try every role in the simulator</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Play issuer, auditor and suppliers, add simulated bid bonds, and run a Vickrey auction in a few minutes.
              The rules and error codes mirror the program, and nothing is sent to Solana.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <Link
              href="/simulator"
              className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2 text-white hover:bg-slate-800"
            >
              Open the simulator <ArrowRight className="size-4" />
            </Link>
            <Link
              href="/cheat"
              className="inline-flex items-center gap-1.5 rounded-xl border border-line px-4 py-2 text-ink hover:bg-paper"
            >
              <ShieldAlert className="size-4 text-brand" /> Attack tests
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
