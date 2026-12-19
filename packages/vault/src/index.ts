import { decryptRecord, encryptRecord, type RecordContext, type SealedBox } from "@femtech/crypto";
import { DayLog, MAX_PUSH_BATCH, type PullResponse, type PushRecord, type PushResponse, type RemoteRecord } from "@femtech/schemas";
import Dexie, { type Table } from "dexie";
import { mergeDayLog, same } from "./merge.ts";

export { mergeDayLog, type Side } from "./merge.ts";

/**
 * Opaque record kinds. Stored in plaintext (sync needs it), so they are bare numbers,
 * not names like "period".
 */
export const RecordKind = { DayLog: 1, Label: 900 } as const;

/** One row in IndexedDB. Everything about the user's health is inside the boxes. */
export interface StoredRecord {
  id: string;
  kind: number;
  version: number;
  /** Epoch ms of the last local change (client clock). */
  updatedAt: number;
  deleted: 0 | 1;
  /** 1 = changed locally and not yet accepted by the server. */
  dirty: 0 | 1;
  box: SealedBox;
  /** The last server copy this device saw: the base for three-way merges. 0 = never synced. */
  serverVersion: number;
  serverBox?: SealedBox;
  serverDeleted?: boolean;
}

interface MetaRow {
  key: string;
  value: string;
}

export interface VaultOptions {
  /** Inject an IndexedDB implementation (tests use one per simulated device). */
  indexedDB?: IDBFactory;
  IDBKeyRange?: typeof IDBKeyRange;
  /** Override the database name (tests use this to run two "devices" in one process). */
  dbName?: string;
}

class VaultDb extends Dexie {
  records!: Table<StoredRecord, string>;
  meta!: Table<MetaRow, string>;

  constructor(name: string, opts: VaultOptions) {
    super(name, opts.indexedDB ? { indexedDB: opts.indexedDB, IDBKeyRange: opts.IDBKeyRange } : undefined);
    this.version(1).stores({ records: "id, kind, dirty, updatedAt" });
    // v2: sync state. Existing records have never been synced.
    this.version(2)
      .stores({ records: "id, kind, dirty, updatedAt", meta: "key" })
      .upgrade((tx) =>
        tx
          .table("records")
          .toCollection()
          .modify((r: StoredRecord) => {
            r.serverVersion ??= 0;
          }),
      );
  }
}

export function vaultDbName(userId: string): string {
  return `femtech-vault-${userId}`;
}

export interface OpenResult {
  vault: Vault;
  /** Records that failed to decrypt (tampered or corrupt). They are left untouched. */
  unreadable: string[];
}

/** How the vault talks to the server. The web app implements this with fetch. */
export interface SyncTransport {
  push(records: PushRecord[]): Promise<PushResponse>;
  pull(since: string, limit: number): Promise<PullResponse>;
}

export interface SyncReport {
  pushed: number;
  pulled: number;
  /** Conflicts merged on this device (including duplicate dates from offline devices). */
  merged: number;
  /** Records the server sent that failed to decrypt: a sign of tampering. Not applied. */
  rejected: string[];
}

const CURSOR_KEY = "pullCursor";
const PULL_PAGE = 200;
const MAX_ROUNDS = 5;

type Value = DayLog | null;

/**
 * Encrypted store for one user's data on this device, with sync.
 *
 * On open it decrypts every record into memory once. A year of daily logs is a few
 * hundred small records, so this is cheap, and it means no plaintext index (like the
 * date of a log) ever has to be written to disk.
 *
 * All writes, local or from sync, go through one queue, so a save made while a sync
 * is in flight can never be overwritten by it.
 */
