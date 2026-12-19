"use client";

import { encryptShare, generateShareKey, toBase64Url } from "@femtech/crypto";
import type { ReportData, ShareAccessEntry, ShareSummary } from "@femtech/schemas";
import type { Vault } from "@femtech/vault";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { errorMessage } from "@/lib/session";

interface Props {
  report: ReportData;
  vault: Vault;
  token: string;
}

type Listed = ShareSummary & { label: string | null };

const formatTime = (iso: string, lang: "en" | "hi" = "en") =>
  new Date(iso).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Creates and manages share links. The report is encrypted here with a brand-new key;
 * the key goes only into the link's #fragment, which browsers never send to servers.
 */
export function SharePanel({ report, vault, token }: Props) {
  const { t } = useI18n();
  const ts = t.share;
  const [days, setDays] = useState(7);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shares, setShares] = useState<Listed[]>([]);

  const refresh = useCallback(async () => {
    const list = await api.listShares(token);
    setShares(
      await Promise.all(list.map(async (s) => ({ ...s, label: s.labelBox ? await vault.openLabel(s.id, s.labelBox) : null }))),
    );
  }, [token, vault]);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);

  async function create() {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const key = generateShareKey();
      const id = crypto.randomUUID();
      const box = await encryptShare(key, id, report);
      const labelBox = label.trim() ? await vault.sealLabel(id, label.trim()) : undefined;
      const res = await api.createShare(token, { id, box, labelBox, expiresInDays: days });
      setLink(`${window.location.origin}/r/${res.token}#k=${toBase64Url(key)}`);
      setLabel("");
      await refresh();
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    if (!window.confirm(ts.confirmTurnOff)) return;
    await api.revokeShare(token, id);
    await refresh();
  }

  return (
    <section className="card no-print" aria-labelledby="share-heading" data-testid="share-panel">
      <h2 id="share-heading">{ts.title}</h2>
      <p className="small muted">{ts.lead}</p>

      <div className="row" style={{ flexWrap: "wrap", alignItems: "flex-end" }}>
        <div>
          <label htmlFor="share-label">{ts.who}</label>
          <input id="share-label" type="text" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={ts.whoPlaceholder} />
        </div>
        <div>
          <label htmlFor="share-days">{ts.worksFor}</label>
          <select id="share-days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[1, 7, 14, 30].map((n) => (
              <option key={n} value={n}>{ts.days(n)}</option>
            ))}
          </select>
        </div>
        <button type="button" onClick={() => void create()} disabled={busy}>
          {busy ? ts.encrypting : ts.create}
        </button>
      </div>
      {error && <div className="error" role="alert">{error}</div>}

      {link && (
        <div className="notice" style={{ marginTop: 16 }}>
          <label htmlFor="share-link" style={{ marginTop: 0 }}>{ts.yourLink}</label>
          <div className="row">
            <input id="share-link" type="text" readOnly value={link} data-testid="share-link" onFocus={(e) => e.target.select()} />
            <button
              type="button"
              className="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(link).catch(() => undefined);
                setCopied(true);
              }}
            >
              {copied ? t.signup.recovery.copied : t.signup.recovery.copy}
            </button>
          </div>
          <p className="small" style={{ marginBottom: 0 }}>
            {ts.onlyOnce}
          </p>
        </div>
      )}

      {shares.length > 0 && (
        <>
          <h3 className="small" style={{ marginTop: 24 }}>{ts.yourLinks}</h3>
          <ul className="history" data-testid="share-list">
            {shares.map((s) => (
              <ShareRow key={s.id} share={s} token={token} onRevoke={() => void revoke(s.id)} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ShareRow({ share, token, onRevoke }: { share: Listed; token: string; onRevoke: () => void }) {
  const { t, lang } = useI18n();
  const ts = t.share;
  const [log, setLog] = useState<ShareAccessEntry[] | null>(null);
  const statusText =
    share.status === "active"
      ? ts.activeUntil(formatDate(share.expiresAt.slice(0, 10), lang))
      : share.status === "revoked"
        ? ts.turnedOff
        : ts.expired;
  return (
    <li data-testid="share-row">
      <div>
        <div>
          <strong>{share.label ?? ts.unnamed}</strong> <span className="muted small">· {ts.created(formatTime(share.createdAt, lang))}</span>
        </div>
        <div className="meta">
          {statusText} · {ts.views(share.views)}
          {share.lastViewedAt && ts.last(formatTime(share.lastViewedAt, lang))}
        </div>
        {log && (
          <ul className="small muted evidence" data-testid="access-log">
            {log.length === 0 ? <li>{ts.notOpened}</li> : log.map((e) => <li key={e.accessedAt}>{formatTime(e.accessedAt, lang)} · {e.viewer} · {e.client}</li>)}
          </ul>
        )}
      </div>
      <div className="row">
        {share.views > 0 && !log && (
          <button type="button" className="secondary" onClick={async () => setLog(await api.shareAccess(token, share.id))}>
            {ts.viewsButton}
          </button>
        )}
        {share.status === "active" && (
          <button type="button" className="danger" onClick={onRevoke}>
            {ts.turnOff}
          </button>
        )}
      </div>
    </li>
  );
}
