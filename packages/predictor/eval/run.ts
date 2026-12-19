/**
 * Walk-forward evaluation: for every test user and every cycle after their first,
 * predict that cycle's length using only the cycles before it, the way the app
 * would have at the time. Writes eval/results/predictions.csv and metrics.json.
 *
 *   npm run eval -w @femtech/predictor
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import {
  calendar28,
  DEFAULT_PRIOR,
  fitPrior,
  MAX_CYCLE_DAYS,
  MIN_CYCLE_DAYS,
  predictive,
  PRIOR_V1,
  recentMean,
  type IntervalPrediction,
  type Prior,
} from "../src/index.ts";
import { SIM_CONFIG, simulateUsers, type SimulatedUser } from "./simulate.ts";

const USERS = 4000;
const SEED = 2026;
const OUT = join(dirname(fileURLToPath(import.meta.url)), "results");

const usable = (ls: number[]) => ls.filter((l) => l >= MIN_CYCLE_DAYS && l <= MAX_CYCLE_DAYS);

function bayes(prior: Prior) {
  return (history: number[]): IntervalPrediction => {
    const d = predictive(history, prior);
    return { point: d.quantile(0.5), low: d.quantile(0.1), high: d.quantile(0.9) };
  };
}

// Split by user, never by cycle, so no person appears in both sets.
const all = simulateUsers(USERS, SEED);
const train = all.filter((u) => u.id % 2 === 0);
const test = all.filter((u) => u.id % 2 === 1);
const fitted = fitPrior(train.map((u) => usable(u.observed)));

const models: Record<string, (h: number[]) => IntervalPrediction> = {
  calendar_28: () => calendar28(),
  recent_mean_3: (h) => recentMean(h),
  bayes_v1_prior: bayes(PRIOR_V1),
  bayes_default_prior: bayes(DEFAULT_PRIOR),
  bayes_fitted_prior: bayes(fitted),
};

interface Row {
  user: number;
  profile: SimulatedUser["profile"];
  history: number;
  actual: number;
  model: string;
  point: number;
  low: number;
  high: number;
}

const rows: Row[] = [];
for (const u of test) {
  for (let k = 1; k < u.observed.length; k++) {
    const history = usable(u.observed.slice(0, k));
    const actual = u.observed[k]!;
    for (const [name, predict] of Object.entries(models)) {
      const p = predict(history);
      rows.push({ user: u.id, profile: u.profile, history: history.length, actual, model: name, ...p });
    }
  }
}

// ---------- summary metrics ----------

function summarise(subset: Row[]) {
  const out: Record<string, { n: number; mae: number; medianAe: number; within3: number; coverage80: number; meanWidth: number }> = {};
  for (const name of Object.keys(models)) {
    const rs = subset.filter((r) => r.model === name);
    const errs = rs.map((r) => Math.abs(r.point - r.actual)).sort((a, b) => a - b);
    out[name] = {
      n: rs.length,
      mae: errs.reduce((a, b) => a + b, 0) / errs.length,
      medianAe: errs[Math.floor(errs.length / 2)]!,
      within3: errs.filter((e) => e <= 3).length / errs.length,
      coverage80: rs.filter((r) => r.actual >= r.low && r.actual <= r.high).length / rs.length,
      meanWidth: rs.reduce((a, r) => a + (r.high - r.low), 0) / rs.length,
    };
  }
  return out;
}

// Time a prediction the way the app makes one: posterior + three quantiles.
const sample = test.slice(0, 200).map((u) => usable(u.observed));
const t0 = performance.now();
let reps = 0;
for (let i = 0; i < 20; i++) for (const h of sample) {
  const d = predictive(h);
  d.quantile(0.1);
  d.quantile(0.5);
  d.quantile(0.9);
  reps++;
}
const msPerPrediction = (performance.now() - t0) / reps;

const metrics = {
  generatedAt: new Date().toISOString(),
  data: "SIMULATED: see eval/simulate.ts for assumptions and sources",
  seed: SEED,
  users: { total: all.length, train: train.length, test: test.length },
  simulation: SIM_CONFIG,
  predictions: rows.length / Object.keys(models).length,
  priors: { v1: PRIOR_V1, default: DEFAULT_PRIOR, fitted },
  overall: summarise(rows),
  byProfile: Object.fromEntries(
    (["regular", "moderately_irregular", "pcos_like"] as const).map((p) => [p, summarise(rows.filter((r) => r.profile === p))]),
  ),
  msPerPrediction,
};

mkdirSync(OUT, { recursive: true });
const header = "user,profile,history,actual,model,point,low,high";
writeFileSync(
  join(OUT, "predictions.csv"),
  [header, ...rows.map((r) => [r.user, r.profile, r.history, r.actual, r.model, r.point.toFixed(3), r.low.toFixed(3), r.high.toFixed(3)].join(","))].join("\n") + "\n",
);
writeFileSync(join(OUT, "metrics.json"), JSON.stringify(metrics, null, 2) + "\n");

const fmt = (m: (typeof metrics.overall)[string]) =>
  `MAE ${m.mae.toFixed(2)}d  within±3 ${(m.within3 * 100).toFixed(0)}%  80%-coverage ${(m.coverage80 * 100).toFixed(1)}%  width ${m.meanWidth.toFixed(1)}d`;
console.log(`${metrics.predictions} walk-forward predictions on ${test.length} test users (simulated)\n`);
for (const [scope, table] of [["overall", metrics.overall], ...Object.entries(metrics.byProfile)] as const) {
  console.log(`== ${scope}`);
  for (const [name, m] of Object.entries(table)) console.log(`  ${name.padEnd(20)} ${fmt(m)}`);
}
console.log(`\n${msPerPrediction.toFixed(3)} ms per prediction`);
