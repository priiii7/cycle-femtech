import type {
  ChangePassphraseRequest,
  CreateShareRequest,
  CreateShareResponse,
  KeyEnvelope,
  PublicShareResponse,
  ShareAccessEntry,
  ShareSummary,
  MeResponse,
  PreloginResponse,
  PullResponse,
  PushRecord,
  PushResponse,
  SessionResponse,
} from "@femtech/schemas";
import type { SyncTransport } from "@femtech/vault";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** No request may hang forever: a stuck sync would block local saves behind it. */
const TIMEOUT_MS = 15_000;

async function call<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network", "Can't reach the server. Check your connection and try again.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.code ?? "unknown", data?.error?.message ?? "Something went wrong");
  }
  return data as T;
}

export const api = {
  prelogin: (email: string) => call<PreloginResponse>("/auth/prelogin", { body: { email } }),
  register: (email: string, authKey: string, envelope: KeyEnvelope) =>
    call<SessionResponse>("/auth/register", { body: { email, authKey, envelope } }),
  login: (email: string, authKey: string) => call<SessionResponse>("/auth/login", { body: { email, authKey } }),
  logout: (token: string) => call<void>("/auth/logout", { method: "POST", token }),
  me: (token: string) => call<MeResponse>("/auth/me", { token }),
  changePassphrase: (token: string, body: ChangePassphraseRequest) =>
    call<void>("/account/passphrase", { method: "PUT", body, token }),
  deleteAccount: (token: string, authKey: string) => call<void>("/account", { method: "DELETE", body: { authKey }, token }),
  createShare: (token: string, body: CreateShareRequest) => call<CreateShareResponse>("/shares", { body, token }),
  listShares: (token: string) => call<ShareSummary[]>("/shares", { token }),
  revokeShare: (token: string, id: string) => call<void>(`/shares/${id}`, { method: "DELETE", token }),
  shareAccess: (token: string, id: string) => call<ShareAccessEntry[]>(`/shares/${id}/access`, { token }),
  /** The doctor's side: no session, only the link token. The key never leaves the browser. */
  publicShare: (linkToken: string) => call<PublicShareResponse>(`/public/shares/${encodeURIComponent(linkToken)}`),
};

export function syncTransport(token: string): SyncTransport {
  return {
    push: (records: PushRecord[]) => call<PushResponse>("/sync/push", { body: { records }, token }),
    pull: (since: string, limit: number) =>
      call<PullResponse>(`/sync/pull?since=${encodeURIComponent(since)}&limit=${limit}`, { token }),
  };
}
