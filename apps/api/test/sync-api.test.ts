import type { PrismaClient } from "@femtech/db";
import type { PushRecord, RemoteRecord } from "@femtech/schemas";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { registerUser, setupTestApp, testConfig, truncateAll } from "./helpers.ts";

// The server never decrypts, so these tests use opaque placeholder ciphertext.
const box = (tag: string) => ({ v: 1 as const, nonce: "AAAAAAAAAAAAAAAA", ct: Buffer.from(`ciphertext-${tag}-padding`).toString("base64") });

const rec = (over: Partial<PushRecord> & { id: string }): PushRecord => ({
  kind: 1,
  version: 1,
  baseVersion: 0,
  deleted: false,
  box: box(over.id.slice(0, 8)),
  clientUpdatedAt: new Date().toISOString(),
  ...over,
});

let prisma: PrismaClient;
let app: Express;

beforeAll(async () => {
  ({ prisma, app } = await setupTestApp());
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
});

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const push = (token: string, records: PushRecord[]) => request(app).post("/sync/push").set(auth(token)).send({ records });
const pull = (token: string, since = "0", limit?: number) =>
  request(app)
    .get("/sync/pull")
    .query({ since, ...(limit ? { limit } : {}) })
    .set(auth(token));

describe("push and pull", () => {
  it("accepts a new record and returns it on pull with a cursor", async () => {
    const { token } = await registerUser(app);
    const id = crypto.randomUUID();
    const res = await push(token, [rec({ id })]);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ accepted: [{ id, version: 1 }], conflicts: [] });

    const p1 = await pull(token);
    expect(p1.body.records).toHaveLength(1);
    expect(p1.body.records[0]).toMatchObject({ id, version: 1, kind: 1, deleted: false });
    expect(p1.body.hasMore).toBe(false);

    const p2 = await pull(token, p1.body.cursor);
    expect(p2.body).toEqual({ records: [], cursor: p1.body.cursor, hasMore: false });
  });

  it("accepts an update based on the current version and moves it to the end of the sequence", async () => {
    const { token } = await registerUser(app);
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    await push(token, [rec({ id: a }), rec({ id: b })]);
    const { cursor } = (await pull(token)).body;

    const res = await push(token, [rec({ id: a, version: 3, baseVersion: 1, box: box("edited") })]);
    expect(res.body.accepted).toEqual([{ id: a, version: 3 }]);

    const after = await pull(token, cursor);
    expect(after.body.records.map((r: RemoteRecord) => [r.id, r.version])).toEqual([[a, 3]]);
    expect(BigInt(after.body.cursor)).toBeGreaterThan(BigInt(cursor));
  });

  it("returns a conflict, and changes nothing, when the base version is stale", async () => {
    const { token } = await registerUser(app);
    const id = crypto.randomUUID();
    await push(token, [rec({ id })]);
    await push(token, [rec({ id, version: 2, baseVersion: 1, box: box("device-a") })]);

    // Device B still thinks the server is at version 1.
    const res = await push(token, [rec({ id, version: 2, baseVersion: 1, box: box("device-b") })]);
    expect(res.body.accepted).toEqual([]);
    expect(res.body.conflicts).toHaveLength(1);
    expect(res.body.conflicts[0].server).toMatchObject({ id, version: 2, box: box("device-a") });

    const row = await prisma.record.findFirstOrThrow({ where: { id } });
    expect(row.ct).toBe(box("device-a").ct);
  });

  it.each([
    ["the version doesn't increase", { version: 1, baseVersion: 1 }],
    ["the kind changes", { kind: 2, version: 2, baseVersion: 1 }],
  ])("returns a conflict when %s", async (_label, change) => {
    const { token } = await registerUser(app);
    const id = crypto.randomUUID();
    await push(token, [rec({ id })]);
    const res = await push(token, [rec({ id, ...change })]);
    expect(res.body.conflicts).toHaveLength(1);
  });

  it("handles a mixed batch: some accepted, some in conflict", async () => {
    const { token } = await registerUser(app);
    const [a, b, c] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await push(token, [rec({ id: a }), rec({ id: b })]);
    const res = await push(token, [
      rec({ id: a, version: 2, baseVersion: 1 }),
      rec({ id: b, version: 2, baseVersion: 0 }),
      rec({ id: c }),
    ]);
    expect(res.body.accepted.map((x: { id: string }) => x.id).sort()).toEqual([a, c].sort());
    expect(res.body.conflicts.map((x: { id: string }) => x.id)).toEqual([b]);
  });

  it("stores deletions as tombstones that sync like any change", async () => {
    const { token } = await registerUser(app);
    const id = crypto.randomUUID();
    await push(token, [rec({ id })]);
    await push(token, [rec({ id, version: 2, baseVersion: 1, deleted: true })]);
    const { records } = (await pull(token)).body;
    expect(records).toEqual([expect.objectContaining({ id, version: 2, deleted: true })]);
  });
});

