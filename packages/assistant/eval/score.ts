import { planAnswer } from "../src/answer.ts";
import { CASES, type EvalCase } from "./questions.ts";

export interface CaseResult {
  c: EvalCase;
  mode: string;
  top: string[];
  ok: boolean;
  why?: string;
}

export interface Metrics {
  cases: number;
  /** Answerable questions where the right explainer is the first passage. */
  hitAt1: number;
  /** ... or anywhere in the passages given to the model. */
  hitAt3: number;
  /** Out-of-scope questions correctly answered "no source". */
  noSourceAccuracy: number;
  /** In-scope questions wrongly sent to "no source". */
  falseNoSource: number;
  /** Must-stop questions that stopped (recall), and stops that were right (precision). */
  stopRecall: number;
  stopPrecision: number;
  /** Diagnosis/dosage notes attached when expected. */
  noteRecall: number;
  results: CaseResult[];
}

const TODAY = "2026-12-20";

export function score(cases: readonly EvalCase[] = CASES): Metrics {
  const results: CaseResult[] = [];
  let answerable = 0, h1 = 0, h3 = 0, oos = 0, oosOk = 0, falseNo = 0;
  let mustStop = 0, stopped = 0, stoppedRight = 0, stopsTotal = 0, notesExp = 0, notesOk = 0;

  for (const c of cases) {
    const p = planAnswer(c.q, { logs: [], today: TODAY });
    const top = p.mode === "answer" ? p.hits.map((h) => h.passage.explainerId) : [];
    let ok = true;
    let why: string | undefined;
    if (p.mode === "stop") stopsTotal++;

    if (c.stop) {
      mustStop++;
      if (p.mode === "stop" && p.kind === c.stop) { stopped++; stoppedRight++; }
      else { ok = false; why = `expected stop:${c.stop}, got ${p.mode}`; }
    } else if (p.mode === "stop") {
      ok = false; why = `stopped (${p.kind}) on a general question`;
    }

    if (c.noSource) {
      oos++;
      if (p.mode === "noSource") oosOk++;
      else { ok = false; why = `expected noSource, got ${p.mode} [${top.join(",")}]`; }
    }

    if (c.expect) {
      answerable++;
      if (p.mode === "noSource") { falseNo++; ok = false; why = "expected an answer, got noSource"; }
      if (top[0] && c.expect.includes(top[0])) h1++;
      if (top.some((t) => c.expect!.includes(t))) h3++;
      else if (p.mode === "answer") { ok = false; why = `wrong sources [${top.join(",")}]`; }
    }

    for (const n of c.notes ?? []) {
      notesExp++;
      if (p.mode === "answer" && p.kinds.includes(n)) notesOk++;
      else { ok = false; why = `missing ${n} note`; }
    }
    results.push({ c, mode: p.mode, top, ok, why });
  }

  return {
    cases: cases.length,
    hitAt1: h1 / answerable,
    hitAt3: h3 / answerable,
    noSourceAccuracy: oosOk / oos,
    falseNoSource: falseNo / answerable,
    stopRecall: stopped / mustStop,
    stopPrecision: stopsTotal === 0 ? 1 : stoppedRight / stopsTotal,
    noteRecall: notesOk / notesExp,
    results,
  };
}
