"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AppNav, Header, UnlockScreen } from "@/components/AppShell";
import { PassphraseStrength } from "@/components/PassphraseStrength";
import { useI18n } from "@/lib/i18n";
import { errorMessage, useSession } from "@/lib/session";
import type { Strength } from "@/lib/strength";

export default function SettingsPage() {
  const { state } = useSession();
  const { t } = useI18n();
  const router = useRouter();

  useEffect(() => {
    if (state.status === "signedOut") router.replace("/login");
  }, [state.status, router]);

  if (state.status === "locked") return <UnlockScreen email={state.session.user.email} />;
  if (state.status !== "unlocked") return <main className="shell" aria-busy="true" />;

  return (
    <main className="shell narrow">
      <Header email={state.session.user.email} nav={<AppNav />} />
      <h1>{t.settings.title}</h1>
      <ChangePassphrase email={state.session.user.email} />
      <DeleteAccount />
    </main>
  );
}

function ChangePassphrase({ email }: { email: string }) {
  const { changePassphrase } = useSession();
  const { t } = useI18n();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [strength, setStrength] = useState<Strength | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const ok = !busy && current.length > 0 && !!strength?.ok && next === confirm;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    setMessage(null);
    try {
      await changePassphrase(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setMessage({ ok: true, text: t.settings.changed });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err, t) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={onSubmit} aria-labelledby="change-heading">
      <h2 id="change-heading">{t.settings.changeTitle}</h2>
      <p className="small muted">{t.settings.changeLead}</p>
      <label htmlFor="current-passphrase">{t.settings.current}</label>
      <input id="current-passphrase" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      <label htmlFor="new-passphrase">{t.settings.next}</label>
      <input id="new-passphrase" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
      <PassphraseStrength passphrase={next} email={email} onChange={setStrength} id="new-strength-hint" />
      <label htmlFor="confirm-new-passphrase">{t.settings.confirmNext}</label>
      <input id="confirm-new-passphrase" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      {confirm.length > 0 && confirm !== next && <p className="small" style={{ color: "var(--danger)" }}>{t.signup.mismatch}</p>}
      {message && (
        <div className={message.ok ? "notice" : "error"} role={message.ok ? "status" : "alert"} data-testid="change-result">
          {message.text}
        </div>
      )}
      <div className="actions">
        <button type="submit" disabled={!ok}>{busy ? t.common.working : t.settings.changeSubmit}</button>
      </div>
    </form>
  );
}

function DeleteAccount() {
  const { deleteAccount } = useSession();
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = !busy && typed === "DELETE" && passphrase.length > 0;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      // The page's signed-out guard takes the user to the sign-in page.
      await deleteAccount(passphrase);
    } catch (err) {
      setError(errorMessage(err, t));
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={onSubmit} aria-labelledby="delete-heading" style={{ borderColor: "var(--danger)" }}>
      <h2 id="delete-heading">{t.settings.deleteTitle}</h2>
      <p className="small muted">{t.settings.deleteLead}</p>
      <label htmlFor="delete-confirm">{t.settings.typeDelete}</label>
      <input id="delete-confirm" type="text" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <label htmlFor="delete-passphrase">{t.common.passphrase}</label>
      <input id="delete-passphrase" type="password" autoComplete="current-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
      {error && <div className="error" role="alert">{error}</div>}
      <div className="actions">
        <button type="submit" className="danger" disabled={!ok}>{busy ? t.common.working : t.settings.deleteSubmit}</button>
      </div>
    </form>
  );
}
