"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Brand } from "@/components/Brand";
import { LanguageSwitch, useI18n } from "@/lib/i18n";
import { errorMessage, useSession } from "@/lib/session";

export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname();
  return (
    <Link href={href} className="button-link" aria-current={pathname === href ? "page" : undefined}>
      {children}
    </Link>
  );
}

/** The left-hand statement on the sign-in and sign-up pages. */
export function AuthAside() {
  const { t } = useI18n();
  return (
    <div className="auth-aside">
      <p>{t.auth.pitch}</p>
      <p className="muted">{t.auth.detail}</p>
    </div>
  );
}

/** The signed-in navigation, shared by every page behind the passphrase. */
export function AppNav() {
  const { t } = useI18n();
  return (
    <>
      <NavLink href="/journal">{t.common.journal}</NavLink>
      <NavLink href="/ask">{t.common.ask}</NavLink>
      <NavLink href="/report">{t.common.doctorReport}</NavLink>
      <NavLink href="/learn">{t.common.learn}</NavLink>
      <NavLink href="/settings">{t.common.settings}</NavLink>
    </>
  );
}

const THEME_KEY = "cycle.theme";

/** Light by default; dark only if the user picks it here. Remembered on this device. */
export function ThemeSwitch() {
  const { t } = useI18n();
  const [dark, setDark] = useState(false);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(THEME_KEY);
    } catch {
      /* storage unavailable: stay light */
    }
    setDark(saved === "dark");
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  function toggle() {
    const next = !dark;
    setDark(next);
    try {
      window.localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      /* not remembered, still switches */
    }
  }
  return (
    <button type="button" className="ghost theme-switch" aria-label={dark ? t.theme.toLight : t.theme.toDark} title={dark ? t.theme.toLight : t.theme.toDark} onClick={toggle} data-testid="theme-switch">
      <span aria-hidden="true">{dark ? "☀" : "☾"}</span>
    </button>
  );
}

export function Header({ email, nav, children }: { email?: string; nav?: ReactNode; children?: ReactNode }) {
  return (
    <header className="top">
      <Brand />
      <div className="top-actions">
        {nav && <nav className="primary">{nav}</nav>}
        {email && <span className="top-email">{email}</span>}
        {children}
        <ThemeSwitch />
        <LanguageSwitch />
      </div>
    </header>
  );
}

export function UnlockScreen({ email }: { email: string }) {
  const { unlock, logout } = useSession();
  const { t } = useI18n();
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unlock(passphrase);
    } catch (err) {
      setError(errorMessage(err, t));
      setPassphrase("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell narrow">
      <Header email={email} />
      <form className="card" onSubmit={onSubmit}>
        <h1>{t.unlock.title}</h1>
        <p className="lead">{t.unlock.lead}</p>
        <label htmlFor="unlock-passphrase">{t.common.passphrase}</label>
        <input
          id="unlock-passphrase"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
        />
        {error && <div className="error" role="alert">{error}</div>}
        <div className="actions">
          <button type="submit" disabled={busy}>{busy ? t.unlock.busy : t.unlock.submit}</button>
          <button type="button" className="secondary" onClick={() => void logout()}>{t.common.signOut}</button>
        </div>
      </form>
    </main>
  );
}
