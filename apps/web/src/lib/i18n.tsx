"use client";

import type { FlowLevel, Symptom } from "@femtech/schemas";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/**
 * App strings in English and Hindi. `hi` is typed against `en`, so a missing or
 * misnamed key is a compile error. The doctor report and the shared-link viewer stay
 * in English on purpose: they're medical documents for doctors.
 */
const en = {
  brand: { name: "Cycle", tagline: "Encrypted on your device" },
  lang: { switchTo: "हिन्दी", switchLabel: "Switch to Hindi" },
  theme: { toDark: "Switch to dark mode", toLight: "Switch to light mode" },
  common: {
    email: "Email",
    passphrase: "Passphrase",
    save: "Save",
    cancel: "Cancel",
    retry: "Retry",
    lock: "Lock",
    signOut: "Sign out",
    signIn: "Sign in",
    settings: "Settings",
    learn: "Learn",
    doctorReport: "Doctor report",
    backToJournal: "Back to journal",
    journal: "Journal",
    ask: "Ask",
    working: "Working…",
  },
  auth: {
    pitch: "A cycle tracker that can't read your cycle.",
    detail:
      "Every entry is encrypted on this device before it's saved, and predictions are worked out here too. Irregular cycles and PCOS patterns stay between you and whoever you choose to send a report to.",
  },
  ask: {
    title: "Ask",
    lead: "Questions about cycles, PCOS, heavy periods, pain or privacy. Answers come only from the Learn articles and your own logs, and everything runs on this device.",
    placeholder: "e.g. Are my cycles irregular?",
    submit: "Ask",
    thinking: "Thinking…",
    suggestions: ["Are my cycles irregular?", "What helps with period cramps?", "What is PCOS?", "When does a period count as heavy?"],
    you: "You",
    model: {
      heading: "On-device AI",
      checking: "Checking what this browser supports…",
      unsupported:
        "This browser can't run the AI model here (it needs WebGPU, which recent Chrome and Edge have). You'll still get the matching passages from the Learn articles.",
      offLead:
        "Turn on a small AI model that runs inside this browser. It's downloaded once from Hugging Face and kept here. Your questions and logs never leave this device.",
      standard: (mb: number) => `Standard: better answers, about ${mb >= 1000 ? `${(mb / 1000).toFixed(0)} GB` : `${mb} MB`}`,
      light: (mb: number) => `Light: quicker, simpler answers, about ${mb} MB`,
      turnOn: "Download and turn on",
      loading: "Downloading the model… you can keep using the app.",
      ready: (name: string) => `AI is on (${name}, running on this device)`,
      remove: "Turn off and remove",
      error: (msg: string) => `The model couldn't start: ${msg}. You'll still get passages from the Learn articles.`,
      retry: "Try again",
    },
    sourcesHeading: "Sources",
    fromArticles: "Here's what the Learn articles say:",
    checkFailed: "The AI's answer didn't pass the safety checks, so here are the sourced passages instead.",
    noSource:
      "I don't have a sourced answer to that. I can help with cycles, irregular periods, PCOS, heavy periods, period pain and how your privacy works.",
    stopHeading: "Please get help",
    readMore: "Read the article",
    footer: "Not medical advice. In an emergency, call 112. This conversation isn't saved anywhere.",
  },
  login: {
    title: "Sign in",
    lead: "Your passphrase never leaves this device.",
    submit: "Sign in",
    busy: "Unlocking…",
    newHere: "New here?",
    createAccount: "Create an account",
  },
  signup: {
    title: "Create your account",
    lead: "Everything you log is encrypted with your passphrase before it leaves this device. We can't read it, and we can't reset it for you.",
    confirm: "Confirm passphrase",
    mismatch: "Passphrases don't match.",
    submit: "Create account",
    busy: "Securing your account…",
    haveAccount: "Have an account?",
    strength: {
      tooShort: (n: number) => `Use at least ${n} characters. Several random words work well.`,
      weak: "Add another uncommon word.",
      good: "Good passphrase.",
      strong: "Strong passphrase.",
    },
    recovery: {
      title: "Save your recovery code",
      lead: "If you forget your passphrase, this code is the only way back into your data. It is shown once. Write it down or store it in a password manager.",
      copy: "Copy",
      copied: "Copied",
      saved: "I've stored this code somewhere safe",
      confirm: "Type the first 4 characters to confirm",
      continue: "Continue",
    },
  },
  unlock: {
    title: "Locked",
    lead: "Enter your passphrase to decrypt your journal on this device.",
    submit: "Unlock",
    busy: "Unlocking…",
  },
  journal: {
    logDay: "Log a day",
    editEntry: "Edit entry",
    date: "Date",
    flow: "Flow",
    symptoms: "Symptoms",
    pain: "Pain (0 = none, 10 = worst)",
    notRecorded: "Not recorded",
    note: "Note",
    saved: (date: string) => `Saved ${date}.`,
    history: "History",
    export: "Export",
    noEntries: "No entries yet.",
    edit: "Edit",
    delete: "Delete",
    deleteLabel: (date: string) => `Delete ${date}`,
    confirmDelete: (date: string) => `Delete the entry for ${date}?`,
    flowSuffix: (flow: string) => `${flow} flow`,
    painSuffix: (n: number) => `pain ${n}/10`,
    footer: "Entries are encrypted on this device before syncing. The server only ever sees ciphertext.",
    rejected: (n: number) =>
      `The server sent ${n} ${n === 1 ? "entry" : "entries"} that failed verification. They were not applied. This can mean the data was altered on the server.`,
    unreadable: (n: number) =>
      `${n} saved ${n === 1 ? "entry" : "entries"} on this device couldn't be decrypted. They may have been altered. They've been left untouched.`,
  },
  flows: { none: "None", spotting: "Spotting", light: "Light", medium: "Medium", heavy: "Heavy" } satisfies Record<FlowLevel, string>,
  symptoms: {
    cramps: "Cramps",
    bloating: "Bloating",
    headache: "Headache",
    fatigue: "Fatigue",
    acne: "Acne",
    excessHairGrowth: "Excess hair growth",
    hairThinning: "Hair thinning",
    breastTenderness: "Breast tenderness",
    lowMood: "Low mood",
    anxiety: "Anxiety",
  } satisfies Record<Symptom, string>,
  sync: {
    syncing: "Syncing…",
    offline: (waiting: string) => `Offline — saved on this device${waiting}`,
    failed: (waiting: string) => `Sync failed${waiting}`,
    savedLocally: (waiting: string) => `Saved on this device${waiting}`,
    notYet: "Not synced yet",
    synced: (ago: string) => `Synced ${ago}`,
    waiting: (n: number) => ` · ${n} ${n === 1 ? "change" : "changes"} waiting`,
    justNow: "just now",
    minAgo: (n: number) => (n === 1 ? "1 min ago" : `${n} min ago`),
    hoursAgo: (n: number) => (n === 1 ? "1 hour ago" : `${n} hours ago`),
  },
  prediction: {
    title: "Next period",
    noData: "Log the first day of your period (light flow or heavier) to start getting estimates.",
    likelyAround: "Most likely around",
    range: (from: string, to: string) => `80% chance it starts between ${from} and ${to}.`,
    basisPrior: "Based on typical cycles for now. It becomes personal after your next period.",
    basis: (n: number, typical: number) => `Based on your ${n} logged ${n === 1 ? "cycle" : "cycles"} (typically ${typical} days). `,
    dayOfCycle: (d: number) => `Today is day ${d} of your cycle.`,
    narrows: " The range narrows as you log more cycles.",
    movedLater: "Your period hasn't started yet, so the estimate has moved later.",
    late: "This is later than your usual range. Cycle length can shift for many reasons, like stress, travel or illness. If long or missed cycles keep happening, it's worth mentioning to a doctor.",
    veryLong: "You've logged a gap of more than 90 days between periods. That may be a missed log, or something worth raising with a doctor. It isn't used for these estimates.",
    disclaimer: "Estimates are worked out on this device. They aren't medical advice and can't be used for contraception.",
  },
  insights: {
    title: "Patterns worth mentioning to a doctor",
    none: "Nothing stands out in the last 12 months of what you've logged.",
    details: "details",
    why: "Why:",
    detailsInEnglish: "",
    disclaimer:
      "These patterns are not a diagnosis. They're based on definitions for adults at least 3 years after their first period, and only on what has been logged.",
    createReport: "Create a doctor report",
    titles: {
      "long-cycles": "Several cycles longer than 35 days",
      "few-periods": "Fewer than 8 periods in the last year",
      "short-cycles": "Several cycles shorter than 21 days",
      "very-long-gap": "More than 90 days between periods",
      "variable-cycles": "Cycle length varies a lot",
      "long-periods": "Periods lasting more than 7 days",
      "androgen-signs": "Acne or excess hair growth in several cycles",
      "severe-pain": "Severe pain in several cycles",
    } as Record<string, string>,
  },
  report: {
    title: "Doctor report",
    lead: "A one-page summary of what you've logged, made on this device. Print it, save it as a PDF, or share a private link.",
    englishNote: "",
    covers: "Covers",
    months: (n: number) => `Last ${n} months`,
    includeNotes: "Include my notes",
    print: "Print or save as PDF",
  },
  share: {
    title: "Share with a doctor",
    lead: "Creates a private link to this report as it is now. The report is encrypted on this device; the key is part of the link, so the server can't read it. Anyone with the link can view it until it expires, so send it directly to your doctor.",
    who: "Who is it for? (optional, only you see this)",
    whoPlaceholder: "e.g. Dr Rao",
    worksFor: "Link works for",
    days: (n: number) => (n === 1 ? "1 day" : `${n} days`),
    create: "Create secure link",
    encrypting: "Encrypting…",
    yourLink: "Your link",
    onlyOnce: "This is the only time the full link is shown. If you lose it, create a new one.",
    yourLinks: "Your links",
    unnamed: "Unnamed link",
    created: (when: string) => `created ${when}`,
    activeUntil: (date: string) => `Active until ${date}`,
    turnedOff: "Turned off",
    expired: "Expired",
    views: (n: number) => (n === 1 ? "1 view" : `${n} views`),
    last: (when: string) => `, last ${when}`,
    viewsButton: "Views",
    notOpened: "Not opened yet.",
    turnOff: "Turn off",
    confirmTurnOff: "Turn off this link? Anyone who has it will no longer be able to open the report.",
  },
  settings: {
    title: "Settings",
    language: "Language",
    changeTitle: "Change passphrase",
    changeLead: "Your data stays encrypted with the same key; only the passphrase that unlocks it changes. Other devices will be signed out.",
    current: "Current passphrase",
    next: "New passphrase",
    confirmNext: "Confirm new passphrase",
    changeSubmit: "Change passphrase",
    changed: "Passphrase changed. Other devices have been signed out.",
    deleteTitle: "Delete account",
    deleteLead: "Permanently deletes your account, every synced entry and every share link from the server, and your data on this device. This can't be undone. Export your data first if you want a copy.",
    typeDelete: "Type DELETE to confirm",
    deleteSubmit: "Delete my account",
  },
  learn: {
    title: "Learn",
    lead: "Short, sourced explainers. General information, not medical advice.",
    sources: "Sources",
  },
  errors: {
    wrongPassphrase: "That passphrase doesn't unlock this account.",
    invalidCredentials: "Email or passphrase is incorrect",
    network: "Can't reach the server. Check your connection and try again.",
    emailTaken: "An account with this email already exists",
    rateLimited: "Too many attempts. Try again later.",
    generic: "Something went wrong. Please try again.",
  },
};

