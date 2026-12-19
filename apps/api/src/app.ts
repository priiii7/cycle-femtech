import type { PrismaClient } from "@femtech/db";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { accountRouter } from "./account/routes.ts";
import { authRouter } from "./auth/routes.ts";
import { publicSharesRouter, sharesRouter } from "./shares/routes.ts";
import { syncRouter } from "./sync/routes.ts";
import type { AppConfig } from "./config.ts";
import { errorHandler, notFoundHandler } from "./errors.ts";

export function createApp(prisma: PrismaClient, config: AppConfig): Express {
  const app = express();

  app.disable("x-powered-by");
  // Behind one proxy (Railway, Fly, Render) so req.ip is the real client for rate limiting.
  app.set("trust proxy", 1);

  app.use(
    pinoHttp({
      enabled: config.logRequests,
      // Request bodies are never logged. Headers that carry credentials are redacted.
      redact: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
      customProps: () => ({ service: "api" }),
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins, methods: ["GET", "POST", "PUT", "DELETE"], maxAge: 600 }));
  // Large enough for a full push batch (200 records of a few KB each).
  app.use(express.json({ limit: "2mb" }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.use("/auth", authRouter(prisma, config));
  app.use("/account", accountRouter(prisma, config));
  app.use("/sync", syncRouter(prisma, config.testHooks));
  app.use("/shares", sharesRouter(prisma));
  app.use("/public/shares", publicSharesRouter(prisma, config));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
