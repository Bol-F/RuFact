import type { NextConfig } from "next";

const scriptPolicy =
  process.env.NODE_ENV === "development"
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
    : "script-src 'self' 'unsafe-inline'";

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  scriptPolicy,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'none'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "upgrade-insecure-requests",
].join("; ");

// Only /plans and /account may load Telegram's login widget. Sites cannot have two CSPs loosen each other, so every
// other path keeps the strict policy and /plans gets its own, widened by exactly the two Telegram origins.
const plansContentSecurityPolicy = contentSecurityPolicy
  .replace(scriptPolicy, `${scriptPolicy} https://telegram.org`)
  .replace("upgrade-insecure-requests", "frame-src https://oauth.telegram.org; upgrade-insecure-requests");

const baseHeaders = [
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];
const securityHeaders = [{ key: "Content-Security-Policy", value: contentSecurityPolicy }, ...baseHeaders];
// Telegram signs in through a popup that has to report back to its opener;
// "same-origin" would cut that link, so these two pages also allow their popups.
const plansHeaders = [
  { key: "Content-Security-Policy", value: plansContentSecurityPolicy },
  ...baseHeaders.map(header => header.key === "Cross-Origin-Opener-Policy" ? { ...header, value: "same-origin-allow-popups" } : header),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    // The current Vercel deployment does not expose /_next/image.
    // Serve the already-local public assets directly instead of generating
    // URLs that resolve to the deployment's 404 page.
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/((?!plans$|account$).*)",
        headers: securityHeaders,
      },
      {
        source: "/plans",
        headers: plansHeaders,
      },
      {
        source: "/account",
        headers: plansHeaders,
      },
      {
        // Only content-addressed derivatives live here. New bytes get a new URL.
        source: "/artwork/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
