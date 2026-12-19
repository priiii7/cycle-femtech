import type { PrismaClient } from "@femtech/db";
import { ChangePassphraseRequest, DeleteAccountRequest, KeyEnvelope } from "@femtech/schemas";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { hashAuthKey, verifyAuthKey } from "../auth/secrets.ts";
import { getAuth, requireSession } from "../auth/sessions.ts";
import type { AppConfig } from "../config.ts";
import { errors, HttpError, parseBody } from "../errors.ts";

/**
 * Account management. Both actions re-check the current passphrase (its authKey) even
 * though the request has a session, so a stolen session token alone can't lock the
 * user out or delete their data.
 */
export function accountRouter(prisma: PrismaClient, config: AppConfig): Router {
  const router = Router();
  router.use(requireSession(prisma));
  router.use(
    rateLimit({
      windowMs: config.rateLimit.windowMs,
      limit: config.rateLimit.authPerIp,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (_req, res) => {
        res.status(429).json({ error: { code: "rate_limited", message: "Too many attempts. Try again later." } });
      },
    }),
  );

  /**
   * Change passphrase: the client re-wraps the same master key under the new passphrase
   * (no records need re-encrypting). Every other session is signed out.
   */
  router.put("/passphrase", async (req, res) => {
    const body = parseBody(ChangePassphraseRequest, req.body);
    const { user, sessionId } = getAuth(res);
    if (!(await verifyAuthKey(body.currentAuthKey, user.authHash))) throw errors.invalidCredentials();

    // The recovery copy of the master key must not change here; only a passphrase change is allowed.
    const current = KeyEnvelope.parse(user.keyEnvelope);
    if (JSON.stringify(current.wrappedByRecovery) !== JSON.stringify(body.envelope.wrappedByRecovery)) {
      throw new HttpError(400, "invalid_request", "Recovery key can't be changed with this request");
    }

    const authHash = await hashAuthKey(body.newAuthKey);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { authHash, keyEnvelope: body.envelope } }),
      prisma.session.deleteMany({ where: { userId: user.id, id: { not: sessionId } } }),
    ]);
    res.status(204).end();
  });

  /** Deletes the account and, by cascade, every session, record and share link. */
  router.delete("/", async (req, res) => {
    const { authKey } = parseBody(DeleteAccountRequest, req.body);
    const { user } = getAuth(res);
    if (!(await verifyAuthKey(authKey, user.authHash))) throw errors.invalidCredentials();
    await prisma.user.delete({ where: { id: user.id } });
    res.status(204).end();
  });

  return router;
}
