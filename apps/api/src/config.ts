import { createHash } from "node:crypto";
import { z } from "zod";

/**
 * The server secret: 32+ bytes of base64 (the documented form), or any string of 32+
 * characters, which is hashed to 32 bytes. The second form exists because dashboards
 * sometimes mangle base64 on paste ('+', '/', '=' or a stray newline).
 */
export function parseServerSecret(raw: string): Uint8Array | null {
  const s = raw.trim();
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(s)) {
    const bytes = Buffer.from(s, "base64");
    if (bytes.length >= 32) return new Uint8Array(bytes);
  }
  if (s.length >= 32) return new Uint8Array(createHash("sha256").update(s, "utf8").digest());
  return null;
}

const EnvSchema = z.object({
  DATABASE_URL: z.string().url(),
  SERVER_SECRET: z
    .string()
    .refine((s) => parseServerSecret(s) !== null, "must be 32+ bytes of base64, or any random string of 32+ characters"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  PORT: z.coerce.number().int().default(4000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

export interface RateLimitConfig {
  windowMs: number;
  /** Requests per IP per window on /auth/register and /auth/login. */
  authPerIp: number;
  /** Failed-or-not login attempts per email per window. */
  loginPerEmail: number;
  /** Requests per IP per window on /auth/prelogin. */
  preloginPerIp: number;
  /** Requests per IP per window on the public share endpoint. */
  publicSharePerIp: number;
}

export interface AppConfig {
  serverSecret: Uint8Array;
  corsOrigins: string[];
  sessionTtlMs: number;
  rateLimit: RateLimitConfig;
  /** Pass false in tests to silence request logs. */
  logRequests: boolean;
  /** Test-only seams. Never set in production. */
  testHooks?: {
    /** Awaited inside the push transaction, after all writes and before commit. */
    beforeSyncCommit?: () => Promise<void>;
  };
}

export const DEFAULT_RATE_LIMIT: RateLimitConfig = {
  windowMs: 15 * 60 * 1000,
  authPerIp: 20,
  loginPerEmail: 10,
  preloginPerIp: 60,
  publicSharePerIp: 60,
};

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment:\n${problems}`);
  }
  const e = parsed.data;
  const app: AppConfig = {
    serverSecret: parseServerSecret(e.SERVER_SECRET)!,
    corsOrigins: e.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean),
    sessionTtlMs: SESSION_TTL_MS,
    rateLimit: DEFAULT_RATE_LIMIT,
    logRequests: e.NODE_ENV !== "test",
  };
  return { databaseUrl: e.DATABASE_URL, port: e.PORT, app };
}
