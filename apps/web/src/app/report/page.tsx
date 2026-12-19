"use client";

import { buildReport, type ReportOptions } from "@femtech/insights";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AppNav, Header, UnlockScreen } from "@/components/AppShell";
import { Report } from "@/components/Report";
import { SharePanel } from "@/components/SharePanel";
import { todayLocal } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function ReportPage() {
  const { state } = useSession();
  const { t } = useI18n();
  const router = useRouter();
  const [months, setMonths] = useState<NonNullable<ReportOptions["months"]>>(12);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (state.status === "signedOut") router.replace("/login");
  }, [state.status, router]);

  const vault = state.status === "unlocked" ? state.vault : null;
  useEffect(() => vault?.subscribe(() => setVersion((v) => v + 1)), [vault]);

  const report = useMemo(
    () => (vault ? buildReport(vault.listDayLogs(), todayLocal(), { months, includeNotes }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vault, months, includeNotes, version],
  );

  if (state.status === "locked") return <UnlockScreen email={state.session.user.email} />;
  if (state.status !== "unlocked" || !report) return <main className="shell" aria-busy="true" />;

  return (
    <main className="shell report-shell">
      <div className="no-print">
        <Header email={state.session.user.email} nav={<AppNav />} />
        <section className="card">
          <h1 style={{ fontSize: "1.25rem" }}>{t.report.title}</h1>
          <p className="muted small">{t.report.lead}</p>
          {t.report.englishNote && <p className="notice small">{t.report.englishNote}</p>}
          <div className="row" style={{ flexWrap: "wrap", alignItems: "flex-end" }}>
            <div>
              <label htmlFor="months">{t.report.covers}</label>
              <select id="months" value={months} onChange={(e) => setMonths(Number(e.target.value) as typeof months)}>
                {[3, 6, 12, 24].map((n) => (
                  <option key={n} value={n}>{t.report.months(n)}</option>
                ))}
              </select>
            </div>
            <label className="row" style={{ fontWeight: 500 }}>
              <input type="checkbox" checked={includeNotes} onChange={(e) => setIncludeNotes(e.target.checked)} />
              {t.report.includeNotes}
            </label>
            <button type="button" className="secondary" onClick={() => window.print()}>
              {t.report.print}
            </button>
          </div>
        </section>
      </div>

      <div className="card surface report-card" lang="en">
        <Report data={report} />
      </div>

      <SharePanel report={report} vault={state.vault} token={state.session.token} />
    </main>
  );
}
