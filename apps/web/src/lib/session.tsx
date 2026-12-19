"use client";

import {
  createAccountKeys,
  derivePassphraseKeys,
  fromBase64,
  rewrapForNewPassphrase,
  unlockWithPassphrase,
} from "@femtech/crypto";
import { KeyEnvelope, type SessionResponse } from "@femtech/schemas";
import { deleteLocalVault, Vault } from "@femtech/vault";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "./api";
import type { Messages } from "./i18n";
import { useSync, type SyncState } from "./sync";

const EN_ERRORS = {
  errors: {
    wrongPassphrase: "That passphrase doesn't unlock this account.",
    invalidCredentials: "Email or passphrase is incorrect",
    network: "Can't reach the server. Check your connection and try again.",
    emailTaken: "An account with this email already exists",
    rateLimited: "Too many attempts. Try again later.",
    generic: "Something went wrong. Please try again.",
  },
} as Messages;

/**
 * What survives a page reload: the session token and the key envelope. The envelope
 * is ciphertext; without the passphrase it unlocks nothing. The master key itself
 * lives only in memory, so every reload starts locked.
 */
interface StoredSession {
  token: string;
  expiresAt: string;
  user: { id: string; email: string };
  envelope: KeyEnvelope;
}

export type SessionState =
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "locked"; session: StoredSession }
  | { status: "unlocked"; session: StoredSession; vault: Vault; unreadable: number };

interface SessionApi {
  state: SessionState;
  sync: SyncState;
  /** Returns the recovery code, which the UI must show exactly once. */
  signup(email: string, passphrase: string): Promise<string>;
  login(email: string, passphrase: string): Promise<void>;
  unlock(passphrase: string): Promise<void>;
  lock(): void;
  logout(): Promise<void>;
  /** Re-wraps the master key under a new passphrase; signs out other devices. */
  changePassphrase(current: string, next: string): Promise<void>;
  /** Deletes the account on the server and this device's local data. */
  deleteAccount(passphrase: string): Promise<void>;
}

const STORAGE_KEY = "femtech.session.v1";
export const IDLE_LOCK_MS = 15 * 60 * 1000;

function readStored(): StoredSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    KeyEnvelope.parse(parsed.envelope);
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function toStored(res: SessionResponse): StoredSession {
  return { token: res.token, expiresAt: res.expiresAt, user: res.user, envelope: res.envelope };
}

const Ctx = createContext<SessionApi | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const stored = readStored();
    if (!stored) localStorage.removeItem(STORAGE_KEY);
    setState(stored ? { status: "locked", session: stored } : { status: "signedOut" });
  }, []);

  const openVault = useCallback(async (session: StoredSession, masterKey: CryptoKey) => {
    const { vault, unreadable } = await Vault.open(session.user.id, masterKey);
    setState({ status: "unlocked", session, vault, unreadable: unreadable.length });
  }, []);

  const signup = useCallback(
    async (email: string, passphrase: string) => {
      const keys = await createAccountKeys(passphrase);
      const res = await api.register(email, keys.authKey, keys.envelope);
      const session = toStored(res);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      await openVault(session, keys.masterKey);
      return keys.recoveryCode;
    },
    [openVault],
  );

  const login = useCallback(
    async (email: string, passphrase: string) => {
      const pre = await api.prelogin(email);
      const { authKey } = await derivePassphraseKeys(passphrase, fromBase64(pre.salt), pre.kdf);
      const res = await api.login(email, authKey);
      const session = toStored(res);
      const masterKey = await unlockWithPassphrase(passphrase, session.envelope);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      await openVault(session, masterKey);
    },
    [openVault],
  );

  /** Works offline: unwrapping the master key needs no server call. */
  const unlock = useCallback(
    async (passphrase: string) => {
      const s = stateRef.current;
      if (s.status !== "locked") return;
      const masterKey = await unlockWithPassphrase(passphrase, s.session.envelope);
      await openVault(s.session, masterKey);
    },
    [openVault],
  );

  const lock = useCallback(() => {
    const s = stateRef.current;
    if (s.status !== "unlocked") return;
    s.vault.close();
    setState({ status: "locked", session: s.session });
  }, []);

  const logout = useCallback(async () => {
    const s = stateRef.current;
    if (s.status === "unlocked") s.vault.close();
    if (s.status === "locked" || s.status === "unlocked") {
      await api.logout(s.session.token).catch((e) => {
        if (!(e instanceof ApiError)) throw e;
      });
    }
    // Encrypted local data stays on the device: until sync exists (Phase 2) it is the only copy.
    localStorage.removeItem(STORAGE_KEY);
    setState({ status: "signedOut" });
  }, []);

  const changePassphrase = useCallback(async (current: string, next: string) => {
    const s = stateRef.current;
    if (s.status !== "unlocked") throw new Error("Unlock first");
    const { envelope, token } = s.session;
    const { authKey: currentAuthKey } = await derivePassphraseKeys(current, fromBase64(envelope.salt), envelope.kdf);
    const rewrapped = await rewrapForNewPassphrase(envelope, { passphrase: current }, next);
    await api.changePassphrase(token, { currentAuthKey, newAuthKey: rewrapped.authKey, envelope: rewrapped.envelope });
    const session = { ...s.session, envelope: rewrapped.envelope };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    setState({ ...s, session });
  }, []);

  const deleteAccount = useCallback(async (passphrase: string) => {
    const s = stateRef.current;
    if (s.status !== "unlocked") throw new Error("Unlock first");
    const { envelope, token, user } = s.session;
    // Checks the passphrase locally first, so a typo doesn't count against rate limits.
    await unlockWithPassphrase(passphrase, envelope);
    const { authKey } = await derivePassphraseKeys(passphrase, fromBase64(envelope.salt), envelope.kdf);
    await api.deleteAccount(token, authKey);
    s.vault.close();
    await deleteLocalVault(user.id);
    localStorage.removeItem(STORAGE_KEY);
    setState({ status: "signedOut" });
  }, []);

  // Lock after a period with no keyboard, pointer or touch input.
  useEffect(() => {
    if (state.status !== "unlocked") return;
    let timer = window.setTimeout(lock, IDLE_LOCK_MS);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(lock, IDLE_LOCK_MS);
    };
    const events = ["keydown", "pointerdown", "pointermove", "touchstart", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [state.status, lock]);

  const vault = state.status === "unlocked" ? state.vault : null;
  const token = state.status === "unlocked" ? state.session.token : null;
  const onUnauthorized = useCallback(() => void logout(), [logout]);
  const sync = useSync(vault, token, onUnauthorized);

  const value = useMemo(
    () => ({ state, sync, signup, login, unlock, lock, logout, changePassphrase, deleteAccount }),
    [state, sync, signup, login, unlock, lock, logout, changePassphrase, deleteAccount],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}

/** A user-facing message for an error, in the current language where the error is known. */
export function errorMessage(e: unknown, t: Messages = EN_ERRORS): string {
  if (e instanceof ApiError) {
    const known: Record<string, string> = {
      invalid_credentials: t.errors.invalidCredentials,
      network: t.errors.network,
      email_taken: t.errors.emailTaken,
      rate_limited: t.errors.rateLimited,
    };
    return known[e.code] ?? e.message;
  }
  if (e instanceof Error && /Wrong passphrase/.test(e.message)) return t.errors.wrongPassphrase;
  return t.errors.generic;
}