describe("isolation between users", () => {
  it("never lets one user read or overwrite another user's records, even with the same id", async () => {
    const alice = await registerUser(app);
    const bob = await registerUser(app);
    const id = crypto.randomUUID();
    await push(alice.token, [rec({ id, box: box("alice") })]);

    // Bob pushes the same id: it becomes Bob's own record, Alice's is untouched.
    const res = await push(bob.token, [rec({ id, box: box("bob") })]);
    expect(res.body.accepted).toEqual([{ id, version: 1 }]);

    const alicePull = (await pull(alice.token)).body.records as RemoteRecord[];
    const bobPull = (await pull(bob.token)).body.records as RemoteRecord[];
    expect(alicePull.map((r) => r.box.ct)).toEqual([box("alice").ct]);
    expect(bobPull.map((r) => r.box.ct)).toEqual([box("bob").ct]);
  });

  it("requires a session", async () => {
    expect((await request(app).get("/sync/pull")).status).toBe(401);
    expect((await request(app).post("/sync/push").send({ records: [] })).status).toBe(401);
  });
});

describe("paging", () => {
  it("returns every record exactly once across pages, in sequence order", async () => {
    const { token } = await registerUser(app);
    const ids = Array.from({ length: 5 }, () => crypto.randomUUID());
    for (const id of ids) await push(token, [rec({ id })]);

    const seen: string[] = [];
    const hasMore: boolean[] = [];
    let cursor = "0";
    for (;;) {
      const res = await pull(token, cursor, 2);
      seen.push(...res.body.records.map((r: RemoteRecord) => r.id));
      hasMore.push(res.body.hasMore);
      cursor = res.body.cursor;
      if (!res.body.hasMore) break;
    }
    expect(seen).toEqual(ids);
    expect(hasMore).toEqual([true, true, false]);
  });
});

describe("validation", () => {
  it.each([
    ["an empty batch", []],
    ["duplicate ids in one batch", (() => { const id = crypto.randomUUID(); return [rec({ id }), rec({ id, version: 2 })]; })()],
    ["more than 200 records", Array.from({ length: 201 }, () => rec({ id: crypto.randomUUID() }))],
    ["a non-UUID id", [rec({ id: "not-a-uuid" })]],
    ["a bad nonce", [{ ...rec({ id: crypto.randomUUID() }), box: { v: 1, nonce: "short", ct: box("x").ct } }]],
  ])("rejects %s", async (_label, records) => {
    const { token } = await registerUser(app);
    const res = await push(token, records as PushRecord[]);
    expect(res.status).toBe(400);
  });

  it("rejects a malformed cursor", async () => {
    const { token } = await registerUser(app);
    expect((await pull(token, "-1")).status).toBe(400);
    expect((await pull(token, "abc")).status).toBe(400);
    expect((await pull(token, "0", 501)).status).toBe(400);
  });
});

describe("concurrency", () => {
  it("never lets an incremental puller skip a record while pushes run in parallel", async () => {
    // Hold each push open for a random moment before commit, so transactions overlap
    // and commit out of order. Without the per-user lock this test fails reliably.
    const slowApp = createApp(prisma, {
      ...testConfig,
      testHooks: { beforeSyncCommit: () => new Promise((r) => setTimeout(r, Math.random() * 40)) },
    });
    const { token } = await registerUser(slowApp);
    const push = (t: string, records: PushRecord[]) =>
      request(slowApp).post("/sync/push").set(auth(t)).send({ records });
    const pull = (t: string, since: string, limit: number) =>
      request(slowApp).get("/sync/pull").query({ since, limit }).set(auth(t));
    const N = 40;
    const ids = Array.from({ length: N }, () => crypto.randomUUID());

    let done = false;
    const seen = new Set<string>();
    let cursor = "0";
    const puller = (async () => {
      while (!done) {
        const res = await pull(token, cursor, 7);
        for (const r of res.body.records as RemoteRecord[]) seen.add(r.id);
        cursor = res.body.cursor;
      }
      // One last drain after the pushes finish.
      for (;;) {
        const res = await pull(token, cursor, 50);
        for (const r of res.body.records as RemoteRecord[]) seen.add(r.id);
        cursor = res.body.cursor;
        if (!res.body.hasMore) break;
      }
    })();

    // Pushes in parallel: each creates two records and updates one created earlier.
    await Promise.all(
      Array.from({ length: N / 2 }, (_, i) =>
        push(token, [rec({ id: ids[2 * i]! }), rec({ id: ids[2 * i + 1]! })]),
      ),
    );
    done = true;
    await puller;

    expect(seen.size).toBe(N);
  });
});
