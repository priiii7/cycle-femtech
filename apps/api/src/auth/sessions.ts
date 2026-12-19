import type { PrismaClient, User } from "@femtech/db";
import type { RequestHandler, Response } from "express";
import { errors } from "../errors.ts";
import { hashSessionToken, newSessionToken } from "./secrets.ts";

/** Only bump lastUsedAt this often, to avoid a database write on every request. */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export interface AuthContext {
  sessionId: string;
  user: User;
}

export async function createSession(prisma: PrismaClient, userId: string, ttlMs: number) {
  const { token, tokenHash } = newSessionToken();
  const expiresAt = new Date(Date.now() + ttlMs);
  await prisma.session.create({ data: { userId, tokenHash, expiresAt } });
  return { token, expiresAt };
}

export function requireSession(prisma: PrismaClient): RequestHandler {
  return async (req, res, next) => {
    const header = req.get("authorization") ?? "";
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header);
    if (!match) throw errors.unauthenticated();

    const session = await prisma.session.findUnique({
      where: { tokenHash: hashSessionToken(match[1]!) },
      include: { user: true },
    });
    if (!session) throw errors.unauthenticated();

    const now = Date.now();
    if (session.expiresAt.getTime() <= now) {
      await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
      throw errors.unauthenticated();
    }
    if (now - session.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
      await prisma.session.update({ where: { id: session.id }, data: { lastUsedAt: new Date(now) } });
    }

    res.locals.auth = { sessionId: session.id, user: session.user } satisfies AuthContext;
    next();
  };
}

export function getAuth(res: Response): AuthContext {
  const auth = res.locals.auth as AuthContext | undefined;
  if (!auth) throw new Error("getAuth called on a route without requireSession");
  return auth;
}
