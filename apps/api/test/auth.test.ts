import {
  createAccountKeys,
  decryptRecord,
  derivePassphraseKeys,
  encryptRecord,
  fromBase64,
  unlockWithPassphrase,
  type KdfParams,
  type KeyEnvelope,
} from "@femtech/crypto";
import { createPrismaClient, resetTestDatabase, type PrismaClient } from "@femtech/db";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { hashSessionToken } from "../src/auth/secrets.ts";
import { DEFAULT_RATE_LIMIT, type AppConfig } from "../src/config.ts";

const DB_URL = process.env.TEST_DATABASE_URL ?? "postgresql://femtech:femtech@localhost:5432/femtech_test";

// The lowest KDF settings the API accepts, to keep the suite fast.
const TEST_KDF: KdfParams = { algorithm: "argon2id", memoryKiB: 19 * 1024, iterations: 2, parallelism: 1 };

const baseConfig: AppConfig = {
  serverSecret: new Uint8Array(32).fill(7),
  corsOrigins: ["http://localhost:3000"],
  sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
  rateLimit: { ...DEFAULT_RATE_LIMIT, authPerIp: 1000, loginPerEmail: 1000, preloginPerIp: 1000, publicSharePerIp: 1000 },
  logRequests: false,
};

let prisma: PrismaClient;
let app: Express;

beforeAll(async () => {
  await resetTestDatabase(DB_URL);
  prisma = createPrismaClient(DB_URL);
  app = createApp(prisma, baseConfig);
});

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "ShareAccess", "ShareGrant", "Record", "Session", "User" CASCADE');
});

/** What the web app will do at signup. */
async function signup(email = "priya@example.com", passphrase = "a long and memorable passphrase") {
  const keys = await createAccountKeys(passphrase, TEST_KDF);
  const res = await request(app).post("/auth/register").send({ email, authKey: keys.authKey, envelope: keys.envelope });
  return { res, keys, email, passphrase };
}

/** What the web app will do at login: prelogin, derive authKey, login, unlock master key. */
async function login(email: string, passphrase: string) {
  const pre = await request(app).post("/auth/prelogin").send({ email });
  expect(pre.status).toBe(200);
  const { authKey } = await derivePassphraseKeys(passphrase, fromBase64(pre.body.salt), pre.body.kdf);
  const res = await request(app).post("/auth/login").send({ email, authKey });
  return { res, authKey, pre };
}

/** Every value in every table, as text. Used to prove secrets never reach the database. */
async function dumpDatabase(): Promise<string> {
  const rows = await prisma.$queryRawUnsafe<{ dump: string }[]>(
    `SELECT coalesce(string_agg(t::text, E'\\n'), '') AS dump FROM (
       SELECT row_to_json(u)::text AS t FROM "User" u
       UNION ALL SELECT row_to_json(s)::text FROM "Session" s
     ) x`,
  );
  return rows[0]?.dump ?? "";
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe("register", () => {
  it("creates the account, starts a session and returns the envelope", async () => {
    const { res, keys } = await signup();
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe("priya@example.com");
    expect(res.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(res.body.envelope).toEqual(keys.envelope);

    const me = await request(app).get("/auth/me").set(auth(res.body.token));
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(res.body.user.id);
  });

  it("normalises email case and whitespace, and rejects a duplicate", async () => {
    await signup("Priya@Example.com ");
    const { res } = await signup("priya@example.COM");
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("email_taken");
  });

  it("rejects a malformed authKey without echoing it back", async () => {
    const keys = await createAccountKeys("passphrase one two three", TEST_KDF);
    const res = await request(app)
      .post("/auth/register")
      .send({ email: "a@b.co", authKey: "SECRET-not-hex", envelope: keys.envelope });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_request");
    expect(res.body.error.message).toContain("authKey");
    expect(JSON.stringify(res.body)).not.toContain("SECRET-not-hex");
  });

  it("rejects KDF settings weaker than the floor", async () => {
    const weak: KdfParams = { algorithm: "argon2id", memoryKiB: 1024, iterations: 1, parallelism: 1 };
    const keys = await createAccountKeys("passphrase one two three", weak);
    const res = await request(app)
      .post("/auth/register")
      .send({ email: "a@b.co", authKey: keys.authKey, envelope: keys.envelope });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain("envelope.kdf");
  });
});

describe("login", () => {
  it("works end to end: the master key unlocked at login decrypts data encrypted at signup", async () => {
    const { res: reg, keys, email, passphrase } = await signup();
    const ctx = { userId: reg.body.user.id, recordId: "r1", version: 1, kind: 1 };
    const box = await encryptRecord(keys.masterKey, ctx, { flow: "heavy", pain: 7 });

    const { res } = await login(email, passphrase);
    expect(res.status).toBe(200);

    const masterKey = await unlockWithPassphrase(passphrase, res.body.envelope as KeyEnvelope);
    expect(await decryptRecord(masterKey, ctx, box)).toEqual({ flow: "heavy", pain: 7 });
  });

  it("gives the same answer for a wrong passphrase and an unknown email", async () => {
    const { email } = await signup();
    const wrong = (await login(email, "not my passphrase")).res;
    const unknown = (await login("nobody@example.com", "whatever passphrase")).res;

    for (const res of [wrong, unknown]) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: { code: "invalid_credentials", message: "Email or passphrase is incorrect" },
      });
    }
  });

  it("does not hand out the envelope on a failed login", async () => {
    const { email } = await signup();
    const { res } = await login(email, "not my passphrase");
    expect(res.body.envelope).toBeUndefined();
  });
});

