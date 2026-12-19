"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AuthAside, Header } from "@/components/AppShell";
import { useI18n } from "@/lib/i18n";
import { errorMessage, useSession } from "@/lib/session";

export default function LoginPage() {
  const { state, login } = useSession();
  const { t } = useI18n();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (state.status === "locked" || state.status === "unlocked") router.replace("/journal");
  }, [state.status, router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, passphrase);
      router.replace("/journal");
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell auth">
      <Header>
        <Link href="/learn" className="button-link">{t.common.learn}</Link>
      </Header>
      <div className="auth-body">
      <AuthAside />
      <form className="card" onSubmit={onSubmit}>
        <h1>{t.login.title}</h1>
        <p className="lead">{t.login.lead}</p>

        <label htmlFor="email">{t.common.email}</label>
        <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />

        <label htmlFor="passphrase">{t.common.passphrase}</label>
        <input
          id="passphrase"
          type="password"
          autoComplete="current-password"
          required
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
        />

        {error && <div className="error" role="alert">{error}</div>}

        <div className="actions">
          <button type="submit" disabled={busy}>{busy ? t.login.busy : t.login.submit}</button>
          <span className="muted small">
            {t.login.newHere} <Link href="/signup">{t.login.createAccount}</Link>
          </span>
        </div>
      </form>
      </div>
    </main>
  );
}
