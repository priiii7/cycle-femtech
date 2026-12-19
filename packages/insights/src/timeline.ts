import { addDays, daysBetween, periodSpans, type PeriodSpan } from "@femtech/predictor";
import type { DayLog, FlowLevel, Symptom } from "@femtech/schemas";

const FLOW_ORDER: FlowLevel[] = ["none", "spotting", "light", "medium", "heavy"];

/** One cycle: a period start up to (not including) the next period start. */
export interface CycleView {
  start: string;
  /** null for the current, unfinished cycle. */
  length: number | null;
  period: PeriodSpan;
  /** Every log from this cycle's start up to the next start. */
  logs: DayLog[];
  heaviestFlow: FlowLevel;
  maxPain: number | null;
  symptoms: Symptom[];
}

/** All cycles, oldest first, with each day's log assigned to the cycle it falls in. */
export function cycleViews(logs: readonly DayLog[]): CycleView[] {
  const spans = periodSpans(logs);
  const sorted = [...logs].sort((a, b) => a.date.localeCompare(b.date));
  return spans.map((period, i) => {
    const next = spans[i + 1]?.start;
    const inCycle = sorted.filter((l) => l.date >= period.start && (!next || l.date < next));
    const pains = inCycle.map((l) => l.pain).filter((p): p is number => p !== undefined);
    const symptoms = [...new Set(inCycle.flatMap((l) => l.symptoms))].sort();
    const heaviestFlow = period.logs.reduce<FlowLevel>(
      (max, l) => (FLOW_ORDER.indexOf(l.flow) > FLOW_ORDER.indexOf(max) ? l.flow : max),
      "none",
    );
    return {
      start: period.start,
      length: next ? daysBetween(period.start, next) : null,
      period,
      logs: inCycle,
      heaviestFlow,
      maxPain: pains.length ? Math.max(...pains) : null,
      symptoms,
    };
  });
}

/** Cycles that started within the last `days` days. */
export function recent(cycles: CycleView[], today: string, days = 365): CycleView[] {
  const since = addDays(today, -days);
  return cycles.filter((c) => c.start >= since);
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}
