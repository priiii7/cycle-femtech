"use client";

import Link from "next/link";
import { AppNav, Header } from "@/components/AppShell";
import { EXPLAINERS } from "@/content/learn";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

/** Short, sourced explainers. Public: no account needed. */
export default function LearnPage() {
  const { t, lang } = useI18n();
  const { state } = useSession();
  const signedIn = state.status === "locked" || state.status === "unlocked";

  return (
    <main className="shell learn">
      {signedIn ? (
        <Header nav={<AppNav />} />
      ) : (
        <Header>
          <Link href="/login" className="button-link">{t.common.signIn}</Link>
        </Header>
      )}
      <section className="card">
        <h1>{t.learn.title}</h1>
        <p className="lead" style={{ marginBottom: 0 }}>{t.learn.lead}</p>
      </section>
      {EXPLAINERS.map((x) => (
        <article key={x.id} className="card" id={x.id} data-testid={`explainer-${x.id}`}>
          <h2>{x.title[lang]}</h2>
          {x.body[lang].map((p) => (
            <p key={p.slice(0, 24)}>{p}</p>
          ))}
          {x.sources.length > 0 && (
            <p className="small muted" style={{ marginBottom: 0 }}>
              {t.learn.sources}:{" "}
              {x.sources.map((s, i) => (
                <span key={s.url}>
                  {i > 0 && " · "}
                  <a href={s.url} target="_blank" rel="noopener noreferrer" lang="en">{s.label}</a>
                </span>
              ))}
            </p>
          )}
        </article>
      ))}
    </main>
  );
}
