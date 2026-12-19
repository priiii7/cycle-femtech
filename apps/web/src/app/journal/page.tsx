"use client";

import { FLOW_LEVELS, SYMPTOMS, type DayLog, type FlowLevel, type Symptom } from "@femtech/schemas";
import type { Vault } from "@femtech/vault";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AppNav, Header, UnlockScreen } from "@/components/AppShell";
import { InsightsCard } from "@/components/InsightsCard";
import { PredictionCard } from "@/components/PredictionCard";
import { formatDate, todayLocal } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { errorMessage, useSession } from "@/lib/session";
import { describeSync } from "@/lib/sync";

export default function JournalPage() {
  const { state } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (state.status === "signedOut") router.replace("/login");
  }, [state.status, router]);

  if (state.status === "locked") return <UnlockScreen email={state.session.user.email} />;
  if (state.status !== "unlocked") return <main className="shell" aria-busy="true" />;
  return <Journal vault={state.vault} email={state.session.user.email} unreadable={state.unreadable} />;
}

const emptyForm = (date: string): DayLog => ({ date, flow: "none", symptoms: [] });

function SyncLine() {
  const { sync } = useSession();
  const { t } = useI18n();
  const [, setNow] = useState(0);
  // Re-render every 30 s so "Synced 2 min ago" stays current.
  useEffect(() => {
    const t = window.setInterval(() => setNow((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const s = sync.status;
  const colour = s.kind === "error" ? "var(--danger)" : s.kind === "offline" || s.pending > 0 ? "var(--muted)" : "var(--ok)";
  return (
    <div
      className="sync-line"
      style={{ color: colour }}
      data-testid="sync-status"
      data-state={s.kind}
      data-pending={s.pending}
      data-synced-at={s.lastSyncedAt ?? 0}
      role="status"
      aria-live="polite"
    >
      <span>{describeSync(s, t)}</span>
      {(s.kind === "error" || s.kind === "offline") && (
        <button type="button" className="secondary small" style={{ padding: "4px 10px" }} onClick={sync.syncNow}>
          {t.common.retry}
        </button>
      )}
    </div>
  );
}

function Journal({ vault, email, unreadable }: { vault: Vault; email: string; unreadable: number }) {
  const { lock, logout, sync } = useSession();
  const { t, lang } = useI18n();
  const fd = (d: string) => formatDate(d, lang);
  const [logs, setLogs] = useState<DayLog[]>(() => vault.listDayLogs());
  const [form, setForm] = useState<DayLog>(() => vault.getDayLog(todayLocal()) ?? emptyForm(todayLocal()));
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => setLogs(vault.listDayLogs()), [vault]);

  // Sync can bring in entries from other devices at any time.
  useEffect(() => vault.subscribe(refresh), [vault, refresh]);

  function pickDate(date: string) {
    setForm(vault.getDayLog(date) ?? emptyForm(date));
    setStatus(null);
    setError(null);
  }

  function toggleSymptom(s: Symptom) {
    setForm((f) => ({
      ...f,
      symptoms: f.symptoms.includes(s) ? f.symptoms.filter((x) => x !== s) : [...f.symptoms, s],
    }));
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const clean: DayLog = { ...form, note: form.note?.trim() || undefined };
      await vault.saveDayLog(clean);
      refresh();
      setStatus(t.journal.saved(fd(form.date)));
    } catch (err) {
      setError(errorMessage(err, t));
    }
  }

  async function onDelete(date: string) {
    if (!window.confirm(t.journal.confirmDelete(fd(date)))) return;
    await vault.deleteDayLog(date);
    refresh();
    if (form.date === date) setForm(emptyForm(date));
  }

  function onExport() {
    const blob = new Blob([JSON.stringify(vault.exportAll(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cycle-export-${todayLocal()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const existing = logs.some((l) => l.date === form.date);

  return (
    <main className="shell wide">
      <Header
        email={email}
        nav={<AppNav />}
      >
        <button type="button" className="ghost" onClick={lock}>{t.common.lock}</button>
        <button type="button" className="ghost" onClick={() => void logout()}>{t.common.signOut}</button>
      </Header>

      <div className="card slim">
        <SyncLine />
      </div>

      {sync.rejected > 0 && (
        <div className="error" role="alert">
          {t.journal.rejected(sync.rejected)}
        </div>
      )}

      {unreadable > 0 && (
        <div className="error" role="alert">
          {t.journal.unreadable(unreadable)}
        </div>
      )}

      <div className="journal-grid">
      <aside className="journal-side">
        <PredictionCard logs={logs} />
        <InsightsCard logs={logs} />
      </aside>

      <div>
      <form className="card" onSubmit={onSave} aria-labelledby="log-heading">
        <h2 id="log-heading">{existing ? t.journal.editEntry : t.journal.logDay}</h2>

        <label htmlFor="date">{t.journal.date}</label>
        <input id="date" type="date" max={todayLocal()} required value={form.date} onChange={(e) => pickDate(e.target.value)} />

        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="legend">{t.journal.flow}</legend>
          <div className="chips flow" role="radiogroup">
            {FLOW_LEVELS.map((level: FlowLevel) => (
              <label key={level} className="chip">
                <input
                  type="radio"
                  name="flow"
                  value={level}
                  checked={form.flow === level}
                  onChange={() => setForm((f) => ({ ...f, flow: level }))}
                />
                {t.flows[level]}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="legend">{t.journal.symptoms}</legend>
          <div className="chips">
            {SYMPTOMS.map((s) => (
              <label key={s} className="chip">
                <input type="checkbox" checked={form.symptoms.includes(s)} onChange={() => toggleSymptom(s)} />
                {t.symptoms[s]}
              </label>
            ))}
          </div>
        </fieldset>

        <label htmlFor="pain">{t.journal.pain}</label>
        <select
          id="pain"
          value={form.pain ?? ""}
          onChange={(e) => setForm((f) => ({ ...f, pain: e.target.value === "" ? undefined : Number(e.target.value) }))}
        >
          <option value="">{t.journal.notRecorded}</option>
          {Array.from({ length: 11 }, (_, i) => (
            <option key={i} value={i}>{i}</option>
          ))}
        </select>

        <label htmlFor="note">{t.journal.note}</label>
        <textarea id="note" maxLength={2000} value={form.note ?? ""} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />

        {error && <div className="error" role="alert">{error}</div>}
        <div className="actions">
          <button type="submit">{t.common.save}</button>
          {status && <span className="muted small" role="status" data-testid="save-status">{status}</span>}
        </div>
      </form>

      <section className="card" aria-labelledby="history-heading">
        <div className="section-head">
          <h2 id="history-heading">{t.journal.history}</h2>
          {logs.length > 0 && <button type="button" className="secondary" onClick={onExport}>{t.journal.export}</button>}
        </div>
        {logs.length === 0 ? (
          <p className="muted">{t.journal.noEntries}</p>
        ) : (
          <ul className="history" data-testid="history">
            {logs.map((l) => (
              <li key={l.date}>
                <div>
                  <div className="day">{fd(l.date)}</div>
                  <div className="meta">
                    {t.journal.flowSuffix(t.flows[l.flow])}
                    {l.pain !== undefined && ` · ${t.journal.painSuffix(l.pain)}`}
                    {l.symptoms.length > 0 && ` · ${l.symptoms.map((s) => t.symptoms[s]).join(", ")}`}
                  </div>
                  {l.note && <div className="note">{l.note}</div>}
                </div>
                <div className="row">
                  <button type="button" className="secondary" onClick={() => pickDate(l.date)}>{t.journal.edit}</button>
                  <button type="button" className="danger" onClick={() => void onDelete(l.date)} aria-label={t.journal.deleteLabel(fd(l.date))}>
                    {t.journal.delete}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="muted small" style={{ marginBottom: 0 }}>
          {t.journal.footer}
        </p>
      </section>
      </div>
      </div>
    </main>
  );
}
