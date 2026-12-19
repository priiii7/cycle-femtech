import type { ReportData } from "@femtech/schemas";
import { formatDate } from "@/lib/dates";
import { FLOW_LABELS, SYMPTOM_LABELS } from "@/lib/labels";

/**
 * The doctor report. Pure presentation of ReportData, used both in the patient's app
 * (preview and print) and in the doctor's link viewer.
 */
export function Report({ data }: { data: ReportData }) {
  const s = data.summary;
  return (
    <article className="report" data-testid="report">
      <header className="report-head">
        <h1>Cycle summary for a doctor&apos;s visit</h1>
        <p className="muted small" style={{ margin: 0 }}>
          {formatDate(data.from)} – {formatDate(data.to)} · Generated {formatDate(data.generatedOn)} · Self-reported in
          a tracking app
        </p>
      </header>

      <section>
        <h2>At a glance</h2>
        <dl className="stats">
          <Stat label="Typical cycle" value={s.typicalCycle !== null ? `${round(s.typicalCycle)} days` : "—"} />
          <Stat
            label="Shortest – longest"
            value={s.shortestCycle !== null ? `${s.shortestCycle} – ${s.longestCycle} days` : "—"}
          />
          <Stat label="Typical period" value={s.typicalPeriodDays !== null ? `${round(s.typicalPeriodDays)} days` : "—"} />
          <Stat label="Periods logged" value={String(s.periodsLogged)} />
          <Stat label="Days logged" value={String(s.daysLogged)} />
          <Stat
            label="Pain (0–10)"
            value={data.pain.daysRecorded ? `avg ${data.pain.average}, max ${data.pain.max}` : "not recorded"}
          />
        </dl>
      </section>

      {data.flags.length > 0 && (
        <section>
          <h2>Patterns noted</h2>
          <ul className="report-flags">
            {data.flags.map((f) => (
              <li key={f.id}>
                <strong>{f.title}.</strong> {f.evidence.join("; ")}.
                <span className="muted small"> Basis: {f.basis}</span>
              </li>
            ))}
          </ul>
          <p className="muted small">Flags are generated automatically from logged data. They are not a diagnosis.</p>
        </section>
      )}

      <section>
        <h2>Cycle lengths</h2>
        <CycleChart data={data} />
      </section>

      <section>
        <h2>Cycles</h2>
        {data.cycles.length === 0 ? (
          <p className="muted">No periods logged in this range.</p>
        ) : (
          <table className="report-table">
            <thead>
              <tr>
                <th scope="col">Period started</th>
                <th scope="col">Cycle length</th>
                <th scope="col">Period days</th>
                <th scope="col">Heaviest flow</th>
                <th scope="col">Max pain</th>
                <th scope="col">Symptoms</th>
              </tr>
            </thead>
            <tbody>
              {[...data.cycles].reverse().map((c) => (
                <tr key={c.start}>
                  <td>{formatDate(c.start)}</td>
                  <td>{c.length !== null ? `${c.length} days` : "current"}</td>
                  <td>{c.periodDays}</td>
                  <td>{FLOW_LABELS[c.heaviestFlow]}</td>
                  <td>{c.maxPain ?? "—"}</td>
                  <td>{c.symptoms.map((x) => SYMPTOM_LABELS[x]).join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {data.symptoms.length > 0 && (
        <section>
          <h2>Symptoms</h2>
          <table className="report-table compact">
            <thead>
              <tr>
                <th scope="col">Symptom</th>
                <th scope="col">Days logged</th>
                <th scope="col">Cycles with it</th>
              </tr>
            </thead>
            <tbody>
              {data.symptoms.map((x) => (
                <tr key={x.symptom}>
                  <td>{SYMPTOM_LABELS[x.symptom]}</td>
                  <td>{x.days}</td>
                  <td>
                    {x.cycles} of {data.cycles.length}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {data.prediction && (
        <section>
          <h2>Next period (estimate)</h2>
          <p style={{ margin: 0 }}>
            Most likely around {formatDate(data.prediction.likely)}; 80% range {formatDate(data.prediction.earliest)} –{" "}
            {formatDate(data.prediction.latest)}, based on {data.prediction.cyclesUsed} cycles.
          </p>
        </section>
      )}

      {data.notes.length > 0 && (
        <section>
          <h2>Patient notes</h2>
          <ul className="report-notes">
            {data.notes.map((n) => (
              <li key={n.date}>
                <span className="muted">{formatDate(n.date)}:</span> {n.note}
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Bar per completed cycle, with the adult guideline range (21–35 days) shaded. */
function CycleChart({ data }: { data: ReportData }) {
  const cycles = data.cycles.filter((c): c is typeof c & { length: number } => c.length !== null);
  if (cycles.length === 0) return <p className="muted">Needs at least two logged periods.</p>;

  const W = 640;
  const H = 220;
  const pad = { l: 36, r: 12, t: 12, b: 36 };
  const maxY = Math.max(45, ...cycles.map((c) => c.length)) + 5;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / maxY);
  const slot = (W - pad.l - pad.r) / cycles.length;
  const barW = Math.min(36, slot * 0.6);
  const ticks = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90].filter((t) => t <= maxY);

  return (
    <figure style={{ margin: 0 }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Cycle lengths: ${cycles.map((c) => `${c.length} days`).join(", ")}`}
        className="cycle-chart"
      >
        <rect x={pad.l} y={y(35)} width={W - pad.l - pad.r} height={y(21) - y(35)} className="band" />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="tick">
              {t}
            </text>
          </g>
        ))}
        {cycles.map((c, i) => {
          const cx = pad.l + slot * (i + 0.5);
          const outside = c.length > 35 || c.length < 21;
          return (
            <g key={c.start}>
              <rect
                x={cx - barW / 2}
                y={y(c.length)}
                width={barW}
                height={y(0) - y(c.length)}
                rx={3}
                className={outside ? "bar bar-outside" : "bar"}
              />
              <text x={cx} y={y(c.length) - 5} textAnchor="middle" className="value">
                {c.length}
              </text>
              <text x={cx} y={H - pad.b + 16} textAnchor="middle" className="tick">
                {formatDate(c.start).split(",")[1]?.trim().split(" ").slice(0, 2).join(" ")}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="muted small">
        Days from each period start to the next. Shaded band: 21–35 days, the regular range for adults; darker bars
        fall outside it.
      </figcaption>
    </figure>
  );
}
