"use client";

import type { Vault } from "@femtech/vault";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, syncTransport } from "./api";
import type { Messages } from "./i18n";

export type SyncStatus =
  | { kind: "idle"; lastSyncedAt: number | null; pending: number }
  | { kind: "syncing"; lastSyncedAt: number | null; pending: number }
  | { kind: "offline"; lastSyncedAt: number | null; pending: number }
  | { kind: "error"; lastSyncedAt: number | null; pending: number; message: string };

export interface SyncState {
  status: SyncStatus;
  /** Records the server sent that failed to decrypt, across this session. */
  rejected: number;
  syncNow: () => void;
}

const AFTER_SAVE_MS = 1_500;
const PERIODIC_MS = 60_000;

/**
 * Runs sync for an unlocked vault: on unlock, shortly after each local change, when
 * the network comes back, when the tab becomes visible, and every minute.
 * Calls `onUnauthorized` if the session has expired.
 */
export function useSync(vault: Vault | null, token: string | null, onUnauthorized: () => void): SyncState {
  const [status, setStatus] = useState<SyncStatus>({ kind: "idle", lastSyncedAt: null, pending: 0 });
  const [rejected, setRejected] = useState(0);
  const running = useRef(false);
  const again = useRef(false);
  const lastSyncedAt = useRef<number | null>(null);

  const run = useCallback(async () => {
    if (!vault || !token) return;
    if (running.current) {
      again.current = true; // coalesce: one more pass after this one
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        setStatus({ kind: "syncing", lastSyncedAt: lastSyncedAt.current, pending: await vault.pendingCount() });
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setStatus({ kind: "offline", lastSyncedAt: lastSyncedAt.current, pending: await vault.pendingCount() });
          return;
        }
        try {
          const report = await vault.sync(syncTransport(token));
          if (report.rejected.length) setRejected((n) => n + report.rejected.length);
          lastSyncedAt.current = Date.now();
          setStatus({ kind: "idle", lastSyncedAt: lastSyncedAt.current, pending: await vault.pendingCount() });
        } catch (e) {
          const pending = await vault.pendingCount();
          if (e instanceof ApiError && e.status === 401) {
            onUnauthorized();
            return;
          }
          if (e instanceof ApiError && e.code === "network") {
            setStatus({ kind: "offline", lastSyncedAt: lastSyncedAt.current, pending });
          } else {
            setStatus({
              kind: "error",
              lastSyncedAt: lastSyncedAt.current,
              pending,
              message: e instanceof ApiError ? e.message : "Sync failed",
            });
          }
          return;
        }
      } while (again.current);
    } finally {
      running.current = false;
    }
  }, [vault, token, onUnauthorized]);

  useEffect(() => {
    if (!vault || !token) return;
    void run();

    let debounce: number | undefined;
    const unsubscribe = vault.subscribe(() => {
      // Only local changes leave pending records; the emit at the end of a sync doesn't re-trigger.
      void vault.pendingCount().then((n) => {
        setStatus((s) => ({ ...s, pending: n }));
        if (n > 0) {
          window.clearTimeout(debounce);
          debounce = window.setTimeout(() => void run(), AFTER_SAVE_MS);
        }
      });
    });
    const onOnline = () => void run();
    const onOffline = () => setStatus((s) => ({ ...s, kind: "offline" }) as SyncStatus);
    const onVisible = () => document.visibilityState === "visible" && void run();
    const interval = window.setInterval(() => void run(), PERIODIC_MS);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      unsubscribe();
      window.clearTimeout(debounce);
      window.clearInterval(interval);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [vault, token, run]);

  return { status, rejected, syncNow: () => void run() };
}

export function describeSync(s: SyncStatus, t: Messages, now = Date.now()): string {
  const waiting = s.pending > 0 ? t.sync.waiting(s.pending) : "";
  switch (s.kind) {
    case "syncing":
      return t.sync.syncing;
    case "offline":
      return t.sync.offline(waiting);
    case "error":
      return t.sync.failed(waiting);
    case "idle":
      if (s.pending > 0) return t.sync.savedLocally(waiting);
      if (!s.lastSyncedAt) return t.sync.notYet;
      return t.sync.synced(ago(now - s.lastSyncedAt, t));
  }
}

function ago(ms: number, t: Messages): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return t.sync.justNow;
  if (min < 60) return t.sync.minAgo(min);
  return t.sync.hoursAgo(Math.floor(min / 60));
}
