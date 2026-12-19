import { addDays, MAX_CYCLE_DAYS, MIN_CYCLE_DAYS, predictNextPeriod } from "@femtech/predictor";
import { ReportData, SYMPTOMS, type DayLog } from "@femtech/schemas";
import { computeFlags } from "./flags.ts";
import { cycleViews, median } from "./timeline.ts";

export interface ReportOptions {
  /** How far back to cover. Default 12 months. */
  months?: 3 | 6 | 12 | 24;
  /** Free-text notes are personal; they're left out unless the user opts in. */
  includeNotes?: boolean;
}

/**
 * Builds the doctor report from decrypted logs, on the device. The result is plain
 * data: rendered in the app, printed, or encrypted for a share link.
 */
export function buildReport(logs: readonly DayLog[], today: string, opts: ReportOptions = {}): ReportData {
  const months = opts.months ?? 12;
  const from = addDays(today, -Math.round(months * 30.44));
  const inRange = logs.filter((l) => l.date >= from && l.date <= today);
  const cycles = cycleViews(logs).filter((c) => c.start >= from && c.start <= today);
  const complete = cycles.map((c) => c.length).filter((l): l is number => l !== null);
  const usable = complete.filter((l) => l >= MIN_CYCLE_DAYS && l <= MAX_CYCLE_DAYS);

  const symptoms = SYMPTOMS.map((symptom) => ({
    symptom,
    days: inRange.filter((l) => l.symptoms.includes(symptom)).length,
    cycles: cycles.filter((c) => c.symptoms.includes(symptom)).length,
  }))
    .filter((s) => s.days > 0)
    .sort((a, b) => b.days - a.days || a.symptom.localeCompare(b.symptom));

  const pains = inRange.map((l) => l.pain).filter((p): p is number => p !== undefined);
  const prediction = predictNextPeriod(logs, today);

  const report: ReportData = {
    version: 1,
    generatedOn: today,
    from,
    to: today,
    summary: {
      daysLogged: inRange.length,
      periodsLogged: cycles.length,
      completeCycles: complete.length,
      typicalCycle: median(usable),
      shortestCycle: complete.length ? Math.min(...complete) : null,
      longestCycle: complete.length ? Math.max(...complete) : null,
      typicalPeriodDays: median(cycles.map((c) => c.period.days)),
    },
    cycles: cycles.map((c) => ({
      start: c.start,
      length: c.length,
      periodDays: c.period.days,
      heaviestFlow: c.heaviestFlow,
      maxPain: c.maxPain,
      symptoms: c.symptoms,
    })),
    symptoms,
    pain: {
      daysRecorded: pains.length,
      average: pains.length ? Math.round((pains.reduce((a, b) => a + b, 0) / pains.length) * 10) / 10 : null,
      max: pains.length ? Math.max(...pains) : null,
      daysAt7OrMore: pains.filter((p) => p >= 7).length,
    },
    flags: computeFlags(logs, today),
    prediction:
      prediction.status === "ok"
        ? { likely: prediction.likely, earliest: prediction.earliest, latest: prediction.latest, cyclesUsed: prediction.cyclesUsed }
        : null,
    notes: opts.includeNotes
      ? inRange.filter((l) => l.note).map((l) => ({ date: l.date, note: l.note! })).sort((a, b) => a.date.localeCompare(b.date))
      : [],
  };
  // Fails loudly if the builder ever produces something the viewer would reject.
  return ReportData.parse(report);
}
