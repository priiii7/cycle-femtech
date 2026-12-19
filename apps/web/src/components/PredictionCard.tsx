"use client";

import { daysBetween, predictNextPeriod } from "@femtech/predictor";
import type { DayLog } from "@femtech/schemas";
import { useMemo } from "react";
import { formatDate, todayLocal } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";

/**
 * Next-period estimate, computed on this device from decrypted logs. Nothing about
 * the prediction is sent anywhere.
 */
export function PredictionCard({ logs }: { logs: DayLog[] }) {
  const { t, lang } = useI18n();
  const fd = (d: string) => formatDate(d, lang);
  const today = todayLocal();
  const p = useMemo(() => predictNextPeriod(logs, today), [logs, today]);
  const tp = t.prediction;

  if (p.status === "no-data") {
    return (
      <section className="prediction" aria-labelledby="prediction-heading" data-testid="prediction">
        <h2 id="prediction-heading">{tp.title}</h2>
        <p className="muted" style={{ margin: 0 }}>{tp.noData}</p>
      </section>
    );
  }

  const span = Math.max(1, daysBetween(p.earliest, p.latest));
  const likelyAt = (daysBetween(p.earliest, p.likely) / span) * 100;
  const todayAt = (daysBetween(p.earliest, today) / span) * 100;

  return (
    <section className="prediction" aria-labelledby="prediction-heading" data-testid="prediction">
      <h2 id="prediction-heading">{tp.title}</h2>
      <div className="prediction-headline">
        <span className="muted small">{tp.likelyAround}</span>
        <strong data-testid="prediction-likely" data-date={p.likely}>{fd(p.likely)}</strong>
      </div>

      <div className="range" aria-hidden="true">
        <div className="range-track">
          <span className="range-likely" style={{ left: `${likelyAt}%` }} />
          {todayAt >= 0 && todayAt <= 100 && <span className="range-today" style={{ left: `${todayAt}%` }} />}
        </div>
        <div className="range-labels small muted">
          <span>{fd(p.earliest)}</span>
          <span>{fd(p.latest)}</span>
        </div>
      </div>
      <p className="small" style={{ margin: "4px 0 0" }} data-testid="prediction-range">
        {tp.range(fd(p.earliest), fd(p.latest))}
      </p>

      <p className="muted small" style={{ marginBottom: 0 }} data-testid="prediction-basis">
        {p.cyclesUsed === 0 ? tp.basisPrior : tp.basis(p.cyclesUsed, p.typicalLength)}
        {p.cyclesUsed > 0 && tp.dayOfCycle(p.dayOfCycle)}
        {p.cyclesUsed > 0 && p.cyclesUsed < 4 && tp.narrows}
      </p>

      {p.adjustedForLate && !p.lateBeyondRange && <p className="small" style={{ marginBottom: 0 }}>{tp.movedLater}</p>}
      {p.lateBeyondRange && <div className="notice small" data-testid="prediction-late">{tp.late}</div>}
      {p.veryLongCycles.length > 0 && <div className="notice small">{tp.veryLong}</div>}

      <p className="muted small" style={{ marginBottom: 0 }}>{tp.disclaimer}</p>
    </section>
  );
}
