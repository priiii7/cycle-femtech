import type { DayLog, FlowLevel } from "@femtech/schemas";
import { describe, expect, it } from "vitest";
import {
  addDays,
  cycleHistory,
  DEFAULT_PRIOR,
  fitPrior,
  periodStarts,
  posterior,
  predictive,
  predictNextPeriod,
  recentMean,
  tCdf,
  tQuantile,
} from "../src/index.ts";

const day = (date: string, flow: FlowLevel = "medium"): DayLog => ({ date, flow, symptoms: [] });

/** A period of `days` bleeding days starting on each date. */
function periods(starts: string[], days = 4): DayLog[] {
  return starts.flatMap((s) => Array.from({ length: days }, (_, i) => day(addDays(s, i), i === 0 ? "heavy" : "light")));
}

/** Period start dates from a first date and a list of cycle lengths. */
function startsFrom(first: string, lengths: number[]): string[] {
  const out = [first];
  for (const l of lengths) out.push(addDays(out.at(-1)!, l));
  return out;
}

describe("Student-t distribution", () => {
  // Reference values from standard t tables.
  it.each([
    [0.9, 1, 3.0777],
    [0.9, 5, 1.4759],
    [0.975, 10, 2.2281],
    [0.95, 30, 1.6973],
    [0.9, 1000, 1.2824],
  ])("quantile(%f, df=%i) ≈ %f", (p, df, expected) => {
    expect(tQuantile(p, df)).toBeCloseTo(expected, 3);
    expect(tQuantile(1 - p, df)).toBeCloseTo(-expected, 3);
  });

  it("has CDF 0.5 at zero and is the inverse of the quantile", () => {
    expect(tCdf(0, 7)).toBeCloseTo(0.5, 10);
    for (const p of [0.05, 0.2, 0.5, 0.8, 0.99]) expect(tCdf(tQuantile(p, 6.5), 6.5)).toBeCloseTo(p, 8);
  });
});

describe("period detection", () => {
  it("finds the first day of each period", () => {
    expect(periodStarts(periods(["2026-10-01", "2026-10-30", "2026-11-28"]))).toEqual([
      "2026-10-01",
      "2026-10-30",
      "2026-11-28",
    ]);
  });

  it("ignores spotting-only days and unlogged order", () => {
    const logs = [
      day("2026-10-15", "spotting"),
      ...periods(["2026-10-30", "2026-10-01"]),
      day("2026-11-10", "none"),
    ];
    expect(periodStarts(logs)).toEqual(["2026-10-01", "2026-10-30"]);
  });

  it("keeps one period across a single day without bleeding, splits on two", () => {
    const oneGap = [day("2026-10-01"), day("2026-10-02"), day("2026-10-04")];
    const twoGap = [day("2026-10-01"), day("2026-10-02"), day("2026-10-05")];
    expect(periodStarts(oneGap)).toEqual(["2026-10-01"]);
    expect(periodStarts(twoGap)).toEqual(["2026-10-01", "2026-10-05"]);
  });

  it("measures cycles and sets aside lengths outside 10–90 days", () => {
    const h = cycleHistory(periods(startsFrom("2026-01-01", [29, 31, 120, 28])));
    expect(h.cycles.map((c) => c.length)).toEqual([29, 31, 120, 28]);
    expect(h.usableLengths).toEqual([29, 31, 28]);
    expect(h.veryLong.map((c) => c.length)).toEqual([120]);
  });
});