describe("prelogin", () => {
  it("returns the real salt and KDF params for an existing account", async () => {
    const { keys, email } = await signup();
    const res = await request(app).post("/auth/prelogin").send({ email });
    expect(res.body).toEqual({ salt: keys.envelope.salt, kdf: TEST_KDF });
  });

  it("returns a stable fake salt for unknown emails, shaped like a real one", async () => {
    const a1 = await request(app).post("/auth/prelogin").send({ email: "ghost@example.com" });
    const a2 = await request(app).post("/auth/prelogin").send({ email: "GHOST@example.com" });
    const b = await request(app).post("/auth/prelogin").send({ email: "other@example.com" });

    expect(a1.status).toBe(200);
    expect(a1.body.salt).toBe(a2.body.salt); // same email, same salt, every time
    expect(a1.body.salt).not.toBe(b.body.salt);
    expect(fromBase64(a1.body.salt)).toHaveLength(16);
    expect(Object.keys(a1.body).sort()).toEqual(["kdf", "salt"]);
  });
});

describe("what the server stores", () => {
  it("never stores the authKey, the passphrase, the recovery code or the session token", async () => {
    const { res, keys, passphrase } = await signup();
    const dump = await dumpDatabase();

    for (const secret of [keys.authKey, passphrase, keys.recoveryCode, res.body.token]) {
      expect(dump).not.toContain(secret);
    }
    const user = await prisma.user.findFirstOrThrow();
    expect(user.authHash).toMatch(/^\$argon2id\$/);
  });

  it("stores the session token only as its SHA-256", async () => {
    const { res } = await signup();
    const session = await prisma.session.findFirstOrThrow();
    expect(session.tokenHash).toBe(hashSessionToken(res.body.token));
  });
});

describe("sessions", () => {
  it("logout ends the session", async () => {
    const { res } = await signup();
    const token = res.body.token;
    expect((await request(app).post("/auth/logout").set(auth(token))).status).toBe(204);
    expect((await request(app).get("/auth/me").set(auth(token))).status).toBe(401);
  });

  it("logout-all ends every session of that user but not other users'", async () => {
    const { res: reg, email, passphrase } = await signup();
    const other = await signup("someone@else.com");
    const second = (await login(email, passphrase)).res.body.token;

    expect((await request(app).post("/auth/logout-all").set(auth(second))).status).toBe(204);
    expect((await request(app).get("/auth/me").set(auth(reg.body.token))).status).toBe(401);
    expect((await request(app).get("/auth/me").set(auth(second))).status).toBe(401);
    expect((await request(app).get("/auth/me").set(auth(other.res.body.token))).status).toBe(200);
  });

  it("rejects and deletes an expired session", async () => {
    const { res } = await signup();
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await request(app).get("/auth/me").set(auth(res.body.token))).status).toBe(401);
    expect(await prisma.session.count()).toBe(0);
  });

  it.each([
    ["no header", {}],
    ["wrong scheme", { Authorization: "Basic abc" }],
    ["malformed token", { Authorization: "Bearer short" }],
    ["unknown token", { Authorization: `Bearer ${"A".repeat(43)}` }],
  ])("rejects a request with %s", async (_label, headers) => {
    const res = await request(app).get("/auth/me").set(headers);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthenticated");
  });
});

describe("rate limiting", () => {
  it("blocks repeated logins for one email, even from different IPs", async () => {
    const strict = createApp(prisma, {
      ...baseConfig,
      rateLimit: { ...baseConfig.rateLimit, loginPerEmail: 3 },
    });
    const body = { email: "target@example.com", authKey: "0".repeat(64) };
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await request(strict).post("/auth/login").set("X-Forwarded-For", `10.0.0.${i}`).send(body);
      statuses.push(res.status);
    }
    expect(statuses).toEqual([401, 401, 401, 429]);
  });
});

describe("HTTP hygiene", () => {
  it("sets security headers and hides the framework", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["strict-transport-security"]).toBeDefined();
  });

  it("returns JSON errors for bad JSON and unknown routes", async () => {
    const bad = await request(app).post("/auth/login").set("Content-Type", "application/json").send("{oops");
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("invalid_json");

    const missing = await request(app).get("/nope");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("not_found");
  });
});
