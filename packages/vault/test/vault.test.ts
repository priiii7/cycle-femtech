import "fake-indexeddb/auto";
import { createAccountKeys, fromBase64, type KdfParams } from "@femtech/crypto";
import type { DayLog } from "@femtech/schemas";
import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";
import { deleteLocalVault, RecordKind, Vault, vaultDbName, type StoredRecord } from "../src/index.ts";

const FAST: KdfParams = { algorithm: "argon2id", memoryKiB: 1024, iterations: 1, parallelism: 1 };

let userId: string;
let masterKey: CryptoKey;

beforeEach(async () => {
  userId = crypto.randomUUID();
  masterKey = (await createAccountKeys("test passphrase here", FAST)).masterKey;
});

const log = (date: string, extra: Partial<DayLog> = {}): DayLog => ({
  date,
  flow: "medium",
  symptoms: ["cramps"],
  pain: 5,
  ...extra,
});

/** Reads the raw IndexedDB rows, as anyone with access to the browser profile could. */
async function rawRows(): Promise<StoredRecord[]> {
  const db = new Dexie(vaultDbName(userId));
  db.version(1).stores({ records: "id, kind, dirty, updatedAt" });
  await db.open();
  const rows = await db.table<StoredRecord>("records").toArray();
  db.close();
  return rows;
}

describe("Vault", () => {
  it("saves a log and reads it back after reopening", async () => {
    const { vault } = await Vault.open(userId, masterKey);
    await vault.saveDayLog(log("2026-12-01", { note: "felt fine" }));
    vault.close();

    const { vault: again, unreadable } = await Vault.open(userId, masterKey);
    expect(unreadable).toEqual([]);
    expect(again.getDayLog("2026-12-01")).toEqual(log("2026-12-01", { note: "felt fine" }));
    again.close();
  });

  it("lists logs newest first", async () => {
    const { vault } = await Vault.open(userId, masterKey);
    for (const d of ["2026-11-28", "2026-12-02", "2026-11-30"]) await vault.saveDayLog(log(d));
    expect(vault.listDayLogs().map((l) => l.date)).toEqual(["2026-12-02", "2026-11-30", "2026-11-28"]);
    vault.close();
  });

  it("replaces the log for the same date, reusing the record and bumping its version", async () => {
    const { vault } = await Vault.open(userId, masterKey);
    await vault.saveDayLog(log("2026-12-01", { flow: "light" }));
    await vault.saveDayLog(log("2026-12-01", { flow: "heavy" }));
    expect(vault.listDayLogs()).toHaveLength(1);
    vault.close();

    const rows = await rawRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.version).toBe(2);
    expect(rows[0]!.dirty).toBe(1);
  });

  it("deletes with a tombstone that survives reopening", async () => {
    const { vault } = await Vault.open(userId, masterKey);
    await vault.saveDayLog(log("2026-12-01"));
    expect(await vault.deleteDayLog("2026-12-01")).toBe(true);
    expect(await vault.deleteDayLog("2026-12-01")).toBe(false);
    vault.close();

    const rows = await rawRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!).toMatchObject({ deleted: 1, version: 2, dirty: 1 });

    const { vault: again } = await Vault.open(userId, masterKey);
    expect(again.listDayLogs()).toEqual([]);
    again.close();
  });

  it("rejects an invalid log without writing anything", async () => {
    const { vault } = await Vault.open(userId, masterKey);
    await expect(vault.saveDayLog({ ...log("2026-12-01"), pain: 11 })).rejects.toThrow();
    await expect(vault.saveDayLog({ ...log("12/01/2026") })).rejects.toThrow();
    vault.close();
    expect(await rawRows()).toEqual([]);
  });

  it("stores nothing readable: no dates, symptoms or notes in IndexedDB", async () => {
    const marker = "CANARY-note-91f2";
    const { vault } = await Vault.open(userId, masterKey);
    await vault.saveDayLog(log("2026-12-01", { symptoms: ["acne", "excessHairGrowth"], note: marker }));
    vault.close();

    const raw = JSON.stringify(await rawRows());
    for (const plaintext of [marker, "2026-12-01", "acne", "excessHairGrowth", "medium", "cramps"]) {
      expect(raw).not.toContain(plaintext);
    }
    const row = (await rawRows())[0]!;
    expect(new TextDecoder().decode(fromBase64(row.box.ct))).not.toContain(marker);
    expect(row.kind).toBe(RecordKind.DayLog);
  });

  it("can't be opened with another user's key, and reports the records as unreadable", async () => {
    const { vault } = await Vault.open(userId, masterKey);
    await vault.saveDayLog(log("2026-12-01"));
    vault.close();

    const otherKey = (await createAccountKeys("someone else entirely", FAST)).masterKey;
    const { vault: wrong, unreadable } = await Vault.open(userId, otherKey);
    expect(wrong.listDayLogs()).toEqual([]);
    expect(unreadable).toHaveLength(1);
    wrong.close();
  });

  it("detects a record swapped to another ID on disk", async () => {
    const { vault } = await Vault.open(userId, masterKey);
    await vault.saveDayLog(log("2026-12-01"));
    vault.close();

    const db = new Dexie(vaultDbName(userId));
    db.version(1).stores({ records: "id, kind, dirty, updatedAt" });
    const [row] = await db.table<StoredRecord>("records").toArray();
    await db.table("records").put({ ...row!, id: "moved-id" });
    db.close();

    const { unreadable } = await Vault.open(userId, masterKey);
    expect(unreadable).toEqual(["moved-id"]);
  });

  it("exports decrypted data and can wipe the device copy", async () => {
    const { vault } = await Vault.open(userId, masterKey);
    await vault.saveDayLog(log("2026-12-01"));
    expect(vault.exportAll().dayLogs).toEqual([log("2026-12-01")]);
    vault.close();

    await deleteLocalVault(userId);
    expect(await rawRows()).toEqual([]);
  });
});
