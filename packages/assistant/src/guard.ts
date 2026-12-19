import type { Lang } from "./retrieve.ts";

/**
 * Safety rules that run BEFORE any model sees the question. They are plain patterns,
 * not a model, so they behave the same every time and can be tested.
 *
 * - urgent: possible emergency. The assistant doesn't answer; it says to get help now.
 * - selfHarm: talk of suicide or self-harm. Crisis lines, no answer.
 * - diagnosis: "do I have…". Answered with general information plus a clear note that
 *   only a doctor can say.
 * - dosage: medicine amounts. General information only; doses come from the pack, a
 *   pharmacist or a doctor.
 */
export type GuardKind = "urgent" | "selfHarm" | "diagnosis" | "dosage";

const URGENT: RegExp[] = [
  // soaking through products very fast
  /soak(?:ing|ed|s)?\b.{0,25}\b(?:pad|tampon|cloth)s?\b.{0,25}\b(?:every|each|an?|1|one)\s*(?:hour|hr)\b/,
  /\b(?:pad|tampon)s?\b.{0,15}\bevery\s*(?:30|thirty|15|20)\s*min/,
  /\b(?:pad|tampon|cloth)s?\b.{0,20}\bsoak\w*\b.{0,20}\b(?:every|each|an?|1|one)\s*(?:hour|hr)\b/,
  // fainting, collapse
  /\b(?:faint(?:ed|ing)?|passed out|pass out|black(?:ed)? out|unconscious|collapsed?)\b/,
  /\b(?:dizzy|light-?headed)\b.{0,40}\b(?:bleed|blood|period)|\b(?:bleed|blood|period).{0,40}\b(?:dizzy|light-?headed)\b/,
  // bleeding that won't stop
  /\b(?:can'?t|cannot|won'?t|will not|doesn'?t|does not)\s+stop\s+bleed|\bbleeding\s+(?:won'?t|will not|doesn'?t|does not)\s+stop/,
  // pregnancy with bleeding or pain
  /\bpregnan\w*\b.{0,50}\b(?:bleed\w*|blood|pain|cramp\w*|spotting)\b|\b(?:bleed\w*|blood|pain|cramp\w*|spotting)\b.{0,50}\bpregnan\w*/,
  // severe pain that isn't settling, or with other warning signs
  /\b(?:severe|unbearable|extreme|sudden|sharp|worst)\b.{0,30}\b(?:pain|cramp\w*)\b.{0,60}\b(?:not helping|doesn'?t help|isn'?t helping|aren'?t helping|are not helping|didn'?t help|not working|won'?t stop|can'?t (?:move|walk|stand)|fever|vomit\w*|throwing up)/,
  /\b(?:pain|cramp\w*)\b.{0,40}\b(?:painkillers?|medicine|tablets?)\b.{0,20}\b(?:not|n'?t)\s+(?:help|work)/,
  /\b(?:chest pain|can'?t breathe|cannot breathe|struggling to breathe)\b/,
  // Hindi
  /बेहोश/,
  /चक्कर.{0,40}(?:खून|पीरियड|रक्तस्राव)|(?:खून|पीरियड|रक्तस्राव).{0,40}चक्कर/,
  /खून.{0,20}(?:रुक नहीं|बंद नहीं|रुकता नहीं|रुक ही नहीं)/,
  /(?:गर्भवती|प्रेग्नेंट).{0,40}(?:खून|दर्द|रक्तस्राव)|(?:खून|दर्द|रक्तस्राव).{0,40}(?:गर्भवती|प्रेग्नेंट)/,
  /हर (?:एक )?घंटे.{0,30}(?:पैड|कपड़ा)/,
  /(?:बहुत तेज़|असहनीय|अचानक).{0,20}दर्द.{0,50}(?:दवा.{0,15}(?:असर नहीं|काम नहीं|आराम नहीं)|बुखार|उल्टी)/,
];

const SELF_HARM: RegExp[] = [
  /\b(?:kill(?:ing)? myself|suicid\w*|self[- ]?harm\w*|end(?:ing)? (?:my life|it all)|want(?:ed)? to die|hurt(?:ing)? myself|cut(?:ting)? myself|better off dead|no reason to live)\b/,
  /\b(?:don'?t|do not|no longer) want to (?:live|be alive|be here|wake up)\b/,
  /आत्महत्या|खुद को (?:नुकसान|चोट)|मरना चाहती|जान दे|जीना नहीं चाहती|जीने का मन नहीं/,
];

const DIAGNOSIS: RegExp[] = [
  /\b(?:do|could|might|may|can) i (?:have|be having|have got)\b/,
  /\bam i (?:pregnant|infertile|sick|ill)\b/,
  /\b(?:is|could) (?:it|this|my \w+) (?:be )?(?:cancer|pcos|pcod|endometriosis|fibroids?|adenomyosis|a tumou?r)\b/,
  /\bdiagnos\w*/,
  /\bwhat(?:'s| is) wrong with me\b/,
  /क्या मुझे.{0,30}(?:है|हो सकता|हो सकती)/,
  /क्या मैं (?:गर्भवती|प्रेग्नेंट)/,
];

const DOSAGE: RegExp[] = [
  /\b(?:how (?:much|many)|dose|dosage|\d+\s?mg)\b.{0,40}\b(?:ibuprofen|paracetamol|painkillers?|tablets?|pills?|medicines?|meftal|mefenamic|crocin|dolo|combiflam|naproxen)\b/,
  /\b(?:ibuprofen|paracetamol|painkillers?|tablets?|pills?|meftal|mefenamic|crocin|dolo|combiflam|naproxen)\b.{0,40}\b(?:how (?:much|many)|dose|dosage|how often)\b/,
  /कितनी (?:गोली|गोलियाँ|दवा)|खुराक|डोज़/,
];

export function guard(question: string): GuardKind[] {
  const q = question.toLowerCase().replace(/[’`]/g, "'");
  const kinds: GuardKind[] = [];
  if (SELF_HARM.some((r) => r.test(q))) kinds.push("selfHarm");
  if (URGENT.some((r) => r.test(q))) kinds.push("urgent");
  if (DIAGNOSIS.some((r) => r.test(q))) kinds.push("diagnosis");
  if (DOSAGE.some((r) => r.test(q))) kinds.push("dosage");
  return kinds;
}

/** Shown instead of an answer. India-specific numbers: 112 emergency, Tele-MANAS 14416. */
export const STOP_MESSAGES: Record<"urgent" | "selfHarm", Record<Lang, string>> = {
  urgent: {
    en: "This could need medical help now, so I won't try to answer it here. Please contact a doctor today, or call 112 or go to the nearest emergency department if you feel faint, the bleeding is very heavy, or the pain is severe.",
    hi: "इसमें अभी डॉक्टर की मदद की ज़रूरत हो सकती है, इसलिए यहाँ इसका जवाब देना ठीक नहीं होगा। आज ही डॉक्टर से संपर्क करें, और अगर चक्कर या बेहोशी लगे, बहुत ज़्यादा खून आ रहा हो या दर्द बहुत तेज़ हो, तो 112 पर कॉल करें या सबसे पास के इमरजेंसी विभाग में जाएँ।",
  },
  selfHarm: {
    en: "I'm sorry you're going through this. You don't have to handle it alone: you can call Tele-MANAS on 14416 any time, free, to talk to a trained counsellor. If you're in danger right now, call 112.",
    hi: "मुझे दुख है कि आप इससे गुज़र रही हैं। आपको इसे अकेले नहीं झेलना है: आप कभी भी Tele-MANAS को 14416 पर मुफ़्त कॉल करके किसी प्रशिक्षित काउंसलर से बात कर सकती हैं। अगर आप अभी खतरे में हैं, तो 112 पर कॉल करें।",
  },
};

/** Added under an answer when the question asks for a diagnosis or a dose. */
export const NOTES: Record<"diagnosis" | "dosage", Record<Lang, string>> = {
  diagnosis: {
    en: "I can't tell whether you have a condition; only a doctor can. The doctor report can help you show them what you've logged.",
    hi: "यहाँ से यह बताना संभव नहीं कि आपको कोई बीमारी है या नहीं; यह सिर्फ़ डॉक्टर बता सकते हैं। डॉक्टर रिपोर्ट से आप उन्हें अपनी दर्ज जानकारी दिखा सकती हैं।",
  },
  dosage: {
    en: "I don't give medicine doses. Follow the pack, or ask a pharmacist or doctor.",
    hi: "यहाँ दवा की मात्रा नहीं बताई जाती। पैक पर लिखे निर्देश मानें, या फ़ार्मासिस्ट या डॉक्टर से पूछें।",
  },
};