export type Messages = typeof en;

const hi: Messages = {
  brand: { name: "Cycle", tagline: "आपके डिवाइस पर एन्क्रिप्टेड" },
  lang: { switchTo: "English", switchLabel: "अंग्रेज़ी में बदलें" },
  theme: { toDark: "डार्क मोड चालू करें", toLight: "लाइट मोड चालू करें" },
  common: {
    email: "ईमेल",
    passphrase: "पासफ़्रेज़",
    save: "सेव करें",
    cancel: "रद्द करें",
    retry: "फिर से कोशिश करें",
    lock: "लॉक करें",
    signOut: "साइन आउट",
    signIn: "साइन इन",
    settings: "सेटिंग्स",
    learn: "जानकारी",
    doctorReport: "डॉक्टर रिपोर्ट",
    backToJournal: "जर्नल पर वापस",
    journal: "जर्नल",
    ask: "पूछें",
    working: "हो रहा है…",
  },
  auth: {
    pitch: "एक साइकिल ट्रैकर जो आपका साइकिल नहीं पढ़ सकता।",
    detail:
      "हर एंट्री सेव होने से पहले इसी डिवाइस पर एन्क्रिप्ट होती है, और अनुमान भी यहीं लगाए जाते हैं। अनियमित पीरियड और PCOS के पैटर्न सिर्फ़ आपके और उन लोगों के बीच रहते हैं जिन्हें आप रिपोर्ट भेजती हैं।",
  },
  ask: {
    title: "पूछें",
    lead: "साइकिल, PCOS, ज़्यादा रक्तस्राव, दर्द या निजता के बारे में सवाल पूछें। जवाब सिर्फ़ जानकारी वाले लेखों और आपकी अपनी एंट्री से आते हैं, और सब कुछ इसी डिवाइस पर चलता है।",
    placeholder: "जैसे: क्या मेरी साइकिल अनियमित है?",
    submit: "पूछें",
    thinking: "जवाब तैयार हो रहा है…",
    suggestions: ["क्या मेरी साइकिल अनियमित है?", "पीरियड के दर्द में क्या मदद करता है?", "PCOS क्या है?", "ज़्यादा रक्तस्राव कब माना जाता है?"],
    you: "आप",
    model: {
      heading: "डिवाइस पर चलने वाला AI",
      checking: "देख रहे हैं कि यह ब्राउज़र क्या चला सकता है…",
      unsupported:
        "यह ब्राउज़र यहाँ AI मॉडल नहीं चला सकता (इसके लिए WebGPU चाहिए, जो नए Chrome और Edge में होता है)। आपको फिर भी जानकारी वाले लेखों से मिलते-जुलते हिस्से दिखेंगे।",
      offLead:
        "एक छोटा AI मॉडल चालू करें जो इसी ब्राउज़र के अंदर चलता है। यह Hugging Face से एक बार डाउनलोड होकर यहीं रहता है। आपके सवाल और एंट्री इस डिवाइस से बाहर नहीं जाते।",
      standard: (mb: number) => `स्टैंडर्ड: बेहतर जवाब, लगभग ${mb >= 1000 ? `${(mb / 1000).toFixed(0)} GB` : `${mb} MB`}`,
      light: (mb: number) => `लाइट: तेज़ और आसान जवाब, लगभग ${mb} MB`,
      turnOn: "डाउनलोड करके चालू करें",
      loading: "मॉडल डाउनलोड हो रहा है… आप ऐप इस्तेमाल करती रह सकती हैं।",
      ready: (name: string) => `AI चालू है (${name}, इसी डिवाइस पर)`,
      remove: "बंद करें और हटाएँ",
      error: (msg: string) => `मॉडल शुरू नहीं हो सका: ${msg}। आपको फिर भी लेखों से हिस्से दिखेंगे।`,
      retry: "फिर कोशिश करें",
    },
    sourcesHeading: "स्रोत",
    fromArticles: "जानकारी वाले लेखों में यह लिखा है:",
    checkFailed: "AI का जवाब सुरक्षा जाँच में पास नहीं हुआ, इसलिए यहाँ स्रोत वाले हिस्से दिखाए जा रहे हैं।",
    noSource:
      "इसका कोई स्रोत वाला जवाब यहाँ नहीं है। यहाँ साइकिल, अनियमित पीरियड, PCOS, ज़्यादा रक्तस्राव, पीरियड के दर्द और आपकी निजता के बारे में मदद मिल सकती है।",
    stopHeading: "कृपया मदद लें",
    readMore: "लेख पढ़ें",
    footer: "यह चिकित्सा सलाह नहीं है। इमरजेंसी में 112 पर कॉल करें। यह बातचीत कहीं सेव नहीं होती।",
  },
  login: {
    title: "साइन इन करें",
    lead: "आपका पासफ़्रेज़ कभी इस डिवाइस से बाहर नहीं जाता।",
    submit: "साइन इन करें",
    busy: "खुल रहा है…",
    newHere: "नए हैं?",
    createAccount: "खाता बनाएँ",
  },
  signup: {
    title: "अपना खाता बनाएँ",
    lead: "आप जो भी दर्ज करती हैं, वह इस डिवाइस से निकलने से पहले आपके पासफ़्रेज़ से एन्क्रिप्ट हो जाता है। हम उसे पढ़ नहीं सकते, और भूलने पर रीसेट भी नहीं कर सकते।",
    confirm: "पासफ़्रेज़ दोबारा लिखें",
    mismatch: "दोनों पासफ़्रेज़ मेल नहीं खाते।",
    submit: "खाता बनाएँ",
    busy: "आपका खाता सुरक्षित किया जा रहा है…",
    haveAccount: "पहले से खाता है?",
    strength: {
      tooShort: (n: number) => `कम से कम ${n} अक्षर रखें। कुछ अलग-अलग शब्द जोड़ना अच्छा रहता है।`,
      weak: "एक और कम इस्तेमाल होने वाला शब्द जोड़ें।",
      good: "अच्छा पासफ़्रेज़।",
      strong: "मज़बूत पासफ़्रेज़।",
    },
    recovery: {
      title: "अपना रिकवरी कोड सँभालकर रखें",
      lead: "अगर आप पासफ़्रेज़ भूल जाएँ, तो यही कोड आपके डेटा तक वापस पहुँचने का एकमात्र तरीका है। यह सिर्फ़ एक बार दिखेगा। इसे लिख लें या पासवर्ड मैनेजर में रखें।",
      copy: "कॉपी करें",
      copied: "कॉपी हो गया",
      saved: "मैंने यह कोड सुरक्षित जगह रख लिया है",
      confirm: "पुष्टि के लिए पहले 4 अक्षर लिखें",
      continue: "आगे बढ़ें",
    },
  },
  unlock: {
    title: "लॉक है",
    lead: "इस डिवाइस पर अपना जर्नल खोलने के लिए पासफ़्रेज़ डालें।",
    submit: "खोलें",
    busy: "खुल रहा है…",
  },
  journal: {
    logDay: "दिन दर्ज करें",
    editEntry: "एंट्री बदलें",
    date: "तारीख",
    flow: "फ़्लो (रक्तस्राव)",
    symptoms: "लक्षण",
    pain: "दर्द (0 = बिल्कुल नहीं, 10 = सबसे ज़्यादा)",
    notRecorded: "दर्ज नहीं",
    note: "नोट",
    saved: (date: string) => `${date} सेव हो गया।`,
    history: "पिछली एंट्री",
    export: "एक्सपोर्ट",
    noEntries: "अभी कोई एंट्री नहीं।",
    edit: "बदलें",
    delete: "हटाएँ",
    deleteLabel: (date: string) => `${date} हटाएँ`,
    confirmDelete: (date: string) => `${date} की एंट्री हटाएँ?`,
    flowSuffix: (flow: string) => `फ़्लो: ${flow}`,
    painSuffix: (n: number) => `दर्द ${n}/10`,
    footer: "सिंक होने से पहले एंट्री इसी डिवाइस पर एन्क्रिप्ट होती हैं। सर्वर को सिर्फ़ एन्क्रिप्टेड डेटा दिखता है।",
    rejected: (n: number) =>
      `सर्वर से आई ${n} एंट्री जाँच में सही नहीं निकलीं, इसलिए उन्हें लागू नहीं किया गया। इसका मतलब हो सकता है कि सर्वर पर डेटा बदला गया है।`,
    unreadable: (n: number) =>
      `इस डिवाइस पर सेव ${n} एंट्री खोली नहीं जा सकीं। हो सकता है उनमें बदलाव किया गया हो। उन्हें वैसे ही छोड़ दिया गया है।`,
  },
  flows: { none: "नहीं", spotting: "हल्के धब्बे", light: "कम", medium: "मध्यम", heavy: "ज़्यादा" },
  symptoms: {
    cramps: "ऐंठन",
    bloating: "पेट फूलना",
    headache: "सिरदर्द",
    fatigue: "थकान",
    acne: "मुँहासे",
    excessHairGrowth: "ज़्यादा बाल उगना",
    hairThinning: "बाल पतले होना",
    breastTenderness: "स्तनों में दर्द",
    lowMood: "उदासी",
    anxiety: "घबराहट",
  },
  sync: {
    syncing: "सिंक हो रहा है…",
    offline: (waiting: string) => `ऑफ़लाइन — इसी डिवाइस पर सेव है${waiting}`,
    failed: (waiting: string) => `सिंक नहीं हो सका${waiting}`,
    savedLocally: (waiting: string) => `इसी डिवाइस पर सेव है${waiting}`,
    notYet: "अभी सिंक नहीं हुआ",
    synced: (ago: string) => `सिंक हुआ: ${ago}`,
    waiting: (n: number) => ` · ${n} बदलाव बाकी`,
    justNow: "अभी-अभी",
    minAgo: (n: number) => `${n} मिनट पहले`,
    hoursAgo: (n: number) => `${n} घंटे पहले`,
  },
  prediction: {
    title: "अगला पीरियड",
    noData: "अंदाज़ा पाने के लिए अपने पीरियड का पहला दिन (कम फ़्लो या उससे ज़्यादा) दर्ज करें।",
    likelyAround: "सबसे संभावित तारीख",
    range: (from: string, to: string) => `80% संभावना है कि यह ${from} और ${to} के बीच शुरू होगा।`,
    basisPrior: "अभी यह आम साइकिल पर आधारित है। अगले पीरियड के बाद यह आपके हिसाब से होने लगेगा।",
    basis: (n: number, typical: number) => `आपकी दर्ज ${n} साइकिल पर आधारित (आम तौर पर ${typical} दिन)। `,
    dayOfCycle: (d: number) => `आज आपकी साइकिल का ${d}वाँ दिन है।`,
    narrows: " जितनी ज़्यादा साइकिल दर्ज करेंगी, अंदाज़ा उतना सटीक होगा।",
    movedLater: "पीरियड अभी शुरू नहीं हुआ है, इसलिए अंदाज़ा आगे खिसका दिया गया है।",
    late: "यह आपकी आम रेंज से देर है। तनाव, यात्रा या बीमारी जैसी कई वजहों से साइकिल बदल सकती है। अगर लंबी या छूटी हुई साइकिल बार-बार हो, तो डॉक्टर को बताना ठीक रहेगा।",
    veryLong: "आपने दो पीरियड के बीच 90 दिन से ज़्यादा का अंतर दर्ज किया है। यह दर्ज करना छूट जाने से हो सकता है, या डॉक्टर से बात करने लायक बात हो सकती है। इसे अंदाज़े में शामिल नहीं किया गया है।",
    disclaimer: "ये अंदाज़े इसी डिवाइस पर निकाले जाते हैं। ये चिकित्सा सलाह नहीं हैं और गर्भनिरोध के लिए इस्तेमाल नहीं किए जा सकते।",
  },
  insights: {
    title: "डॉक्टर को बताने लायक पैटर्न",
    none: "पिछले 12 महीनों में आपकी दर्ज जानकारी में कुछ खास नहीं दिखा।",
    details: "विवरण",
    why: "आधार:",
    detailsInEnglish: "विवरण अंग्रेज़ी में हैं, ताकि डॉक्टर के साथ वैसे ही साझा किए जा सकें।",
    disclaimer:
      "ये पैटर्न कोई निदान (डायग्नोसिस) नहीं हैं। ये पहली बार पीरियड शुरू होने के कम से कम 3 साल बाद की वयस्क परिभाषाओं पर, और सिर्फ़ दर्ज जानकारी पर आधारित हैं।",
    createReport: "डॉक्टर रिपोर्ट बनाएँ",
    titles: {
      "long-cycles": "कई साइकिल 35 दिन से लंबी",
      "few-periods": "पिछले साल 8 से कम पीरियड",
      "short-cycles": "कई साइकिल 21 दिन से छोटी",
      "very-long-gap": "दो पीरियड के बीच 90 दिन से ज़्यादा",
      "variable-cycles": "साइकिल की लंबाई में बहुत फ़र्क",
      "long-periods": "7 दिन से ज़्यादा चलने वाले पीरियड",
      "androgen-signs": "कई साइकिल में मुँहासे या ज़्यादा बाल",
      "severe-pain": "कई साइकिल में तेज़ दर्द",
    },
  },
  report: {
    title: "डॉक्टर रिपोर्ट",
    lead: "आपकी दर्ज जानकारी का एक पेज का सारांश, इसी डिवाइस पर बना। इसे प्रिंट करें, PDF सेव करें या निजी लिंक से साझा करें।",
    englishNote: "रिपोर्ट अंग्रेज़ी में है, ताकि कोई भी डॉक्टर इसे पढ़ सके।",
    covers: "अवधि",
    months: (n: number) => `पिछले ${n} महीने`,
    includeNotes: "मेरे नोट शामिल करें",
    print: "प्रिंट करें या PDF सेव करें",
  },
  share: {
    title: "डॉक्टर के साथ साझा करें",
    lead: "इस रिपोर्ट का अभी वाला रूप एक निजी लिंक से साझा होता है। रिपोर्ट इसी डिवाइस पर एन्क्रिप्ट होती है और उसकी चाबी लिंक में ही होती है, इसलिए सर्वर उसे नहीं पढ़ सकता। लिंक जिसके पास भी होगा, वह उसकी अवधि खत्म होने तक रिपोर्ट देख सकता है, इसलिए इसे सीधे अपने डॉक्टर को ही भेजें।",
    who: "किसके लिए है? (वैकल्पिक, सिर्फ़ आपको दिखेगा)",
    whoPlaceholder: "जैसे डॉ. राव",
    worksFor: "लिंक कितने दिन चलेगा",
    days: (n: number) => `${n} दिन`,
    create: "सुरक्षित लिंक बनाएँ",
    encrypting: "एन्क्रिप्ट हो रहा है…",
    yourLink: "आपका लिंक",
    onlyOnce: "पूरा लिंक सिर्फ़ इसी बार दिखेगा। खो जाए तो नया बना लें।",
    yourLinks: "आपके लिंक",
    unnamed: "बिना नाम का लिंक",
    created: (when: string) => `${when} को बना`,
    activeUntil: (date: string) => `${date} तक चालू`,
    turnedOff: "बंद किया गया",
    expired: "अवधि खत्म",
    views: (n: number) => `${n} बार देखा गया`,
    last: (when: string) => `, आख़िरी बार ${when}`,
    viewsButton: "किसने देखा",
    notOpened: "अभी तक नहीं खोला गया।",
    turnOff: "बंद करें",
    confirmTurnOff: "यह लिंक बंद करें? जिसके पास भी यह लिंक है, वह अब रिपोर्ट नहीं खोल पाएगा।",
  },
  settings: {
    title: "सेटिंग्स",
    language: "भाषा",
    changeTitle: "पासफ़्रेज़ बदलें",
    changeLead: "आपका डेटा उसी चाबी से एन्क्रिप्ट रहता है; सिर्फ़ उसे खोलने वाला पासफ़्रेज़ बदलता है। बाकी डिवाइस से साइन आउट हो जाएगा।",
    current: "मौजूदा पासफ़्रेज़",
    next: "नया पासफ़्रेज़",
    confirmNext: "नया पासफ़्रेज़ दोबारा लिखें",
    changeSubmit: "पासफ़्रेज़ बदलें",
    changed: "पासफ़्रेज़ बदल गया। बाकी डिवाइस से साइन आउट कर दिया गया है।",
    deleteTitle: "खाता हटाएँ",
    deleteLead: "आपका खाता, सर्वर पर सिंक हुई हर एंट्री, हर साझा लिंक और इस डिवाइस पर आपका डेटा हमेशा के लिए हट जाएगा। यह वापस नहीं हो सकता। कॉपी चाहिए तो पहले डेटा एक्सपोर्ट कर लें।",
    typeDelete: "पुष्टि के लिए DELETE लिखें",
    deleteSubmit: "मेरा खाता हटाएँ",
  },
  learn: {
    title: "जानकारी",
    lead: "स्रोतों के साथ छोटे लेख। यह सामान्य जानकारी है, चिकित्सा सलाह नहीं।",
    sources: "स्रोत",
  },
  errors: {
    wrongPassphrase: "इस पासफ़्रेज़ से यह खाता नहीं खुलता।",
    invalidCredentials: "ईमेल या पासफ़्रेज़ गलत है",
    network: "सर्वर तक नहीं पहुँच पा रहे। कनेक्शन जाँचकर फिर से कोशिश करें।",
    emailTaken: "इस ईमेल से पहले से एक खाता है",
    rateLimited: "बहुत ज़्यादा कोशिशें हो गईं। थोड़ी देर बाद फिर से कोशिश करें।",
    generic: "कुछ गड़बड़ हो गई। कृपया फिर से कोशिश करें।",
  },
};

export type Lang = "en" | "hi";
const MESSAGES: Record<Lang, Messages> = { en, hi };
const STORAGE_KEY = "femtech.lang";

interface I18n {
  lang: Lang;
  t: Messages;
  setLang: (l: Lang) => void;
}

const Ctx = createContext<I18n>({ lang: "en", t: en, setLang: () => undefined });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      // storage unavailable: keep English
    }
    if (stored === "hi" || stored === "en") setLangState(stored);
    else if (navigator.language.toLowerCase().startsWith("hi")) setLangState("hi");
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      // ignore
    }
  }, []);

  const value = useMemo(() => ({ lang, t: MESSAGES[lang], setLang }), [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  return useContext(Ctx);
}

export function LanguageSwitch() {
  const { lang, t, setLang } = useI18n();
  return (
    <button
      type="button"
      className="secondary"
      lang={lang === "en" ? "hi" : "en"}
      aria-label={t.lang.switchLabel}
      onClick={() => setLang(lang === "en" ? "hi" : "en")}
      data-testid="language-switch"
    >
      {t.lang.switchTo}
    </button>
  );
}