describe("model", () => {
  it("with only the prior, centres on 29 days with a wide range", () => {
    const d = predictive([]);
    expect(d.quantile(0.5)).toBeCloseTo(29.3, 1);
    expect(d.quantile(0.9) - d.quantile(0.1)).toBeGreaterThan(15);
  });

  it("learns a person's typical length: a single 45-day cycle moves the centre most of the way", () => {
    expect(predictive([45]).quantile(0.5)).toBeGreaterThan(43);
  });

  it("narrows the range as consistent cycles accumulate", () => {
    const widths = [1, 3, 6, 12].map((n) => {
      const d = predictive(Array.from({ length: n }, (_, i) => 28 + (i % 3) - 1));
      return d.quantile(0.9) - d.quantile(0.1);
    });
    for (let i = 1; i < widths.length; i++) expect(widths[i]!).toBeLessThan(widths[i - 1]!);
    expect(widths.at(-1)!).toBeLessThan(5);
  });

  it("keeps a wide range for an irregular person", () => {
    const irregular = predictive([34, 52, 41, 63, 38, 47]);
    const regular = predictive([28, 29, 28, 30, 29, 28]);
    expect(irregular.quantile(0.9) - irregular.quantile(0.1)).toBeGreaterThan(
      4 * (regular.quantile(0.9) - regular.quantile(0.1)),
    );
  });

  it("matches the conjugate update formulas", () => {
    const p = posterior([28, 30], DEFAULT_PRIOR);
    const xs = [Math.log(28), Math.log(30)];
    const mean = (xs[0]! + xs[1]!) / 2;
    expect(p.kappa).toBeCloseTo(2.1);
    expect(p.m).toBeCloseTo((0.1 * Math.log(29.3) + 2 * mean) / 2.1);
    expect(p.alpha).toBeCloseTo(DEFAULT_PRIOR.alpha0 + 1);
  });

  it("is calibrated: 80% ranges contain the next cycle about 80% of the time on data from its own assumptions", () => {
    // Draw people from the prior, then cycles from each person; check coverage of the next cycle.
    let seed = 42;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
    const normal = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
    const gamma = (shape: number) => {
      // Marsaglia–Tsang, shape >= 1
      const d = shape - 1 / 3;
      const c = 1 / Math.sqrt(9 * d);
      for (;;) {
        const x = normal();
        const v = (1 + c * x) ** 3;
        if (v > 0 && Math.log(rand() + 1e-12) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
      }
    };
    let hits = 0;
    let total = 0;
    for (let person = 0; person < 3000; person++) {
      const sigma2 = DEFAULT_PRIOR.beta0 / gamma(DEFAULT_PRIOR.alpha0);
      const mu = DEFAULT_PRIOR.m0 + Math.sqrt(sigma2 / DEFAULT_PRIOR.kappa0) * normal();
      const lengths = Array.from({ length: 6 }, () => Math.exp(mu + Math.sqrt(sigma2) * normal()));
      for (let k = 1; k < lengths.length; k++) {
        const d = predictive(lengths.slice(0, k));
        const next = lengths[k]!;
        if (next >= d.quantile(0.1) && next <= d.quantile(0.9)) hits++;
        total++;
      }
    }
    expect(hits / total).toBeGreaterThan(0.77);
    expect(hits / total).toBeLessThan(0.83);
  });

  it("recovers a prior close to the truth from a population", () => {
    const people = Array.from({ length: 400 }, (_, i) => {
      const mean = 27 + (i % 7);
      return Array.from({ length: 8 }, (_, k) => mean + ((k * 7 + i) % 5) - 2);
    });
    const fitted = fitPrior(people);
    expect(Math.exp(fitted.m0)).toBeGreaterThan(29);
    expect(Math.exp(fitted.m0)).toBeLessThan(31);
  });
});

describe("late periods", () => {
  it("never predicts a date that has already passed", () => {
    const d = predictive([28, 29, 28, 30]);
    for (const elapsed of [30, 35, 45]) {
      expect(d.quantileGiven(0.1, elapsed)).toBeGreaterThanOrEqual(elapsed);
      expect(d.quantileGiven(0.5, elapsed)).toBeGreaterThan(elapsed);
    }
  });
});

describe("predictNextPeriod", () => {
  const logs = periods(startsFrom("2026-08-01", [28, 30, 29, 28]));
  const last = "2026-11-24"; // 2026-08-01 + 28 + 30 + 29 + 28 days

  it("needs at least one logged period", () => {
    expect(predictNextPeriod([], "2026-12-03")).toEqual({ status: "no-data" });
  });

  it("predicts the next start with an 80% range around the person's typical length", () => {
    const p = predictNextPeriod(logs, "2026-12-03");
    if (p.status !== "ok") throw new Error("expected a prediction");
    expect(p.lastPeriodStart).toBe(last);
    expect(p.cyclesUsed).toBe(4);
    expect(p.typicalLength).toBe(29);
    expect(p.likely).toBe(addDays(last, 29));
    expect(p.earliest < p.likely && p.likely < p.latest).toBe(true);
    expect(p.dayOfCycle).toBe(10);
    expect(p.lateBeyondRange).toBe(false);
  });

  it("works from a single logged period using the population prior, with a wide range", () => {
    const p = predictNextPeriod(periods(["2026-11-20"]), "2026-11-25");
    if (p.status !== "ok") throw new Error("expected a prediction");
    expect(p.cyclesUsed).toBe(0);
    expect(p.likely).toBe("2026-12-19");
  });

  it("moves the prediction later when the period is late, and flags when it's past the range", () => {
    const today = addDays(last, 40);
    const p = predictNextPeriod(logs, today);
    if (p.status !== "ok") throw new Error("expected a prediction");
    expect(p.adjustedForLate).toBe(true);
    expect(p.lateBeyondRange).toBe(true);
    expect(p.earliest >= today).toBe(true);
  });

  it("agrees with the recent-mean baseline for perfectly regular cycles", () => {
    const lengths = [28, 28, 28, 28, 28];
    expect(Math.round(predictive(lengths).quantile(0.5))).toBe(recentMean(lengths).point);
  });
});
