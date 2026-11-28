/**
 * Public client configuration for BidSeal (`@pollar/react` 0.12.0 + Solana Devnet).
 * Gracefully degrades to clearly-labelled Interactive Preview Mode when Pollar keys are unset.
 */

export const config = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3005",
  rpcUrl: process.env.NEXT_PUBLIC_RPC_URL?.trim() || "https://api.devnet.solana.com",
  programId:
    process.env.NEXT_PUBLIC_PROGRAM_ID?.trim() || "756TL7HaYukBzsEyAAmRdayjjodkcpKXHmt1bdp5VLSb",
  usdcMint:
    process.env.NEXT_PUBLIC_USDC_MINT?.trim() || "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
  pollarPublishableKey: process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY?.trim() || "",
} as const;

export const pollarConfigured = config.pollarPublishableKey.length > 0;
