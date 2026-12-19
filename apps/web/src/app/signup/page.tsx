"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AuthAside, Header } from "@/components/AppShell";
import { PassphraseStrength } from "@/components/PassphraseStrength";
import { useI18n } from "@/lib/i18n";
import { errorMessage, useSession } from "@/lib/session";
import type { Strength } from "@/lib/strength";

export default function SignupPage() {
  const { state, signup } = useSession();
  const { t } = useI18n();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [strength, setStrength] = useState<Strength | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);

  // Already signed in (and not in the middle of showing the recovery code): go to the journal.
  useEffect(() => {
    if (!recoveryCode && (state.status === "locked" || state.status === "unlocked")) router.replace("/journal");
  }, [state.status, recoveryCode, router]);

  const mismatch = confirm.length > 0 && confirm !== passphrase;
  const canSubmit = !busy && !!strength?.ok && passphrase === confirm && email.length > 0;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      setRecoveryCode(await signup(email, passphrase));
      setPassphrase("");
      setConfirm("");
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (recoveryCode) return <RecoveryCodeStep code={recoveryCode} onDone={() => router.replace("/journal")} />;

  return (
    <main className="shell auth">
      <Header>
        <Link href="/learn" className="button-link">{t.common.learn}</Link>
      </Header>
      <div className="auth-body">
      <AuthAside />
      <form className="card" onSubmit={onSubmit}>
        <h1>{t.signup.title}</h1>
        <p className="lead">{t.signup.lead}</p>

        <label htmlFor="email">{t.common.email}</label>
        <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />

        <label htmlFor="passphrase">{t.common.passphrase}</label>
        <input
          id="passphrase"
          type="password"
          autoComplete="new-password"
          required
          aria-describedby="strength-hint"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
        />
        <PassphraseStrength passphrase={passphrase} email={email} onChange={setStrength} />

        <label htmlFor="confirm">{t.signup.confirm}</label>
        <input
          id="confirm"
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={mismatch}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        {mismatch && <p className="small" style={{ color: "var(--danger)" }}>{t.signup.mismatch}</p>}

        {error && <div className="error" role="alert">{error}</div>}

        <div className="actions">
          <button type="submit" disabled={!canSubmit}>{busy ? t.signup.busy : t.signup.submit}</button>
          <span className="muted small">
            {t.signup.haveAccount} <Link href="/login">{t.common.signIn}</Link>
          </span>
        </div>
      </form>
      </div>
    </main>
  );
}

function RecoveryCodeStep({ code, onDone }: { code: string; onDone: () => void }) {
  const { t } = useI18n();
  const [saved, setSaved] = useState(false);
  const [typed, setTyped] = useState("");
  const [copied, setCopied] = useState(false);
  const firstGroup = code.split("-")[0] ?? "";
  const confirmed = saved && typed.trim().toUpperCase() === firstGroup;
  const r = t.signup.recovery;

  return (
    <main className="shell narrow">
      <Header />
      <section className="card">
        <h1>{r.title}</h1>
        <p className="lead">{r.lead}</p>
        <div className="recovery" data-testid="recovery-code">{code}</div>
        <div className="actions" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(code).catch(() => undefined);
              setCopied(true);
            }}
          >
            {copied ? r.copied : r.copy}
          </button>
        </div>

        <label className="row" style={{ fontWeight: 500 }}>
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          {r.saved}
        </label>

        <label htmlFor="confirm-code">{r.confirm}</label>
        <input
          id="confirm-code"
          type="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={4}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />

        <div className="actions">
          <button type="button" disabled={!confirmed} onClick={onDone}>{r.continue}</button>
        </div>
      </section>
    </main>
  );
}
