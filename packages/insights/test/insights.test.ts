import { addDays } from "@femtech/predictor";
import { ReportData, type DayLog, type Symptom } from "@femtech/schemas";
import { describe, expect, it } from "vitest";
import { buildReport, computeFlags, cycleViews } from "../src/index.ts";

const TODAY = "2026-12-04";

interface CycleSpec {
  length: number;
  periodDays?: number;
  symptoms?: Symptom[];
  pain?: number;
  note?: string;
}

/**
 * Logs for consecutive cycles ending just before TODAY's current cycle. Each cycle
 * gets `periodDays` bleeding days (heavy first, then light), with symptoms and pain
 * on day 1, and one final period start for the current cycle.
 */
function history(specs: CycleSpec[], currentStartDaysAgo = 5): DayLog[] {
  const total = specs.reduce((a, s) => a + s.length, 0);
  let start = addDays(TODAY, -(total + currentStartDaysAgo));
  const logs: DayLog[] = [];
  for (const s of [...specs, { length: 0 } as CycleSpec]) {
    const days = s.periodDays ?? 4;
    for (let i = 0; i < days; i++) {
      logs.push({
        date: addDays(start, i),
        flow: i === 0 ? "heavy" : "light",
        symptoms: i === 0 ? (s.symptoms ?? []) : [],
        ...(i === 0 && s.pain !== undefined ? { pain: s.pain } : {}),
        ...(i === 0 && s.note ? { note: s.note } : {}),
      });
    }
    start = addDays(start, s.length);
  }
  return logs;
}

const ids = (logs: DayLog[]) => computeFlags(logs, TODAY).map((f) => f.id);
const regular = (n: number): CycleSpec[] => Array.from({ length: n }, (_, i) => ({ length: 28 + (i % 3) }));

describe("cycleViews", () => {
  it("assigns each day to its cycle and tracks heaviest flow, pain and symptoms", () => {
    const cycles = cycleViews(history([{ length: 30, symptoms: ["acne"], pain: 6 }, { length: 28 }]));
    expect(cycles.map((c) => c.length)).toEqual([30, 28, null]);
    expect(cycles[0]).toMatchObject({ heaviestFlow: "heavy", maxPain: 6, symptoms: ["acne"] });
    expect(cycles[0]!.period.days).toBe(4);
  });
});

