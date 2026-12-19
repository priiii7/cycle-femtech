import { DEFAULT_KDF_PARAMS } from "@femtech/crypto";
import { Prisma, type PrismaClient } from "@femtech/db";
import {
  KeyEnvelope,
  LoginRequest,
  PreloginRequest,
  RegisterRequest,
  type MeResponse,
  type PreloginResponse,
  type SessionResponse,
} from "@femtech/schemas";
import { Router } from "express";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import type { AppConfig } from "../config.ts";
import { errors, parseBody } from "../errors.ts";
import { fakeSaltFor, getDummyHash, hashAuthKey, verifyAuthKey } from "./secrets.ts";
import { createSession, getAuth, requireSession } from "./sessions.ts";

function limiter(windowMs: number, limit: number, key?: (req: import("express").Request) => string) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    ...(key ? { keyGenerator: key } : {}),
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "rate_limited", message: "Too many attempts. Try again later." } });
    },
  });
}

export function authRouter(prisma: PrismaClient, config: AppConfig): Router {
  const router = Router();
  const rl = config.rateLimit;

  const perIp = limiter(rl.windowMs, rl.authPerIp);
  const preloginPerIp = limiter(rl.windowMs, rl.preloginPerIp);
  // Keyed by the email being attempted, so spreading guesses across IPs doesn't help.
  // Falls back to IP when the body has no usable email (it will fail validation anyway).
  const loginPerEmail = limiter(rl.windowMs, rl.loginPerEmail, (req) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    return email ? `email:${email}` : `ip:${ipKeyGenerator(req.ip ?? "")}`;
  });

  /**
   * Step 1 of login: the client needs the salt and KDF params to derive its authKey.
   * Unknown emails get a deterministic fake salt, so this can't be used to check
   * whether an account exists.
   */
  router.post("/prelogin", preloginPerIp, async (req, res) => {
    const { email } = parseBody(PreloginRequest, req.body);
    const user = await prisma.user.findUnique({ where: { email }, select: { keyEnvelope: true } });
    let body: PreloginResponse;
    if (user) {
      const envelope = KeyEnvelope.parse(user.keyEnvelope);
      body = { salt: envelope.salt, kdf: envelope.kdf };
    } else {
      body = { salt: fakeSaltFor(email, config.serverSecret), kdf: DEFAULT_KDF_PARAMS };
    }
    res.json(body);
  });

  router.post("/register", perIp, async (req, res) => {
    const { email, authKey, envelope } = parseBody(RegisterRequest, req.body);
    const authHash = await hashAuthKey(authKey);
    let user;
    try {
      user = await prisma.user.create({ data: { email, authHash, keyEnvelope: envelope } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw errors.emailTaken();
      throw e;
    }
    const session = await createSession(prisma, user.id, config.sessionTtlMs);
    const body: SessionResponse = {
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      user: { id: user.id, email: user.email },
      envelope,
    };
    res.status(201).json(body);
  });

  router.post("/login", perIp, loginPerEmail, async (req, res) => {
    const { email, authKey } = parseBody(LoginRequest, req.body);
    const user = await prisma.user.findUnique({ where: { email } });

    // Always run one Argon2 verification, so unknown emails take as long as wrong passphrases.
    const ok = await verifyAuthKey(authKey, user?.authHash ?? (await getDummyHash()));
    if (!user || !ok) throw errors.invalidCredentials();

    const session = await createSession(prisma, user.id, config.sessionTtlMs);
    const body: SessionResponse = {
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      user: { id: user.id, email: user.email },
      // The wrapped master key is only handed out after a successful login.
      envelope: KeyEnvelope.parse(user.keyEnvelope),
    };
    res.json(body);
  });

  router.post("/logout", requireSession(prisma), async (_req, res) => {
    const { sessionId } = getAuth(res);
    await prisma.session.deleteMany({ where: { id: sessionId } });
    res.status(204).end();
  });

  /** Signs out every device, e.g. after a passphrase change or a lost phone. */
  router.post("/logout-all", requireSession(prisma), async (_req, res) => {
    const { user } = getAuth(res);
    await prisma.session.deleteMany({ where: { userId: user.id } });
    res.status(204).end();
  });

  router.get("/me", requireSession(prisma), (_req, res) => {
    const { user } = getAuth(res);
    const body: MeResponse = {
      user: { id: user.id, email: user.email, createdAt: user.createdAt.toISOString() },
    };
    res.json(body);
  });

  return router;
}
