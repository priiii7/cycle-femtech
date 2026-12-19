import { createHash, createHmac, randomBytes } from "node:crypto";
import { Prisma, type PrismaClient } from "@femtech/db";
import {
  CreateShareRequest,
  MAX_ACTIVE_SHARES,
  type CreateShareResponse,
  type PublicShareResponse,
  type ShareAccessEntry,
  type ShareSummary,
} from "@femtech/schemas";
import { Router, type Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { getAuth, requireSession } from "../auth/sessions.ts";
import type { AppConfig } from "../config.ts";
import { errors, HttpError, parseBody } from "../errors.ts";

const DAY_MS = 86_400_000;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** "Chrome on Windows". Deliberately coarse: enough to recognise a view, not to fingerprint. */
export function clientFamily(ua: string | undefined): string {
  const s = ua ?? "";
  const browser = /Edg\//.test(s)
    ? "Edge"
    : /OPR\//.test(s)
      ? "Opera"
      : /Firefox\//.test(s)
        ? "Firefox"
        : /Chrome\//.test(s)
          ? "Chrome"
          : /Safari\//.test(s)
            ? "Safari"
            : "Unknown browser";
  const os = /Windows/.test(s)
    ? "Windows"
    : /Android/.test(s)
      ? "Android"
      : /iPhone|iPad/.test(s)
        ? "iOS"
        : /Mac OS X/.test(s)
          ? "macOS"
          : /Linux/.test(s)
            ? "Linux"
            : "unknown OS";
  return `${browser} on ${os}`;
}

/**
 * Deletes report ciphertext for every share that has expired. Rows (and their access
 * logs) are kept so the owner can still see the history. Returns the number purged.
 */
export async function purgeExpiredShares(prisma: PrismaClient, now = new Date()): Promise<number> {
  const res = await prisma.shareGrant.updateMany({
    where: { expiresAt: { lte: now }, ct: { not: null } },
    data: { ct: null, nonce: null },
  });
  return res.count;
}

function status(g: { revokedAt: Date | null; expiresAt: Date }, now: Date): ShareSummary["status"] {
  if (g.revokedAt) return "revoked";
  if (g.expiresAt <= now) return "expired";
  return "active";
}

/** Owner endpoints: create, list, revoke, see who viewed. */
export function sharesRouter(prisma: PrismaClient): Router {
  const router = Router();
  router.use(requireSession(prisma));

  router.post("/", async (req, res) => {
    const body = parseBody(CreateShareRequest, req.body);
    const { user } = getAuth(res);
    const now = new Date();

    const active = await prisma.shareGrant.count({
      where: { userId: user.id, revokedAt: null, expiresAt: { gt: now } },
    });
    if (active >= MAX_ACTIVE_SHARES) {
      throw new HttpError(409, "too_many_shares", `You can have up to ${MAX_ACTIVE_SHARES} active share links. Revoke one first.`);
    }

    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + body.expiresInDays * DAY_MS);
    try {
      await prisma.shareGrant.create({
        data: {
          id: body.id,
          userId: user.id,
          tokenHash: hashToken(token),
          nonce: body.box.nonce,
          ct: body.box.ct,
          labelNonce: body.labelBox?.nonce ?? null,
          labelCt: body.labelBox?.ct ?? null,
          expiresAt,
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw new HttpError(409, "id_taken", "Share id already in use");
      }
      throw e;
    }
    const out: CreateShareResponse = { id: body.id, token, expiresAt: expiresAt.toISOString() };
    res.status(201).json(out);
  });

  router.get("/", async (_req, res) => {
    const { user } = getAuth(res);
    const now = new Date();
    const grants = await prisma.shareGrant.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { _count: { select: { accesses: true } }, accesses: { orderBy: { accessedAt: "desc" }, take: 1 } },
    });
    const out: ShareSummary[] = grants.map((g) => ({
      id: g.id,
      labelBox: g.labelNonce && g.labelCt ? { v: 1, nonce: g.labelNonce, ct: g.labelCt } : null,
      createdAt: g.createdAt.toISOString(),
      expiresAt: g.expiresAt.toISOString(),
      revokedAt: g.revokedAt?.toISOString() ?? null,
      status: status(g, now),
      views: g._count.accesses,
      lastViewedAt: g.accesses[0]?.accessedAt.toISOString() ?? null,
    }));
    res.json(out);
  });

  router.delete("/:id", async (req, res) => {
    const { user } = getAuth(res);
    // Revoking deletes the report ciphertext immediately; the row stays for the access history.
    const r = await prisma.shareGrant.updateMany({
      where: { id: String(req.params.id), userId: user.id },
      data: { revokedAt: new Date(), ct: null, nonce: null },
    });
    if (r.count === 0) throw errors.notFound();
    res.status(204).end();
  });

  router.get("/:id/access", async (req, res) => {
    const { user } = getAuth(res);
    const grant = await prisma.shareGrant.findFirst({ where: { id: String(req.params.id), userId: user.id }, select: { id: true } });
    if (!grant) throw errors.notFound();
    const rows = await prisma.shareAccess.findMany({
      where: { grantId: grant.id },
      orderBy: { accessedAt: "asc" },
      take: 200,
    });
    // Distinct viewers become "Viewer 1", "Viewer 2"; the hash itself never leaves the server.
    const viewers = new Map<string, string>();
    for (const r of rows) if (!viewers.has(r.viewerHash)) viewers.set(r.viewerHash, `Viewer ${viewers.size + 1}`);
    const out: ShareAccessEntry[] = rows
      .map((r) => ({ accessedAt: r.accessedAt.toISOString(), client: r.client, viewer: viewers.get(r.viewerHash)! }))
      .reverse();
    res.json(out);
  });

  return router;
}

/** Public endpoint the doctor's browser calls. Needs only the token from the link. */
export function publicSharesRouter(prisma: PrismaClient, config: AppConfig): Router {
  const router = Router();
  const limiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    limit: config.rateLimit.publicSharePerIp,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req: Request) => ipKeyGenerator(req.ip ?? ""),
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "rate_limited", message: "Too many requests. Try again later." } });
    },
  });

  router.get("/:token", limiter, async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Robots-Tag", "noindex, nofollow");
    const token = String(req.params.token);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new HttpError(404, "not_found", "This link doesn't exist.");

    const grant = await prisma.shareGrant.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!grant) throw new HttpError(404, "not_found", "This link doesn't exist.");
    if (grant.revokedAt) throw new HttpError(410, "revoked", "This link was turned off by the person who shared it.");
    const now = new Date();
    if (grant.expiresAt <= now || !grant.ct || !grant.nonce) {
      if (grant.ct) await purgeExpiredShares(prisma, now);
      throw new HttpError(410, "expired", "This link has expired.");
    }

    await prisma.shareAccess.create({
      data: {
        grantId: grant.id,
        viewerHash: createHmac("sha256", config.serverSecret).update(`viewer:${req.ip ?? ""}`).digest("hex").slice(0, 16),
        client: clientFamily(req.get("user-agent")),
      },
    });
    const out: PublicShareResponse = {
      id: grant.id,
      box: { v: 1, nonce: grant.nonce, ct: grant.ct },
      expiresAt: grant.expiresAt.toISOString(),
    };
    res.json(out);
  });

  return router;
}
