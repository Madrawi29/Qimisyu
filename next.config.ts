import type { NextConfig } from "next";

/**
 * Security headers for every route.
 *
 * CSP decision (enforced, deliberately permissive where the app needs it):
 * - script-src: Next.js hydration needs 'unsafe-inline' without a nonce
 *   setup; Cloudflare Turnstile loads from challenges.cloudflare.com.
 * - frame-src: the Turnstile widget iframe (challenges.cloudflare.com).
 * - connect-src https: — the QMS RPC, QMSScan API and arbitrary https
 *   metadata endpoints for user-launched collections. Pinning this to
 *   today's hosts would break custom RPC env overrides and collection
 *   metadata, so it stays broad; the strict wins are frame-ancestors,
 *   object-src, base-uri and form-action below.
 * - img-src https: data: blob: — NFT art and avatars come from IPFS
 *   gateways and creator-chosen https URLs.
 * - style-src 'unsafe-inline' — React inline styles + Next CSS.
 * - worker-src blob: — Turnstile may spawn a blob worker.
 * If a future feature needs eval, websockets or another frame origin,
 * extend this policy deliberately instead of dropping it.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https:",
  "frame-src https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  // CSP in production only: Next.js dev HMR needs eval + websockets,
  // which this policy intentionally does not allow.
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Content-Security-Policy", value: contentSecurityPolicy }]
    : []),
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