export class Vault {
  private byDate = new Map<string, { record: StoredRecord; log: DayLog }>();
  private unreadableIds: string[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();

  private constructor(
    private readonly db: VaultDb,
    private readonly userId: string,
    private readonly masterKey: CryptoKey,
  ) {}

  static async open(userId: string, masterKey: CryptoKey, opts: VaultOptions = {}): Promise<OpenResult> {
    const db = new VaultDb(opts.dbName ?? vaultDbName(userId), opts);
    await db.open();
    const vault = new Vault(db, userId, masterKey);
    await vault.reindex();
    return { vault, unreadable: [...vault.unreadableIds] };
  }

  // ---------- reading ----------

  /** All logs, newest date first. */
  listDayLogs(): DayLog[] {
    return [...this.byDate.values()].map((v) => v.log).sort((a, b) => b.date.localeCompare(a.date));
  }

  getDayLog(date: string): DayLog | undefined {
    return this.byDate.get(date)?.log;
  }

  get unreadable(): readonly string[] {
    return this.unreadableIds;
  }

  /** Number of local changes not yet on the server. */
  async pendingCount(): Promise<number> {
    return this.db.records.where("dirty").equals(1).count();
  }

  /** Called after any change, local or synced. Returns an unsubscribe function. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ---------- local writes ----------

  /** Creates or replaces the log for `log.date`. */
  saveDayLog(input: DayLog): Promise<DayLog> {
    return this.exclusive(async () => {
      const log = DayLog.parse(input);
      const existing = this.byDate.get(log.date)?.record;
      const record = await this.localChange(existing, log);
      await this.db.records.put(record);
      this.byDate.set(log.date, { record, log });
      this.emit();
      return log;
    });
  }

  /** Deletes a log, leaving an encrypted tombstone so the deletion syncs. */
  deleteDayLog(date: string): Promise<boolean> {
    return this.exclusive(async () => {
      const existing = this.byDate.get(date)?.record;
      if (!existing) return false;
      await this.db.records.put(await this.localChange(existing, null));
      this.byDate.delete(date);
      this.emit();
      return true;
    });
  }

  /**
   * Encrypts a small value that belongs to something outside the vault (e.g. the
   * label of a share link) with the master key, bound to that thing's id.
   */
  sealLabel(id: string, text: string): Promise<SealedBox> {
    return encryptRecord(this.masterKey, this.ctx(id, RecordKind.Label, 0), text);
  }

  async openLabel(id: string, box: SealedBox): Promise<string | null> {
    try {
      const v = await decryptRecord<unknown>(this.masterKey, this.ctx(id, RecordKind.Label, 0), box);
      return typeof v === "string" ? v : null;
    } catch {
      return null;
    }
  }

  /** Decrypted copy of everything, for the "export my data" feature. */
  exportAll(): { exportedAt: string; dayLogs: DayLog[] } {
    return { exportedAt: new Date().toISOString(), dayLogs: this.listDayLogs() };
  }

  close(): void {
    this.byDate.clear();
    this.listeners.clear();
    this.db.close();
  }

  // ---------- sync ----------

  /**
   * Push local changes, pull remote ones, merge conflicts, repeat until settled.
   * Throws if the transport fails; whatever was applied before the failure is kept,
   * and the next sync continues from there.
   */
  sync(transport: SyncTransport): Promise<SyncReport> {
    return this.exclusive(async () => {
      const report: SyncReport = { pushed: 0, pulled: 0, merged: 0, rejected: [] };
      try {
        for (let round = 0; round < MAX_ROUNDS; round++) {
          await this.pushAll(transport, report);
          await this.pullAll(transport, report);
          await this.reindex();
          report.merged += await this.mergeDuplicateDates();
          if ((await this.pendingCount()) === 0) break;
        }
      } finally {
        await this.reindex();
        this.emit();
      }
      return report;
    });
  }

  private async pushAll(transport: SyncTransport, report: SyncReport): Promise<void> {
    const dirty = await this.db.records.where("dirty").equals(1).toArray();
    for (let i = 0; i < dirty.length; i += MAX_PUSH_BATCH) {
      const batch = dirty.slice(i, i + MAX_PUSH_BATCH);
      const res = await transport.push(
        batch.map((r) => ({
          id: r.id,
          kind: r.kind,
          version: r.version,
          baseVersion: r.serverVersion,
          deleted: r.deleted === 1,
          box: r.box,
          clientUpdatedAt: new Date(r.updatedAt).toISOString(),
        })),
      );
      const sent = new Map(batch.map((r) => [r.id, r]));
      const updates: StoredRecord[] = [];
      for (const { id, version } of res.accepted) {
        const r = sent.get(id);
        if (!r || r.version !== version) continue;
        updates.push({ ...r, dirty: 0, serverVersion: r.version, serverBox: r.box, serverDeleted: r.deleted === 1 });
        report.pushed++;
      }
      for (const { id, server } of res.conflicts) {
        const r = sent.get(id);
        if (!r) continue;
        const rebased = await this.rebase(r, server, report);
        if (rebased) {
          updates.push(rebased);
          report.merged++;
        }
      }
      await this.db.records.bulkPut(updates);
    }
  }

  private async pullAll(transport: SyncTransport, report: SyncReport): Promise<void> {
    let since = (await this.db.meta.get(CURSOR_KEY))?.value ?? "0";
    for (;;) {
      const page = await transport.pull(since, PULL_PAGE);
      const local = new Map(
        (await this.db.records.bulkGet(page.records.map((r) => r.id))).filter(Boolean).map((r) => [r!.id, r!]),
      );
      const updates: StoredRecord[] = [];
      for (const remote of page.records) {
        const next = await this.applyRemote(local.get(remote.id), remote, report);
        if (next) updates.push(next);
      }
      // Records and cursor move together, so a crash can't skip a page.
      await this.db.transaction("rw", this.db.records, this.db.meta, async () => {
        await this.db.records.bulkPut(updates);
        await this.db.meta.put({ key: CURSOR_KEY, value: page.cursor });
      });
      since = page.cursor;
      if (!page.hasMore) break;
    }
  }

  /** What to store for a record the server sent, or null to leave the local copy alone. */
  private async applyRemote(
    local: StoredRecord | undefined,
    remote: RemoteRecord,
    report: SyncReport,
  ): Promise<StoredRecord | null> {
    if (local && remote.version <= local.serverVersion) return null; // already seen (often our own push echoing back)
    if (local?.dirty) {
      const rebased = await this.rebase(local, remote, report);
      if (rebased) report.merged++;
      return rebased;
    }
    if (local && remote.version <= local.version) return null;
    try {
      await this.decode(remote.id, remote.kind, remote.version, remote.box, remote.deleted);
    } catch {
      report.rejected.push(remote.id);
      return null;
    }
    report.pulled++;
    return fromRemote(remote);
  }

  /**
   * Merges a local change with a newer server copy. The result is based on the server
   * version, so the next push is accepted. Returns null if the server copy fails to
   * decrypt (tampering): the local change is kept as is.
   */
  private async rebase(local: StoredRecord, remote: RemoteRecord, report: SyncReport): Promise<StoredRecord | null> {
    let remoteValue: Value;
    try {
      remoteValue = await this.decode(remote.id, remote.kind, remote.version, remote.box, remote.deleted);
    } catch {
      report.rejected.push(remote.id);
      return null;
    }
    const localValue = await this.decode(local.id, local.kind, local.version, local.box, local.deleted === 1);
    const baseValue =
      local.serverVersion > 0 && local.serverBox
        ? await this.decode(local.id, local.kind, local.serverVersion, local.serverBox, !!local.serverDeleted)
        : undefined;

    const merged = mergeDayLog(
      baseValue,
      { value: localValue, at: local.updatedAt },
      { value: remoteValue, at: Date.parse(remote.clientUpdatedAt) },
    );
    if (same(merged, remoteValue)) return fromRemote(remote);

    const version = Math.max(local.version, remote.version) + 1;
    return {
      id: local.id,
      kind: local.kind,
      version,
      updatedAt: Math.max(local.updatedAt, Date.parse(remote.clientUpdatedAt)),
      deleted: merged === null ? 1 : 0,
      dirty: 1,
      box: await encryptRecord(this.masterKey, this.ctx(local.id, local.kind, version), merged),
      serverVersion: remote.version,
      serverBox: remote.box,
      serverDeleted: remote.deleted,
    };
  }

  /**
   * Two devices that each logged the same date offline create two records for it.
   * Both devices settle on the same outcome: the record with the smaller id keeps the
   * merged log, the other becomes a tombstone.
   */
  private async mergeDuplicateDates(): Promise<number> {
    const live = await this.db.records.where("kind").equals(RecordKind.DayLog).filter((r) => r.deleted === 0).toArray();
    const groups = new Map<string, { record: StoredRecord; log: DayLog }[]>();
    for (const record of live) {
      try {
        const log = (await this.decode(record.id, record.kind, record.version, record.box, false))!;
        groups.set(log.date, [...(groups.get(log.date) ?? []), { record, log }]);
      } catch {
        // unreadable records are reported elsewhere
      }
    }
    let count = 0;
    for (const entries of groups.values()) {
      if (entries.length < 2) continue;
      entries.sort((a, b) => (a.record.id < b.record.id ? -1 : 1));
      let merged: Value = entries[0]!.log;
      let at = entries[0]!.record.updatedAt;
      for (const e of entries.slice(1)) {
        merged = mergeDayLog(undefined, { value: merged, at }, { value: e.log, at: e.record.updatedAt });
        at = Math.max(at, e.record.updatedAt);
      }
      const updates = [await this.localChange(entries[0]!.record, merged, false)];
      for (const e of entries.slice(1)) updates.push(await this.localChange(e.record, null, false));
      await this.db.records.bulkPut(updates);
      count++;
    }
    return count;
  }

  // ---------- internals ----------

  private ctx(id: string, kind: number, version: number): RecordContext {
    return { userId: this.userId, recordId: id, version, kind };
  }

  private async decode(id: string, kind: number, version: number, box: SealedBox, deleted: boolean): Promise<Value> {
    const raw = await decryptRecord<unknown>(this.masterKey, this.ctx(id, kind, version), box);
    if (deleted) {
      if (raw !== null) throw new Error("tombstone with content");
      return null;
    }
    return DayLog.parse(raw);
  }

  /** A new local version of a record (or a brand-new record) holding `value`. */
  private async localChange(existing: StoredRecord | undefined, value: Value, bumpTime = true): Promise<StoredRecord> {
    const id = existing?.id ?? crypto.randomUUID();
    const kind = RecordKind.DayLog;
    const version = (existing?.version ?? 0) + 1;
    return {
      id,
      kind,
      version,
      updatedAt: bumpTime ? Date.now() : (existing?.updatedAt ?? Date.now()),
      deleted: value === null ? 1 : 0,
      dirty: 1,
      box: await encryptRecord(this.masterKey, this.ctx(id, kind, version), value),
      serverVersion: existing?.serverVersion ?? 0,
      serverBox: existing?.serverBox,
      serverDeleted: existing?.serverDeleted,
    };
  }

  private async reindex(): Promise<void> {
    const byDate = new Map<string, { record: StoredRecord; log: DayLog }>();
    const unreadable: string[] = [];
    const rows = await this.db.records.where("kind").equals(RecordKind.DayLog).toArray();
    for (const record of rows) {
      if (record.deleted) continue;
      try {
        const log = (await this.decode(record.id, record.kind, record.version, record.box, false))!;
        const existing = byDate.get(log.date);
        // Duplicates only exist briefly during sync; show the smaller id, which is the one that survives.
        if (!existing || record.id < existing.record.id) byDate.set(log.date, { record, log });
      } catch {
        unreadable.push(record.id);
      }
    }
    this.byDate = byDate;
    this.unreadableIds = unreadable;
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}

function fromRemote(r: RemoteRecord): StoredRecord {
  return {
    id: r.id,
    kind: r.kind,
    version: r.version,
    updatedAt: Date.parse(r.clientUpdatedAt),
    deleted: r.deleted ? 1 : 0,
    dirty: 0,
    box: r.box,
    serverVersion: r.version,
    serverBox: r.box,
    serverDeleted: r.deleted,
  };
}

/** Removes this user's local data from the device. */
export async function deleteLocalVault(userId: string): Promise<void> {
  await Dexie.delete(vaultDbName(userId));
}
