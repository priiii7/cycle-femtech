import type { PrismaClient } from "@femtech/db";
import type { AppConfig } from "../config.ts";
import { PullQuery, PushRequest, type PullResponse, type PushResponse, type RemoteRecord } from "@femtech/schemas";
import { Router } from "express";
import { parseBody, HttpError } from "../errors.ts";
import { getAuth, requireSession } from "../auth/sessions.ts";

interface Row {
  id: string;
  kind: number;
  version: number;
  deleted: boolean;
  nonce: string;
  ct: string;
  clientUpdatedAt: Date;
  seq: bigint;
}

function toRemote(r: Row): RemoteRecord {
  return {
    id: r.id,
    kind: r.kind,
    version: r.version,
    deleted: r.deleted,
    box: { v: 1, nonce: r.nonce, ct: r.ct },
    clientUpdatedAt: r.clientUpdatedAt.toISOString(),
    seq: r.seq.toString(),
  };
}

/**
 * Sync protocol (see ADR-003):
 *
 * PUSH  The client sends changed records with the server version it based each change on.
 *       A change is accepted only if that base still matches (optimistic concurrency).
 *       Otherwise the current server copy is returned as a conflict; the client merges
 *       and pushes again. The server never reads or merges content: it can't.
 *
 * PULL  Records changed since a cursor, in sequence order, paged.
 *
 * Every write takes a fresh value from one Postgres sequence. Pushes for the same user
 * hold a transaction-scoped advisory lock, so that user's sequence numbers become
 * visible strictly in order. Without the lock, a push could commit seq 11 while
 * another still holds seq 10 uncommitted, and a pull in between would move its cursor
 * past 10 and never see it.
 */
export function syncRouter(prisma: PrismaClient, hooks: AppConfig["testHooks"] = {}): Router {
  const router = Router();
  router.use(requireSession(prisma));

  router.post("/push", async (req, res) => {
    const { records } = parseBody(PushRequest, req.body);
    const { user } = getAuth(res);
    const ids = records.map((r) => r.id);

    const result = await prisma.$transaction(async (tx) => {
      // $executeRaw, not $queryRaw: the lock function returns void, which Prisma can't deserialise.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${user.id}, 0))`;

      const existing = await tx.$queryRaw<Row[]>`
        SELECT "id"::text, "kind", "version", "deleted", "nonce", "ct", "clientUpdatedAt", "seq"
        FROM "Record"
        WHERE "userId" = ${user.id}::uuid AND "id" = ANY(${ids}::uuid[])
        FOR UPDATE`;
      const byId = new Map(existing.map((r) => [r.id, r]));

      const accepted: PushResponse["accepted"] = [];
      const conflicts: PushResponse["conflicts"] = [];

      for (const r of records) {
        const current = byId.get(r.id);
        const at = new Date(r.clientUpdatedAt);

        if (!current) {
          await tx.$executeRaw`
            INSERT INTO "Record" ("userId", "id", "kind", "version", "deleted", "nonce", "ct", "clientUpdatedAt")
            VALUES (${user.id}::uuid, ${r.id}::uuid, ${r.kind}, ${r.version}, ${r.deleted}, ${r.box.nonce}, ${r.box.ct}, ${at})`;
          accepted.push({ id: r.id, version: r.version });
        } else if (current.kind === r.kind && current.version === r.baseVersion && r.version > current.version) {
          await tx.$executeRaw`
            UPDATE "Record"
            SET "version" = ${r.version}, "deleted" = ${r.deleted}, "nonce" = ${r.box.nonce}, "ct" = ${r.box.ct},
                "clientUpdatedAt" = ${at}, "seq" = nextval('record_seq'), "updatedAt" = now()
            WHERE "userId" = ${user.id}::uuid AND "id" = ${r.id}::uuid`;
          accepted.push({ id: r.id, version: r.version });
        } else {
          conflicts.push({ id: r.id, server: toRemote(current) });
        }
      }
      await hooks.beforeSyncCommit?.();
      return { accepted, conflicts };
    });

    const body: PushResponse = result;
    res.json(body);
  });

  router.get("/pull", async (req, res) => {
    const parsed = PullQuery.safeParse(req.query);
    if (!parsed.success) throw new HttpError(400, "invalid_request", "Invalid query: since, limit");
    const { since, limit } = parsed.data;
    const { user } = getAuth(res);

    const rows = await prisma.record.findMany({
      where: { userId: user.id, seq: { gt: BigInt(since) } },
      orderBy: { seq: "asc" },
      take: limit + 1,
      select: { id: true, kind: true, version: true, deleted: true, nonce: true, ct: true, clientUpdatedAt: true, seq: true },
    });
    const page = rows.slice(0, limit);
    const body: PullResponse = {
      records: page.map(toRemote),
      cursor: page.length ? page[page.length - 1]!.seq.toString() : since,
      hasMore: rows.length > limit,
    };
    res.json(body);
  });

  return router;
}
