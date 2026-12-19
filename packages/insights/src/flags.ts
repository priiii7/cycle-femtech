import { addDays, daysBetween, MAX_CYCLE_DAYS, MIN_CYCLE_DAYS } from "@femtech/predictor";
import type { DayLog, Flag } from "@femtech/schemas";
import { cycleViews, recent, type CycleView } from "./timeline.ts";

/**
 * Pattern flags: things worth mentioning to a doctor. They are NOT a diagnosis and
 * never name a condition as something the user has (ADR-006).
 *
 * Thresholds come from published definitions for adults at least 3 years after their
 * first period. The app doesn't know the user's age, so the UI says so.
 */

const SOURCES = {
  pcosGuideline: {
    label: "2023 International Evidence-based Guideline for PCOS",
    url: "https://www.aafp.org/afp/2024/1100/practice-guidelines-polycystic-ovary-syndrome",
  },
  figo: {
    label: "FIGO normal menstrual parameters (MSD Manual)",
    url: "https://www.merckmanuals.com/professional/multimedia/table/normal-menstrual-parameters",
  },
  cdc: {
    label: "CDC: About heavy menstrual bleeding",
    url: "https://www.cdc.gov/female-blood-disorders/about/heavy-menstrual-bleeding.html",
  },
} as const;

export const FLAG_DISCLAIMER =
  "These patterns are not a diagnosis. They're based on definitions for adults at least 3 years after their first period, and only on what has been logged.";

