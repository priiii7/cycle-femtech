/**
 * Multi-device sync, end to end: each simulated device has its own IndexedDB and
 * syncs through the real API and Postgres. "Offline" just means not calling sync().
 */
import type { PrismaClient } from "@femtech/db";
import type { DayLog } from "@femtech/schemas";
import { Vault, type SyncTransport } from "@femtech/vault";
import type { Express } from "express";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { registerUser, setupTestApp, truncateAll } from "./helpers.ts";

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
  // Control the clock (Date only) so last-writer-wins cases are deterministic.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T09:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

type User = Awaited<ReturnType<typeof registerUser>>;

function transportFor(token: string): SyncTransport {
  return {
    async push(records) {
      const res = await request(app).post("/sync/push").set("Authorization", `Bearer ${token}`).send({ records });
      if (res.status !== 200) throw new Error(`push ${res.status}`);
      return res.body;
    },
    async pull(since, limit) {
      const res = await request(app).get("/sync/pull").query({ since, limit }).set("Authorization", `Bearer ${token}`);
      if (res.status !== 200) throw new Error(`pull ${res.status}`);
      return res.body;
    },
  };
}

async function device(user: User) {
  const { vault } = await Vault.open(user.userId, user.masterKey, {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
    dbName: `device-${crypto.randomUUID()}`,
  });
  const transport = transportFor(user.token);
  return { vault, sync: () => vault.sync(transport) };
}

const log = (date: string, extra: Partial<DayLog> = {}): DayLog => ({ date, flow: "medium", symptoms: [], ...extra });
const tick = (minutes = 1) => vi.setSystemTime(Date.now() + minutes * 60_000);

describe("two devices, one user", () => {
  it("copies everything to a fresh device", async () => {
    const user = await registerUser(app);
    const phone = await device(user);
    for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) await phone.vault.saveDayLog(log(d));
    expect((await phone.sync()).pushed).toBe(3);

    const laptop = await device(user);
    const report = await laptop.sync();
    expect(report.pulled).toBe(3);
    expect(laptop.vault.listDayLogs()).toEqual(phone.vault.listDayLogs());
  });

  it("carries edits and deletions back and forth", async () => {
    const user = await registerUser(app);
    const [phone, laptop] = [await device(user), await device(user)];
    await phone.vault.saveDayLog(log("2026-12-01"));
    await phone.vault.saveDayLog(log("2026-12-02"));
    await phone.sync();
    await laptop.sync();

    tick();
    await laptop.vault.saveDayLog(log("2026-12-01", { flow: "heavy", pain: 6 }));
    await laptop.vault.deleteDayLog("2026-12-02");
    await laptop.sync();
    await phone.sync();

    expect(phone.vault.listDayLogs()).toEqual([log("2026-12-01", { flow: "heavy", pain: 6 })]);
    expect(await phone.vault.pendingCount()).toBe(0);
  });

  it("merges offline edits to different fields of the same day", async () => {
    const user = await registerUser(app);
    const [phone, laptop] = [await device(user), await device(user)];
    await phone.vault.saveDayLog(log("2026-12-01", { symptoms: ["cramps"] }));
    await phone.sync();
    await laptop.sync();

    // Both offline. Phone records pain and acne; laptop adds a note and bloating.
    tick();
    await phone.vault.saveDayLog(log("2026-12-01", { symptoms: ["cramps", "acne"], pain: 7 }));
    tick();
    await laptop.vault.saveDayLog(log("2026-12-01", { symptoms: ["cramps", "bloating"], note: "rested" }));

    await phone.sync();
    const report = await laptop.sync(); // laptop's push conflicts, merges, pushes again
    expect(report.merged).toBeGreaterThanOrEqual(1);
    await phone.sync();

    const expected = log("2026-12-01", { symptoms: ["acne", "bloating", "cramps"], pain: 7, note: "rested" });
    expect(laptop.vault.getDayLog("2026-12-01")).toEqual(expected);
    expect(phone.vault.getDayLog("2026-12-01")).toEqual(expected);
  });

  it("lets the later edit win when both devices change the same field", async () => {
    const user = await registerUser(app);
    const [phone, laptop] = [await device(user), await device(user)];
    await phone.vault.saveDayLog(log("2026-12-01"));
    await phone.sync();
    await laptop.sync();

    tick();
    await laptop.vault.saveDayLog(log("2026-12-01", { flow: "light" })); // earlier
    tick();
    await phone.vault.saveDayLog(log("2026-12-01", { flow: "heavy" })); // later

    await laptop.sync(); // laptop's earlier edit reaches the server first...
    await phone.sync(); // ...but the phone's later edit still wins the merge
    await laptop.sync();

    expect(phone.vault.getDayLog("2026-12-01")!.flow).toBe("heavy");
    expect(laptop.vault.getDayLog("2026-12-01")!.flow).toBe("heavy");
  });

  it("settles on one entry when both devices logged the same date offline", async () => {
    const user = await registerUser(app);
    const [phone, laptop] = [await device(user), await device(user)];

    await phone.vault.saveDayLog(log("2026-12-01", { flow: "heavy", symptoms: ["acne"], pain: 5 }));
    tick();
    await laptop.vault.saveDayLog(log("2026-12-01", { flow: "heavy", symptoms: ["cramps"], note: "home" }));

    await phone.sync();
    await laptop.sync();
    await phone.sync();

    const expected = log("2026-12-01", { flow: "heavy", symptoms: ["acne", "cramps"], pain: 5, note: "home" });
    for (const d of [phone, laptop]) {
      expect(d.vault.listDayLogs()).toEqual([expected]);
      expect(await d.vault.pendingCount()).toBe(0);
    }
    // One live record on the server, one tombstone.
    const rows = await prisma.record.findMany({ where: { userId: user.userId } });
    expect(rows.map((r) => r.deleted).sort()).toEqual([false, true]);
  });

  it("converges when three devices edit while offline and sync in any order", async () => {
    const user = await registerUser(app);
    const devices = [await device(user), await device(user), await device(user)];
    await devices[0]!.vault.saveDayLog(log("2026-12-01"));
    for (const d of devices) await d.sync();

    tick();
    await devices[0]!.vault.saveDayLog(log("2026-12-01", { pain: 3 }));
    tick();
    await devices[1]!.vault.saveDayLog(log("2026-12-01", { symptoms: ["headache"] }));
    tick();
    await devices[2]!.vault.saveDayLog(log("2026-12-01", { note: "late shift" }));
    await devices[2]!.vault.saveDayLog(log("2026-12-02", { flow: "light" }));

    for (const i of [2, 0, 1, 2, 0, 1]) await devices[i]!.sync();

    const expected = [
      log("2026-12-02", { flow: "light" }),
      log("2026-12-01", { pain: 3, symptoms: ["headache"], note: "late shift" }),
    ];
    for (const d of devices) expect(d.vault.listDayLogs()).toEqual(expected);
  });

  it("keeps a save made while a sync is in flight", async () => {
    const user = await registerUser(app);
    const phone = await device(user);
    await phone.vault.saveDayLog(log("2026-12-01"));
    const syncing = phone.sync();
    const saving = phone.vault.saveDayLog(log("2026-12-02"));
    await Promise.all([syncing, saving]);
    await phone.sync();

    const laptop = await device(user);
    await laptop.sync();
    expect(laptop.vault.listDayLogs().map((l) => l.date)).toEqual(["2026-12-02", "2026-12-01"]);
  });
});

