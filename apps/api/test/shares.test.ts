import { decryptShare, encryptShare, generateShareKey } from "@femtech/crypto";
import type { PrismaClient } from "@femtech/db";
import { buildReport } from "@femtech/insights";
import { MAX_ACTIVE_SHARES, ReportData, type DayLog } from "@femtech/schemas";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { clientFamily, purgeExpiredShares } from "../src/shares/routes.ts";
import { registerUser, setupTestApp, testConfig, truncateAll } from "./helpers.ts";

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

const CANARY = "CANARY-report-note-77ab";
const logs: DayLog[] = [
  { date: "2026-09-01", flow: "heavy", symptoms: ["acne"], pain: 7, note: CANARY },
  { date: "2026-10-14", flow: "heavy", symptoms: ["excessHairGrowth"] },
  { date: "2026-11-25", flow: "medium", symptoms: [] },
];
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

/** What the web app does when the user taps "Create link". */
async function createShare(token: string, expiresInDays = 7) {
  const report = buildReport(logs, "2026-12-04", { includeNotes: true });
  const key = generateShareKey();
  const id = crypto.randomUUID();
  const box = await encryptShare(key, id, report);
  const res = await request(app).post("/shares").set(auth(token)).send({ id, box, expiresInDays });
  return { res, key, id, report };
}