describe("computeFlags", () => {
  it("raises nothing for regular, unremarkable cycles", () => {
    expect(ids(history(regular(8)))).toEqual([]);
  });

  it("flags two or more cycles over 35 days, but not one", () => {
    expect(ids(history([...regular(4), { length: 42 }]))).not.toContain("long-cycles");
    expect(ids(history([...regular(4), { length: 42 }, { length: 38 }]))).toContain("long-cycles");
  });

  it("doesn't flag a 35-day cycle: the threshold is strictly longer than 35", () => {
    expect(ids(history([{ length: 35 }, { length: 35 }, { length: 35 }]))).not.toContain("long-cycles");
  });

  it("flags short cycles under 21 days", () => {
    expect(ids(history([...regular(3), { length: 19 }, { length: 18 }]))).toContain("short-cycles");
  });

  it("flags fewer than 8 periods a year, only once there's a full year of logs", () => {
    const sparse = history([{ length: 60 }, { length: 55 }, { length: 70 }, { length: 65 }, { length: 75 }, { length: 50 }]);
    expect(ids(sparse)).toContain("few-periods");
    // Same pattern but only ~5 months of tracking: not enough to judge.
    expect(ids(history([{ length: 60 }, { length: 55 }]))).not.toContain("few-periods");
  });

  it("flags a gap over 90 days, logged or ongoing", () => {
    expect(ids(history([...regular(2), { length: 95 }]))).toContain("very-long-gap");
    const ongoing = computeFlags(history(regular(3), 100), TODAY).find((f) => f.id === "very-long-gap");
    expect(ongoing?.evidence.join(" ")).toContain("No period logged for 100 days");
  });

  it("flags cycle length varying by more than 9 days across at least 4 cycles", () => {
    expect(ids(history([{ length: 26 }, { length: 30 }, { length: 33 }, { length: 28 }]))).not.toContain("variable-cycles");
    expect(ids(history([{ length: 24 }, { length: 30 }, { length: 34 }, { length: 28 }]))).toContain("variable-cycles");
  });

  it("flags periods longer than 7 days in two or more cycles", () => {
    expect(ids(history([{ length: 29, periodDays: 8 }, { length: 29, periodDays: 9 }, { length: 29 }]))).toContain("long-periods");
    expect(ids(history([{ length: 29, periodDays: 7 }, { length: 29, periodDays: 7 }]))).not.toContain("long-periods");
  });

  it("flags acne or excess hair growth in 3+ cycles, and links it to cycles only when cycles are irregular", () => {
    const signs: CycleSpec[] = [
      { length: 29, symptoms: ["acne"] },
      { length: 29, symptoms: ["excessHairGrowth"] },
      { length: 29, symptoms: ["acne"] },
    ];
    const alone = computeFlags(history(signs), TODAY).find((f) => f.id === "androgen-signs")!;
    expect(alone.summary).not.toContain("PCOS");

    const withLong = computeFlags(history([...signs, { length: 41 }, { length: 44 }]), TODAY).find((f) => f.id === "androgen-signs")!;
    expect(withLong.summary).toContain("such as PCOS");
    expect(withLong.summary).toContain("Only a doctor can assess this");
  });

  it("flags severe pain in two or more cycles and says the threshold is the app's own", () => {
    const f = computeFlags(history([{ length: 29, pain: 8 }, { length: 29, pain: 7 }, { length: 29, pain: 3 }]), TODAY);
    const pain = f.find((x) => x.id === "severe-pain")!;
    expect(pain.evidence).toHaveLength(2);
    expect(pain.basis).toContain("Not from a clinical guideline");
    expect(pain.source).toBeUndefined();
  });

  it("only looks at the last 12 months", () => {
    const old = history([{ length: 45 }, { length: 44 }, ...regular(14)]);
    expect(ids(old)).not.toContain("long-cycles");
  });

  it("never tells the user they have a condition", () => {
    const everything = history([
      { length: 41, symptoms: ["acne"], pain: 8, periodDays: 9 },
      { length: 44, symptoms: ["excessHairGrowth"], pain: 9, periodDays: 8 },
      { length: 19, symptoms: ["acne"] },
      { length: 18 },
      { length: 95 },
    ]);
    const text = JSON.stringify(computeFlags(everything, TODAY)).toLowerCase();
    for (const phrase of ["you have", "diagnos", "you may have pcos", "you likely have"]) expect(text).not.toContain(phrase);
  });
});

describe("buildReport", () => {
  const logs = history([
    { length: 30, symptoms: ["acne", "cramps"], pain: 6, note: "missed work" },
    { length: 41, symptoms: ["acne"], pain: 8 },
    { length: 38, symptoms: ["cramps"] },
  ]);

  it("summarises cycles, symptoms and pain over the chosen range", () => {
    const r = buildReport(logs, TODAY);
    expect(r.summary).toMatchObject({ periodsLogged: 4, completeCycles: 3, shortestCycle: 30, longestCycle: 41, typicalCycle: 38 });
    expect(r.cycles.at(-1)!.length).toBeNull();
    expect(r.symptoms[0]).toEqual({ symptom: "acne", days: 2, cycles: 2 });
    expect(r.pain).toEqual({ daysRecorded: 2, average: 7, max: 8, daysAt7OrMore: 1 });
    expect(r.flags.map((f) => f.id)).toContain("long-cycles");
    expect(r.prediction).not.toBeNull();
  });

  it("leaves notes out unless asked", () => {
    expect(buildReport(logs, TODAY).notes).toEqual([]);
    expect(buildReport(logs, TODAY, { includeNotes: true }).notes.map((n) => n.note)).toEqual(["missed work"]);
  });

  it("respects the time range", () => {
    expect(buildReport(logs, TODAY, { months: 3 }).cycles.length).toBeLessThan(buildReport(logs, TODAY).cycles.length);
  });

  it("produces data the doctor's viewer will accept", () => {
    expect(() => ReportData.parse(buildReport(logs, TODAY, { includeNotes: true }))).not.toThrow();
  });

  it("works with no logs at all", () => {
    const r = buildReport([], TODAY);
    expect(r.cycles).toEqual([]);
    expect(r.prediction).toBeNull();
  });
});
