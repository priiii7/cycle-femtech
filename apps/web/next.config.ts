import type { NextConfig } from "next";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const isProd = process.env.NODE_ENV === "production";

/**
 * Strict Content Security Policy: only our own scripts, no third-party anything.
 * - 'wasm-unsafe-eval' lets Argon2 (hash-wasm) compile its WebAssembly.
 * - 'unsafe-inline' for scripts is needed by Next.js hydration without nonces;
 *   moving to nonce-based CSP is a tracked follow-up.
 * - Dev mode also needs 'unsafe-eval' for fast refresh.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  // Model weights and the model's WebAssembly come from Hugging Face and the WebLLM
  // binary repo. Only public files are fetched; no user data is sent (ADR-009).
  `connect-src 'self' ${apiUrl} https://huggingface.co https://*.huggingface.co https://*.hf.co https://raw.githubusercontent.com`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  transpilePackages: ["@femtech/assistant", "@femtech/crypto", "@femtech/insights", "@femtech/predictor", "@femtech/schemas", "@femtech/vault"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          // Share links (Phase 4) carry a key in the URL fragment; never leak URLs via Referer.
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