describe("sharing a report", () => {
  it("lets a doctor with the link fetch and decrypt the report, and logs the view", async () => {
    const user = await registerUser(app);
    const { res, key, id, report } = await createShare(user.token);
    expect(res.status).toBe(201);
    expect(res.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // The doctor: no session, just the token (and the key from the link's fragment).
    const view = await request(app).get(`/public/shares/${res.body.token}`).set("User-Agent", CHROME_WIN);
    expect(view.status).toBe(200);
    expect(view.headers["cache-control"]).toBe("no-store");
    const decrypted = ReportData.parse(await decryptShare(key, view.body.id, view.body.box));
    expect(decrypted).toEqual(report);

    const log = await request(app).get(`/shares/${id}/access`).set(auth(user.token));
    expect(log.body).toEqual([{ accessedAt: expect.any(String), client: "Chrome on Windows", viewer: "Viewer 1" }]);
    const list = await request(app).get("/shares").set(auth(user.token));
    expect(list.body[0]).toMatchObject({ id, status: "active", views: 1 });
  });

  it("stores nothing readable: no report content and no link token in the database", async () => {
    const user = await registerUser(app);
    const { res } = await createShare(user.token);
    const dump = JSON.stringify(await prisma.$queryRawUnsafe(`SELECT row_to_json(g)::text AS t FROM "ShareGrant" g`));
    for (const plaintext of [CANARY, "excessHairGrowth", "acne", res.body.token]) expect(dump).not.toContain(plaintext);
  });

  it("can't be decrypted without the key from the link", async () => {
    const user = await registerUser(app);
    const { res } = await createShare(user.token);
    const view = await request(app).get(`/public/shares/${res.body.token}`);
    await expect(decryptShare(generateShareKey(), view.body.id, view.body.box)).rejects.toThrow();
  });

  it("counts distinct viewers without exposing anything about them", async () => {
    const user = await registerUser(app);
    const { res, id } = await createShare(user.token);
    for (const ip of ["10.1.1.1", "10.1.1.1", "10.2.2.2"]) {
      await request(app).get(`/public/shares/${res.body.token}`).set("X-Forwarded-For", ip);
    }
    const log = await request(app).get(`/shares/${id}/access`).set(auth(user.token));
    expect(log.body.map((e: { viewer: string }) => e.viewer).sort()).toEqual(["Viewer 1", "Viewer 1", "Viewer 2"]);
    expect(JSON.stringify(log.body)).not.toContain("10.1.1.1");
  });
});

describe("turning links off", () => {
  it("revoking stops the link and deletes the ciphertext at once", async () => {
    const user = await registerUser(app);
    const { res, id } = await createShare(user.token);
    expect((await request(app).delete(`/shares/${id}`).set(auth(user.token))).status).toBe(204);

    const view = await request(app).get(`/public/shares/${res.body.token}`);
    expect(view.status).toBe(410);
    expect(view.body.error.code).toBe("revoked");
    const row = await prisma.shareGrant.findUniqueOrThrow({ where: { id } });
    expect(row.ct).toBeNull();

    const list = await request(app).get("/shares").set(auth(user.token));
    expect(list.body[0].status).toBe("revoked");
  });

  it("expired links stop working, and the purge removes their ciphertext", async () => {
    const user = await registerUser(app);
    const { res, id } = await createShare(user.token, 1);
    await prisma.shareGrant.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const view = await request(app).get(`/public/shares/${res.body.token}`);
    expect(view.status).toBe(410);
    expect(view.body.error.code).toBe("expired");
    expect((await prisma.shareGrant.findUniqueOrThrow({ where: { id } })).ct).toBeNull();
  });

  it("purges every expired share and leaves active ones alone", async () => {
    const user = await registerUser(app);
    const a = await createShare(user.token);
    const b = await createShare(user.token);
    await prisma.shareGrant.update({ where: { id: a.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await purgeExpiredShares(prisma)).toBe(1);
    expect((await prisma.shareGrant.findUniqueOrThrow({ where: { id: a.id } })).ct).toBeNull();
    expect((await prisma.shareGrant.findUniqueOrThrow({ where: { id: b.id } })).ct).not.toBeNull();
  });

  it("returns 404 for a link that never existed", async () => {
    expect((await request(app).get(`/public/shares/${"A".repeat(43)}`)).status).toBe(404);
    expect((await request(app).get("/public/shares/short")).status).toBe(404);
  });
});

describe("ownership and limits", () => {
  it("doesn't let another user list, revoke or read the access log of your shares", async () => {
    const alice = await registerUser(app);
    const bob = await registerUser(app);
    const { id } = await createShare(alice.token);
    expect((await request(app).get("/shares").set(auth(bob.token))).body).toEqual([]);
    expect((await request(app).delete(`/shares/${id}`).set(auth(bob.token))).status).toBe(404);
    expect((await request(app).get(`/shares/${id}/access`).set(auth(bob.token))).status).toBe(404);
    expect((await prisma.shareGrant.findUniqueOrThrow({ where: { id } })).revokedAt).toBeNull();
  });

  it("requires a session for owner endpoints", async () => {
    expect((await request(app).get("/shares")).status).toBe(401);
    expect((await request(app).post("/shares").send({})).status).toBe(401);
  });

  it(`caps active links at ${MAX_ACTIVE_SHARES}`, async () => {
    const user = await registerUser(app);
    for (let i = 0; i < MAX_ACTIVE_SHARES; i++) expect((await createShare(user.token)).res.status).toBe(201);
    const over = await createShare(user.token);
    expect(over.res.status).toBe(409);
    expect(over.res.body.error.code).toBe("too_many_shares");
  });

  it.each([
    ["expiry over 30 days", { expiresInDays: 31 }],
    ["expiry under 1 day", { expiresInDays: 0 }],
    ["a non-UUID id", { id: "nope" }],
  ])("rejects %s", async (_label, change) => {
    const user = await registerUser(app);
    const box = await encryptShare(generateShareKey(), "x", { a: 1 });
    const res = await request(app)
      .post("/shares")
      .set(auth(user.token))
      .send({ id: crypto.randomUUID(), box, expiresInDays: 7, ...change });
    expect(res.status).toBe(400);
  });

  it("rate-limits the public endpoint per IP", async () => {
    const strict = createApp(prisma, { ...testConfig, rateLimit: { ...testConfig.rateLimit, publicSharePerIp: 3 } });
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await request(strict).get(`/public/shares/${"B".repeat(43)}`)).status);
    expect(codes).toEqual([404, 404, 404, 429]);
  });
});

describe("clientFamily", () => {
  it.each([
    [CHROME_WIN, "Chrome on Windows"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1", "Safari on iOS"],
    ["Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0", "Edge on Windows"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0", "Firefox on Linux"],
    [undefined, "Unknown browser on unknown OS"],
  ])("%s → %s", (ua, expected) => {
    expect(clientFamily(ua)).toBe(expected);
  });
});
