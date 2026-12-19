/**
 * Entry point for running the API as a Vercel serverless function (see vercel.json).
 * The long-running server (server.ts) is still what local dev and the tests use.
 *
 * Differences from server.ts:
 * - No hourly timer: functions don't stay alive. Vercel Cron calls /cron/purge daily
 *   instead, authenticated with CRON_SECRET.
 * - Rate limits are kept in memory per function instance, so they are weaker than on a
 *   single server. A shared store (e.g. Redis) is the fix if this ever takes real traffic.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { createPrismaClient } from "@femtech/db";
import { createApp } from "./app.ts";
import { getDummyHash } from "./auth/secrets.ts";
import { loadConfig } from "./config.ts";
import { purgeExpiredShares } from "./shares/routes.ts";

const { databaseUrl, app: config } = loadConfig();
const prisma = createPrismaClient(databaseUrl);
const app = createApp(prisma, config);
void getDummyHash();

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.url?.split("?")[0] === "/cron/purge") {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
      res.statusCode = 401;
      res.end();
      return;
    }
    try {
      await purgeExpiredShares(prisma);
      res.statusCode = 204;
    } catch (e) {
      console.error("share purge failed", e);
      res.statusCode = 500;
    }
    res.end();
    return;
  }
  app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
