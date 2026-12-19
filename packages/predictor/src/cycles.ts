import type { DayLog, FlowLevel } from "@femtech/schemas";
import { daysBetween, toDayNumber } from "./dates.ts";

/**
 * Bleeding that counts towards a period. Spotting alone doesn't start one.
 *
 * The period definition follows Li et al. (2020, npj Digital Medicine), from
 * 4.9 million cycles of Clue data: sequential days of bleeding heavier than
 * spotting, unbroken by more than one day of only spotting or no bleeding.
 */
const BLEEDING: ReadonlySet<FlowLevel> = new Set(["light", "medium", "heavy"]);

/** Cycles outside 10–90 days are treated as data problems, as in Bull et al. (2019). */
export const MIN_CYCLE_DAYS = 10;
export const MAX_CYCLE_DAYS = 90;

export interface Cycle {
  start: string;
  /** Days from this period start to the next. */
  length: number;
}

export interface CycleHistory {
  /** Every detected period start, oldest first. */
  periodStarts: string[];
  /** Consecutive starts, oldest first, including out-of-range ones. */
  cycles: Cycle[];
  /** Cycle lengths usable for prediction (within 10–90 days), oldest first. */
  usableLengths: number[];
  /** Cycles longer than 90 days: possibly a missed log, possibly worth a doctor's attention. */
  veryLong: Cycle[];
}

export interface PeriodSpan {
  start: string;
  /** Last bleeding day. */
  end: string;
  /** Calendar days from start to end, inclusive. */
  days: number;
  /** The bleeding days' logs, oldest first. */
  logs: DayLog[];
}

/** Groups bleeding days into periods (gap of 2+ non-bleeding days ends a period). */
export function periodSpans(logs: readonly DayLog[]): PeriodSpan[] {
  const bleeding = logs.filter((l) => BLEEDING.has(l.flow)).sort((a, b) => a.date.localeCompare(b.date));
  const spans: PeriodSpan[] = [];
  for (const log of bleeding) {
    const current = spans.at(-1);
    if (current && daysBetween(current.end, log.date) <= 2) {
      current.end = log.date;
      current.logs.push(log);
    } else {
      spans.push({ start: log.date, end: log.date, days: 1, logs: [log] });
    }
  }
  for (const s of spans) s.days = daysBetween(s.start, s.end) + 1;
  return spans;
}

export function periodStarts(logs: readonly DayLog[]): string[] {
  return periodSpans(logs).map((s) => s.start);
}

export function cycleHistory(logs: readonly DayLog[]): CycleHistory {
  const starts = periodStarts(logs);
  const cycles: Cycle[] = [];
  for (let i = 1; i < starts.length; i++) {
    cycles.push({ start: starts[i - 1]!, length: toDayNumber(starts[i]!) - toDayNumber(starts[i - 1]!) });
  }
  return {
    periodStarts: starts,
    cycles,
    usableLengths: cycles.filter((c) => c.length >= MIN_CYCLE_DAYS && c.length <= MAX_CYCLE_DAYS).map((c) => c.length),
    veryLong: cycles.filter((c) => c.length > MAX_CYCLE_DAYS),
  };
}