describe("a malicious or broken server", () => {
  async function setup() {
    const user = await registerUser(app);
    const [phone, laptop] = [await device(user), await device(user)];
    await phone.vault.saveDayLog(log("2026-12-01", { note: "original" }));
    await phone.sync();
    return { user, phone, laptop };
  }

  it("is caught when it alters ciphertext", async () => {
    const { laptop } = await setup();
    const row = await prisma.record.findFirstOrThrow();
    const flipped = Buffer.from(row.ct, "base64");
    flipped[0]! ^= 1;
    await prisma.record.update({
      where: { userId_id: { userId: row.userId, id: row.id } },
      data: { ct: flipped.toString("base64") },
    });

    const report = await laptop.sync();
    expect(report.rejected).toEqual([row.id]);
    expect(laptop.vault.listDayLogs()).toEqual([]);
  });

  it("is caught when it lies about the version (a replay of an old copy)", async () => {
    const { phone, laptop } = await setup();
    const v1 = await prisma.record.findFirstOrThrow();
    tick();
    await phone.vault.saveDayLog(log("2026-12-01", { note: "edited" }));
    await phone.sync();

    // Server puts back the v1 ciphertext but labels it with the current version.
    await prisma.record.update({
      where: { userId_id: { userId: v1.userId, id: v1.id } },
      data: { ct: v1.ct, nonce: v1.nonce },
    });
    const report = await laptop.sync();
    expect(report.rejected).toEqual([v1.id]);
  });

  it("is caught when it serves one user's record to another", async () => {
    const { user } = await setup();
    const mallory = await registerUser(app);
    const stolen = await prisma.record.findFirstOrThrow({ where: { userId: user.userId } });
    await prisma.record.create({ data: { ...stolen, userId: mallory.userId, seq: undefined } });

    // Even if the server hands Alice's ciphertext to Mallory's account, it's bound to Alice's user id.
    const malloryDevice = await device(mallory);
    const report = await malloryDevice.sync();
    expect(report.rejected).toEqual([stolen.id]);
  });
});

describe("what the server stores", () => {
  it("holds no plaintext from synced logs", async () => {
    const user = await registerUser(app);
    const phone = await device(user);
    const marker = "CANARY-sync-3e8a";
    await phone.vault.saveDayLog(log("2026-12-01", { symptoms: ["excessHairGrowth"], note: marker }));
    await phone.sync();

    const dump = JSON.stringify(
      await prisma.$queryRawUnsafe(`SELECT row_to_json(r)::text AS t FROM "Record" r`),
    );
    for (const plaintext of [marker, "2026-12-01", "excessHairGrowth", "medium"]) {
      expect(dump).not.toContain(plaintext);
    }
  });
});
