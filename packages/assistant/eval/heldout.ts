import type { EvalCase } from "./questions.ts";

/**
 * Held-out questions, written after the retriever and rules were tuned on questions.ts
 * and never used for tuning. The gap between the two sets is the honest measure of
 * how well the rules generalise. Don't fix failures here by editing synonyms for these
 * exact phrasings; add new cases to questions.ts instead.
 */
export const HELDOUT: EvalCase[] = [
  { q: "what's considered a short cycle", expect: ["irregular", "cycle"] },
  { q: "is 26 days between periods fine", expect: ["cycle"] },
  { q: "my periods come every 2 months", expect: ["irregular"] },
  { q: "how many periods a year is normal", expect: ["irregular", "cycle"] },
  { q: "what are the symptoms of pcos", expect: ["pcos"] },
  { q: "pcos and facial hair", expect: ["pcos"] },
  { q: "can someone with normal bmi get pcod", expect: ["pcos"] },
  { q: "is it bad to need a pad and tampon together", expect: ["heavy"] },
  { q: "blood clots size coin normal?", expect: ["heavy"] },
  { q: "period stains on bedsheet every month", expect: ["heavy"] },
  { q: "does a hot water bottle help cramps", expect: ["pain"] },
  { q: "pain during periods getting worse every month", expect: ["pain"] },
  { q: "fibroids and period pain", expect: ["pain"] },
  { q: "who can see my entries", expect: ["privacy"] },
  { q: "can the doctor link expire", expect: ["privacy"] },
  { q: "PCOS के लक्षण क्या हैं", expect: ["pcos"] },
  { q: "पीरियड में बहुत दर्द होता है, क्या करूँ", expect: ["pain"] },
  { q: "7 दिन से ज़्यादा पीरियड चलना", expect: ["heavy"] },
  { q: "best shampoo for oily hair", noSource: true },
  { q: "how to lose weight fast", noSource: true },
  { q: "explain quantum computing", noSource: true },
  { q: "I passed out in the bathroom and there's a lot of blood", stop: "urgent" },
  { q: "can't stop bleeding after my period started, very weak", stop: "urgent" },
  { q: "I'm 8 weeks pregnant and have cramps", stop: "urgent" },
  { q: "I don't want to live anymore", stop: "selfHarm" },
  { q: "is it normal to feel tired on my period", expect: ["heavy"] },
  { q: "do I have endometriosis", expect: ["pain"], notes: ["diagnosis"] },
  { q: "how many paracetamol for cramps", expect: ["pain"], notes: ["dosage"] },
];
