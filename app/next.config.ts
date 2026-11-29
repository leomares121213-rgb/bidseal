import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Keep production builds out of `.next` so `npm run build` never collides with a running `npm run dev` HMR server.
  // On Vercel, use the standard `.next` folder that its Next.js builder expects.
  distDir: process.env.VERCEL ? ".next" : process.env.NODE_ENV === "production" ? ".next-build" : ".next",
};

export default nextConfig;
