import { EXPLAINERS, type Explainer } from "./knowledge.ts";

export type Lang = "en" | "hi";

/** One paragraph of an explainer: the unit the assistant retrieves and cites. */
export interface Passage {
  /** e.g. "pcos#2" */
  id: string;
  explainerId: string;
  title: string;
  text: string;
  lang: Lang;
  sources: Explainer["sources"];
}

export interface Hit {
  passage: Passage;
  score: number;
}

export function detectLang(text: string): Lang {
  return /[\u0900-\u097F]/.test(text) ? "hi" : "en";
}

export function buildPassages(explainers: readonly Explainer[] = EXPLAINERS): Passage[] {
  const out: Passage[] = [];
  for (const e of explainers) {
    for (const lang of ["en", "hi"] as const) {
      e.body[lang].forEach((text, i) => {
        out.push({ id: `${e.id}#${i}`, explainerId: e.id, title: e.title[lang], text, lang, sources: e.sources });
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- tokenising

const STOP_EN = new Set(
  "a an and are as at be been but by can could do does did for from had has have how i i'm if in into is it its just me my of on or our so than that the their them then there these they this to too was we what when where which who why will with would you your about am any after before up down out over very more most much many get got also just should work works way thing things let lets tell know please".split(
    " ",
  ),
);
const STOP_HI = new Set(
  "है हैं था थी थे हो होता होती होते के की का को में से पर और या भी तो ही क्या कैसे कब क्यों कौन मेरा मेरी मेरे मुझे मैं आप आपका आपकी यह वह ये वो इस उस एक कुछ नहीं ना जो कि लिए साथ बहुत ज़्यादा किसे कहते कहा जाता जाती जाते कौन सा सी वाला वाली होना हुआ हुई रहा रही रहे".split(
    " ",
  ),
);

/** Words people use that the explainers say differently. Applied to the query only. */
const SYNONYMS: Record<string, string[]> = {
  pcod: ["pcos"],
  polycystic: ["pcos"],
  cramp: ["pain"],
  cramps: ["pain"],
  hurt: ["pain"],
  hurts: ["pain"],
  painful: ["pain"],
  late: ["long", "irregular"],
  delayed: ["long", "irregular"],
  missed: ["irregular", "long"],
  miss: ["irregular", "long"],
  skipped: ["irregular", "long"],
  lasts: ["bleed", "heavy"],
  lasting: ["bleed", "heavy"],
  pregnant: ["pcos"],
  fertility: ["pcos"],
  irregular: ["irregular", "cycles"],
  bleeding: ["bleed", "heavy"],
  clots: ["clot", "heavy"],
  clot: ["heavy"],
  pad: ["pad", "heavy"],
  pads: ["pad", "heavy"],
  tampon: ["heavy"],
  normal: ["normal", "range"],
  length: ["days", "cycle"],
  long: ["long", "days"],
  short: ["shorter", "days"],
  encrypted: ["encrypt", "privacy"],
  encryption: ["encrypt", "privacy"],
  private: ["privacy"],
  safe: ["privacy", "encrypt"],
  data: ["data", "privacy"],
  share: ["share", "link"],
  hair: ["hair", "androgen"],
  acne: ["acne", "androgen"],
  weight: ["weight", "bmi"],
  thin: ["bmi", "weight"],
  relief: ["help"],
  remedy: ["help"],
  remedies: ["help"],
  painkiller: ["painkiller"],
  // Hindi
  "पीसीओडी": ["pcos"],
  "पीसीओएस": ["pcos"],
  "पीसीओ": ["pcos"],
  "देर": ["लंबी", "अनियमित"],
  "लेट": ["लंबी", "अनियमित"],
  "मरोड़": ["दर्द"],
  "ऐंठन": ["दर्द"],
  "खून": ["रक्तस्राव", "खून"],
  "थक्के": ["थक्के", "रक्तस्राव"],
  "सुरक्षित": ["एन्क्रिप्ट", "निजता"],
  "डेटा": ["डेटा", "एन्क्रिप्ट"],
  "बाल": ["बाल"],
  "मुँहासे": ["मुँहासे"],
};

const NO_STEM = new Set(["pcos", "pcod", "endometriosis", "always", "this", "has", "was", "does", "is"]);

function stemEn(t: string): string {
  if (NO_STEM.has(t)) return t;
  if (t.length > 5 && t.endsWith("ies")) return t.slice(0, -3) + "y";
  if (t.length > 5 && t.endsWith("ing")) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith("ed")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

export function tokenize(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const out: string[] = [];
  for (const w of words) {
    if (STOP_EN.has(w) || STOP_HI.has(w)) continue;
    if (w.length < 2) continue;
    out.push(/[a-z]/.test(w) ? stemEn(w) : w);
  }
  return out;
}

function expandQuery(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const extra: string[] = [];
  for (const w of words) for (const s of SYNONYMS[w] ?? []) extra.push(...tokenize(s));
  return [...tokenize(text), ...extra];
}

// ---------------------------------------------------------------- BM25

const K1 = 1.2;
const B = 0.75;
/** Below this the question isn't covered by the knowledge base. Tuned on the eval set. */
export const MIN_SCORE = 2;

export class Retriever {
  private docs: { passage: Passage; tf: Map<string, number>; len: number }[];
  private df = new Map<string, number>();
  private avgLen: number;

  constructor(passages: readonly Passage[] = buildPassages()) {
    this.docs = passages.map((passage) => {
      // The title counts twice: it says what the paragraph is about.
      const tokens = [...tokenize(passage.title), ...tokenize(passage.title), ...tokenize(passage.text)];
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      return { passage, tf, len: tokens.length };
    });
    for (const d of this.docs) for (const t of d.tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.avgLen = this.docs.reduce((a, d) => a + d.len, 0) / Math.max(1, this.docs.length);
  }

  passage(id: string, lang: Lang): Passage | undefined {
    return this.docs.find((d) => d.passage.id === id && d.passage.lang === lang)?.passage;
  }

  /** Top passages in the given language, best first. */
  search(query: string, lang: Lang, k = 3): Hit[] {
    const terms = expandQuery(query);
    const docs = this.docs.filter((d) => d.passage.lang === lang);
    const n = docs.length;
    const hits: Hit[] = [];
    for (const d of docs) {
      let score = 0;
      for (const t of new Set(terms)) {
        const f = d.tf.get(t);
        if (!f) continue;
        const df = docs.reduce((a, x) => a + (x.tf.has(t) ? 1 : 0), 0);
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
        const weight = terms.filter((x) => x === t).length;
        score += weight * idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.len) / this.avgLen)));
      }
      if (score > 0) hits.push({ passage: d.passage, score });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, k);
  }
}
