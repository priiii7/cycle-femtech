import { createHash, createHmac, randomBytes } from "node:crypto";
import { argon2id, argon2Verify } from "hash-wasm";

/**
 * Server-side hashing of the client's authKey.
 *
 * The authKey is already the output of a slow KDF on the client, but we still hash
 * it here: if the database leaks, a stored value must not be usable as a login.
 * Parameters are OWASP's Argon2id minimum (19 MiB, t=2, p=1), because the input is
 * already high-entropy and this runs on every login.
 */
const SERVER_ARGON2 = { memorySize: 19 * 1024, iterations: 2, parallelism: 1, hashLength: 32 } as const;

export async function hashAuthKey(authKey: string): Promise<string> {
  return argon2id({
    ...SERVER_ARGON2,
    password: authKey,
    salt: new Uint8Array(randomBytes(16)),
    outputType: "encoded",
  });
}

export async function verifyAuthKey(authKey: string, encodedHash: string): Promise<boolean> {
  try {
    return await argon2Verify({ password: authKey, hash: encodedHash });
  } catch {
    return false;
  }
}

/**
 * A real hash of a random key, computed once at startup. Logins for unknown emails
 * verify against it so they take as long as logins for real accounts.
 */
let dummyHash: Promise<string> | undefined;
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashAuthKey(randomBytes(32).toString("hex"));
  return dummyHash;
}

/**
 * Deterministic fake salt for an email with no account, so /auth/prelogin answers the
 * same way (same shape, same salt on every call) whether or not the account exists.
 */
export function fakeSaltFor(email: string, serverSecret: Uint8Array): string {
  return createHmac("sha256", serverSecret).update(`prelogin-salt:${email}`).digest().subarray(0, 16).toString("base64");
}

/** 256-bit random bearer token. Only its SHA-256 is stored. */
export function newSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashSessionToken(token) };
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
