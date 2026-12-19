"use client";

import { computeFlags } from "@femtech/insights";
import type { DayLog } from "@femtech/schemas";
import Link from "next/link";
import { useMemo } from "react";
import { todayLocal } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";

/**
 * Patterns worth mentioning to a doctor, worked out on this device. Titles are
 * translated; the details stay in English because they're what goes to the doctor.
 */
export function InsightsCard({ logs }: { logs: DayLog[] }) {
  const { t } = useI18n();
  const today = todayLocal();
  const flags = useMemo(() => computeFlags(logs, today), [logs, today]);
  if (logs.length === 0) return null;
  const ti = t.insights;

  return (
    <section className="card" aria-labelledby="insights-heading" data-testid="insights">
      <h2 id="insights-heading">{ti.title}</h2>
      {flags.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>{ti.none}</p>
      ) : (
        <>
          <ul className="flags">
            {flags.map((f) => (
              <li key={f.id} data-testid={`flag-${f.id}`}>
                <details>
                  <summary>
                    <strong>{ti.titles[f.id] ?? f.title}</strong>
                    <span className="muted small"> · {ti.details}</span>
                  </summary>
                  <div lang="en">
                    <p className="small">{f.summary}</p>
                    <ul className="small muted evidence">
                      {f.evidence.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                    <p className="small muted" style={{ marginBottom: 0 }}>
                      {ti.why} {f.basis}{" "}
                      {f.source && (
                        <a href={f.source.url} target="_blank" rel="noopener noreferrer">
                          {f.source.label}
                        </a>
                      )}
                    </p>
                  </div>
                </details>
              </li>
            ))}
          </ul>
          {ti.detailsInEnglish && <p className="muted small">{ti.detailsInEnglish}</p>}
        </>
      )}
      <p className="muted small">{ti.disclaimer}</p>
      <Link href="/report" className="button-link">{ti.createReport}</Link>
    </section>
  );
}
