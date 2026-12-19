import type { DayLog } from "@femtech/schemas";
import { cycleHistory, type Cycle } from "./cycles.ts";
import { addDays, daysBetween } from "./dates.ts";
import { DEFAULT_PRIOR, predictive, type Prior } from "./model.ts";

export const INTERVAL = 0.8;

export type Prediction =
  | { status: "no-data" }
  | {
      status: "ok";
      lastPeriodStart: string;
      /** Most likely start date of the next period (the median). */
      likely: string;
      /** 80% range for the next period start. */
      earliest: string;
      latest: string;
      /** Cycle lengths the prediction is based on. 0 = population prior only. */
      cyclesUsed: number;
      /** Typical cycle length for this person, in days (posterior median). */
      typicalLength: number;
      /** Days since the last period started. */
      dayOfCycle: number;
      /** True if today is already past the original 80% range. */
      lateBeyondRange: boolean;
      /** True if the prediction was moved later because the period hasn't come yet. */
      adjustedForLate: boolean;
      veryLongCycles: Cycle[];
    };

/**
 * Predicts the next period start from day logs.
 *
 * If today is already past the most likely date, the range is recomputed given that
 * the cycle has lasted this long, so it never points at a date that has passed.
 */
export function predictNextPeriod(logs: readonly DayLog[], today: string, prior: Prior = DEFAULT_PRIOR): Prediction {
  const history = cycleHistory(logs);
  const last = history.periodStarts.at(-1);
  if (!last) return { status: "no-data" };

  const dist = predictive(history.usableLengths, prior);
  const elapsed = Math.max(0, daysBetween(last, today));
  const lo = (1 - INTERVAL) / 2;
  const hi = 1 - lo;

  const originalLatest = Math.round(dist.quantile(hi));
  const adjust = elapsed >= Math.round(dist.quantile(0.5));
  const q = (p: number) => Math.round(adjust ? dist.quantileGiven(p, elapsed) : dist.quantile(p));

  let earliest = q(lo);
  const likely = q(0.5);
  const latest = q(hi);
  if (adjust) earliest = Math.max(earliest, elapsed);

  return {
    status: "ok",
    lastPeriodStart: last,
    likely: addDays(last, likely),
    earliest: addDays(last, earliest),
    latest: addDays(last, latest),
    cyclesUsed: history.usableLengths.length,
    typicalLength: Math.round(dist.quantile(0.5)),
    dayOfCycle: elapsed + 1,
    lateBeyondRange: elapsed > originalLatest,
    adjustedForLate: adjust,
    veryLongCycles: history.veryLong,
  };
}
