import { createAccountKeys, type KdfParams } from "@femtech/crypto";
import { createPrismaClient, resetTestDatabase, type PrismaClient } from "@femtech/db";
import type { Express } from "express";
import request from "supertest";
import { createApp } from "../src/app.ts";
import { DEFAULT_RATE_LIMIT, type AppConfig } from "../src/config.ts";

export const DB_URL = process.env.TEST_DATABASE_URL ?? "postgresql://femtech:femtech@localhost:5432/femtech_test";

/** The lowest KDF settings the API accepts, to keep tests fast. */
export const TEST_KDF: KdfParams = { algorithm: "argon2id", memoryKiB: 19 * 1024, iterations: 2, parallelism: 1 };

export const testConfig: AppConfig = {
  serverSecret: new Uint8Array(32).fill(7),
  corsOrigins: ["http://localhost:3000"],
  sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
  rateLimit: { ...DEFAULT_RATE_LIMIT, authPerIp: 10_000, loginPerEmail: 10_000, preloginPerIp: 10_000, publicSharePerIp: 10_000 },
  logRequests: false,
};

export async function setupTestApp(): Promise<{ prisma: PrismaClient; app: Express }> {
  await resetTestDatabase(DB_URL);
  const prisma = createPrismaClient(DB_URL);
  return { prisma, app: createApp(prisma, testConfig) };
}

export async function truncateAll(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe('TRUNCATE "ShareAccess", "ShareGrant", "Record", "Session", "User" CASCADE');
}

let n = 0;
/** Registers a fresh user and returns everything a client would hold after signup. */
export async function registerUser(app: Express, passphrase = "a long and memorable passphrase") {
  const email = `user${Date.now()}-${n++}@example.com`;
  const keys = await createAccountKeys(passphrase, TEST_KDF);
  const res = await request(app).post("/auth/register").send({ email, authKey: keys.authKey, envelope: keys.envelope });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return {
    email,
    passphrase,
    token: res.body.token as string,
    userId: res.body.user.id as string,
    masterKey: keys.masterKey,
    envelope: keys.envelope,
  };
}
