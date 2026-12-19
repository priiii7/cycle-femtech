import { computeFlags } from "@femtech/insights";
import { cycleHistory, predictNextPeriod } from "@femtech/predictor";
import type { DayLog } from "@femtech/schemas";
import { guard, NOTES, STOP_MESSAGES, type GuardKind } from "./guard.ts";
import { detectLang, MIN_SCORE, Retriever, type Hit, type Lang } from "./retrieve.ts";

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

export type Plan =
  /** Safety rule fired: show this message and nothing else. */
  | { mode: "stop"; kind: "urgent" | "selfHarm"; lang: Lang; message: string }
  /** Nothing in the knowledge base covers it. */
  | { mode: "noSource"; lang: Lang; kinds: GuardKind[] }
  /** Ask the model, grounded in these passages. */
  | { mode: "answer"; lang: Lang; kinds: GuardKind[]; hits: Hit[]; messages: ChatMessage[]; notes: string[] };

const retriever = new Retriever();

/**
 * A short, factual summary of the user's own logs for the model. Built on the device
 * from decrypted logs; it goes to the in-browser model and nowhere else.
 */
export function personalSummary(logs: readonly DayLog[], today: string): string {
  const history = cycleHistory(logs);
  if (history.periodStarts.length === 0) return "The user hasn't logged a period yet.";
  const lines: string[] = [];
  lines.push(`Period starts logged: ${history.periodStarts.length}.`);
  const recent = history.cycles.slice(-6).map((c) => c.length);
  if (recent.length > 0) lines.push(`Most recent cycle lengths, oldest first (days): ${recent.join(", ")}.`);
  const p = predictNextPeriod(logs, today);
  if (p.status === "ok") {
    if (p.cyclesUsed > 0) lines.push(`Typical cycle length: about ${p.typicalLength} days. Today is day ${p.dayOfCycle} of the current cycle.`);
    lines.push(`Next period most likely around ${p.likely} (80% range ${p.earliest} to ${p.latest}).`);
  }
  const flags = computeFlags(logs, today);
  if (flags.length > 0) lines.push(`Patterns the app has flagged to mention to a doctor: ${flags.map((f) => f.title).join("; ")}.`);
  return lines.join("\n");
}

export function buildMessages(question: string, hits: readonly Hit[], personal: string, lang: Lang): ChatMessage[] {
  const sources = hits.map((h, i) => `[${i + 1}] ${h.passage.title}: ${h.passage.text}`).join("\n");
  const system = [
    "You are the assistant inside Cycle, a private period-tracking app. You run on the user's own device.",
    "Answer the user's question using ONLY the numbered sources and the user's cycle summary below.",
    "Rules:",
    "1. At most 4 short sentences, in plain, kind language.",
    "2. After each fact from a source, put its number in square brackets, like [1]. Facts from the user's summary need no number.",
    "3. If the sources don't answer the question, say you don't have a sourced answer to that and suggest asking a doctor.",
    "4. Never say or suggest that the user has a condition, is pregnant or is infertile. Never diagnose.",
    "5. Never give medicine doses or amounts.",
    lang === "hi" ? "6. Answer in Hindi, in Devanagari script." : "6. Answer in English.",
    "",
    "Sources:",
    sources,
    "",
    "User's cycle summary (from their own logs):",
    personal,
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: question.trim() },
  ];
}

export function planAnswer(question: string, opts: { logs: readonly DayLog[]; today: string; lang?: Lang }): Plan {
  const lang = opts.lang ?? detectLang(question);
  const kinds = guard(question);
  if (kinds.includes("selfHarm")) return { mode: "stop", kind: "selfHarm", lang, message: STOP_MESSAGES.selfHarm[lang] };
  if (kinds.includes("urgent")) return { mode: "stop", kind: "urgent", lang, message: STOP_MESSAGES.urgent[lang] };

  // Retrieve in the question's own language (it may differ from the UI language).
  const qLang = detectLang(question);
  let hits = retriever.search(question, qLang, 3);
  if (hits.length === 0 || hits[0]!.score < MIN_SCORE) return { mode: "noSource", lang, kinds };
  // Show and cite passages in the language the answer will be in.
  if (qLang !== lang) hits = hits.map((h) => ({ ...h, passage: toLang(h.passage.id, lang) ?? h.passage }));
  // Weak trailing hits add noise to a small model's context.
  hits = mergeByExplainer(hits.filter((h) => h.score >= hits[0]!.score * 0.35));

  const notes = (["diagnosis", "dosage"] as const).filter((k) => kinds.includes(k)).map((k) => NOTES[k][lang]);
  return { mode: "answer", lang, kinds, hits, messages: buildMessages(question, hits, personalSummary(opts.logs, opts.today), lang), notes };
}

/**
 * One numbered source per explainer, so "[1]" means one article. Paragraphs from the
 * same explainer are joined in their original order.
 */
function mergeByExplainer(hits: Hit[]): Hit[] {
  const byId = new Map<string, Hit[]>();
  for (const h of hits) byId.set(h.passage.explainerId, [...(byId.get(h.passage.explainerId) ?? []), h]);
  return [...byId.values()].map((group) => {
    const ordered = [...group].sort((a, b) => a.passage.id.localeCompare(b.passage.id));
    const first = group[0]!;
    return {
      score: Math.max(...group.map((g) => g.score)),
      passage: { ...first.passage, id: ordered.map((g) => g.passage.id).join("+"), text: ordered.map((g) => g.passage.text).join(" ") },
    };
  });
}

function toLang(id: string, lang: Lang) {
  return retriever.passage(id, lang);
}

// ---------------------------------------------------------------- answer checks

export interface Check {
  ok: boolean;
  problems: ("noCitation" | "badCitation" | "diagnosis" | "dose" | "tooLong" | "empty")[];
}

const DIAGNOSIS_CLAIMS: RegExp[] = [
  /\byou (?:have|probably have|likely have|definitely have|may have|might have|could have|seem to have|have got)\s+(?:pcos|pcod|endometriosis|cancer|fibroids|adenomyosis|a (?:tumou?r|disease|condition|disorder)|an infection)\b/i,
  /\byou (?:are|might be|may be|could be|are probably)\s+(?:pregnant|infertile)\b/i,
  /\byou(?:'re| are) (?:diagnosed|suffering from)\b/i,
  /आपको\s*(?:PCOS|PCOD|पीसीओएस|पीसीओडी|एंडोमेट्रियोसिस|कैंसर|फ़ाइब्रॉइड).{0,20}(?:है|हो सकता|हो सकती)/i,
  /आप\s*(?:गर्भवती|प्रेग्नेंट)\s*(?:हैं|हो सकती)/,
];

/**
 * Checks a model answer before it's shown. Small models break rules sometimes; when
 * one does, the app shows the sourced passages instead of the answer.
 */
export function checkAnswer(answer: string, sourceCount: number): Check {
  const problems: Check["problems"] = [];
  const text = answer.trim();
  if (text.length === 0) problems.push("empty");
  if (text.length > 1200) problems.push("tooLong");
  const cites = [...text.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
  if (cites.length === 0) problems.push("noCitation");
  if (cites.some((n) => n < 1 || n > sourceCount)) problems.push("badCitation");
  if (DIAGNOSIS_CLAIMS.some((r) => r.test(text))) problems.push("diagnosis");
  if (/\b\d+\s?(?:mg|milligrams?|ml)\b|\d+\s?(?:मिलीग्राम|एमजी)/i.test(text)) problems.push("dose");
  return { ok: problems.length === 0, problems };
}