const fmt = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m! - 1]} ${y}`;
};
const cycleLine = (c: CycleView) => `Cycle starting ${fmt(c.start)}: ${c.length} days`;

export function computeFlags(logs: readonly DayLog[], today: string): Flag[] {
  const all = cycleViews(logs);
  const year = recent(all, today);
  const complete = year.filter((c): c is CycleView & { length: number } => c.length !== null);
  const flags: Flag[] = [];

  // 1. Long cycles (> 35 days)
  const long = complete.filter((c) => c.length > 35 && c.length <= MAX_CYCLE_DAYS);
  if (long.length >= 2) {
    flags.push({
      id: "long-cycles",
      title: "Several cycles longer than 35 days",
      summary: `${long.length} of your cycles in the last 12 months were longer than 35 days. Cycles this long are one of the patterns doctors look at when checking for irregular cycles.`,
      evidence: long.map(cycleLine),
      basis: "Irregular cycles in adults are defined as shorter than 21 days or longer than 35 days.",
      source: SOURCES.pcosGuideline,
    });
  }

  // 2. Fewer than 8 periods a year (needs a full year of tracking)
  const firstLog = [...logs].map((l) => l.date).sort()[0];
  if (firstLog && daysBetween(firstLog, today) >= 365) {
    const since = addDays(today, -365);
    const periods = all.filter((c) => c.start > since).length;
    if (periods < 8) {
      flags.push({
        id: "few-periods",
        title: "Fewer than 8 periods in the last year",
        summary: `You logged ${periods} ${periods === 1 ? "period" : "periods"} in the last 12 months. Fewer than 8 a year is a recognised sign of irregular cycles.`,
        evidence: [`Periods logged since ${fmt(addDays(since, 1))}: ${periods}`],
        basis: "Irregular cycles in adults include fewer than 8 cycles per year.",
        source: SOURCES.pcosGuideline,
      });
    }
  }

  // 3. Short cycles (< 21 days)
  const short = complete.filter((c) => c.length < 21 && c.length >= MIN_CYCLE_DAYS);
  if (short.length >= 2) {
    flags.push({
      id: "short-cycles",
      title: "Several cycles shorter than 21 days",
      summary: `${short.length} of your cycles in the last 12 months were shorter than 21 days.`,
      evidence: short.map(cycleLine),
      basis: "Irregular cycles in adults are defined as shorter than 21 days or longer than 35 days.",
      source: SOURCES.pcosGuideline,
    });
  }

  // 4. A gap of more than 90 days (logged, or ongoing now)
  const veryLong = complete.filter((c) => c.length > MAX_CYCLE_DAYS);
  const last = all.at(-1);
  const ongoing = last ? daysBetween(last.start, today) : 0;
  if (veryLong.length || ongoing > MAX_CYCLE_DAYS) {
    flags.push({
      id: "very-long-gap",
      title: "More than 90 days between periods",
      summary:
        "There's been a gap of more than 90 days between periods. That can be a missed log, but if it's real it's worth raising with a doctor.",
      evidence: [
        ...veryLong.map(cycleLine),
        ...(ongoing > MAX_CYCLE_DAYS ? [`No period logged for ${ongoing} days (since ${fmt(last!.start)})`] : []),
      ],
      basis: "Any single cycle longer than 90 days counts as irregular from one year after a first period.",
      source: SOURCES.pcosGuideline,
    });
  }

  // 5. Highly variable cycle length
  const usable = complete.filter((c) => c.length >= MIN_CYCLE_DAYS && c.length <= MAX_CYCLE_DAYS);
  if (usable.length >= 4) {
    const lengths = usable.map((c) => c.length);
    const spread = Math.max(...lengths) - Math.min(...lengths);
    if (spread > 9) {
      flags.push({
        id: "variable-cycles",
        title: "Cycle length varies a lot",
        summary: `Your cycles in the last 12 months ranged from ${Math.min(...lengths)} to ${Math.max(...lengths)} days, a difference of ${spread} days.`,
        evidence: [`Shortest ${Math.min(...lengths)} days, longest ${Math.max(...lengths)} days, over ${usable.length} cycles`],
        basis: "A difference of up to about 7–9 days between the shortest and longest cycle is considered regular.",
        source: SOURCES.figo,
      });
    }
  }

  // 6. Periods lasting more than 7 days
  const longPeriods = year.filter((c) => c.period.days > 7);
  if (longPeriods.length >= 2) {
    flags.push({
      id: "long-periods",
      title: "Periods lasting more than 7 days",
      summary: `${longPeriods.length} of your periods in the last 12 months lasted more than 7 days. Bleeding that long is worth discussing with a doctor.`,
      evidence: longPeriods.map((c) => `Period starting ${fmt(c.start)}: ${c.period.days} days`),
      basis: "Periods lasting more than 7 days are considered heavy; the CDC advises talking to a healthcare provider.",
      source: SOURCES.cdc,
    });
  }

  // 7. Acne or excess hair growth in several cycles
  const androgen = year.filter((c) => c.symptoms.includes("acne") || c.symptoms.includes("excessHairGrowth"));
  if (androgen.length >= 3) {
    const cycleFlag = flags.some((f) => ["long-cycles", "few-periods", "very-long-gap"].includes(f.id));
    flags.push({
      id: "androgen-signs",
      title: "Acne or excess hair growth in several cycles",
      summary:
        `You logged acne or excess hair growth in ${androgen.length} cycles in the last 12 months.` +
        (cycleFlag
          ? " Together with irregular cycles, these are among the signs doctors consider when assessing hormonal conditions such as PCOS. Only a doctor can assess this; it's a good reason to book a visit and bring this report."
          : ""),
      evidence: androgen.map((c) => {
        const which = ["acne", "excessHairGrowth"].filter((s) => c.symptoms.includes(s as never));
        return `Cycle starting ${fmt(c.start)}: ${which.map((s) => (s === "acne" ? "acne" : "excess hair growth")).join(", ")}`;
      }),
      basis: "The PCOS guideline lists excess hair growth (hirsutism) and severe acne as clinical signs of high androgen levels.",
      source: SOURCES.pcosGuideline,
    });
  }

  // 8. Severe pain in several cycles (app-defined threshold)
  const painful = year.filter((c) => (c.maxPain ?? 0) >= 7);
  if (painful.length >= 2) {
    flags.push({
      id: "severe-pain",
      title: "Severe pain in several cycles",
      summary: `You logged pain of 7/10 or more in ${painful.length} cycles in the last 12 months. Period pain that disrupts daily life is worth discussing with a doctor.`,
      evidence: painful.map((c) => `Cycle starting ${fmt(c.start)}: pain up to ${c.maxPain}/10`),
      basis: "App threshold: pain of 7/10 or more in two or more cycles. Not from a clinical guideline.",
    });
  }

  return flags;
}
