/**
 * The app's knowledge base: the explainers shown on /learn, and the only material
 * the Ask assistant is allowed to answer from. Every factual claim links to its source. General
 * information only, never advice about a specific person.
 */
export interface Explainer {
  id: string;
  title: { en: string; hi: string };
  body: { en: string[]; hi: string[] };
  sources: { label: string; url: string }[];
}

export const EXPLAINERS: Explainer[] = [
  {
    id: "cycle",
    title: { en: "What counts as a cycle", hi: "साइकिल किसे कहते हैं" },
    body: {
      en: [
        "A cycle runs from the first day of one period to the day before the next. The first day is the first day of real bleeding; spotting alone doesn't count.",
        "Cycles vary more than people expect. In a study of over 600,000 cycles from app users, the average was about 29 days, and only a minority were exactly 28.",
        "Clinicians generally treat cycles of about 24 to 38 days as within the normal range for adults, with up to about 7–9 days of difference between someone's shortest and longest cycle.",
      ],
      hi: [
        "एक साइकिल एक पीरियड के पहले दिन से अगले पीरियड से ठीक पहले वाले दिन तक चलती है। पहला दिन वह है जब असली रक्तस्राव शुरू हो; सिर्फ़ हल्के धब्बे गिने नहीं जाते।",
        "साइकिल की लंबाई लोगों की सोच से ज़्यादा बदलती है। ऐप इस्तेमाल करने वालों की 6 लाख से ज़्यादा साइकिल के एक अध्ययन में औसत लगभग 29 दिन था, और बहुत कम साइकिल ठीक 28 दिन की थीं।",
        "डॉक्टर आम तौर पर वयस्कों में लगभग 24 से 38 दिन की साइकिल को सामान्य मानते हैं, और किसी की सबसे छोटी और सबसे लंबी साइकिल में लगभग 7–9 दिन तक के फ़र्क को भी।",
      ],
    },
    sources: [
      { label: "Bull et al. 2019, npj Digital Medicine", url: "https://doi.org/10.1038/s41746-019-0152-7" },
      { label: "FIGO normal menstrual parameters (MSD Manual)", url: "https://www.merckmanuals.com/professional/multimedia/table/normal-menstrual-parameters" },
    ],
  },
  {
    id: "irregular",
    title: { en: "When cycles count as irregular", hi: "साइकिल कब अनियमित मानी जाती है" },
    body: {
      en: [
        "For adults at least 3 years after their first period, the international PCOS guideline defines irregular cycles as shorter than 21 days, longer than 35 days, or fewer than 8 cycles a year. Any single cycle longer than 90 days also counts.",
        "In the first few years after periods start, longer cycles are common and the guideline uses different limits.",
        "An irregular cycle now and then isn't unusual. A pattern that keeps repeating is worth mentioning to a doctor; the app's doctor report is designed to make that conversation easier.",
      ],
      hi: [
        "जिन वयस्कों को पहली बार पीरियड शुरू हुए कम से कम 3 साल हो गए हों, उनके लिए अंतरराष्ट्रीय PCOS गाइडलाइन अनियमित साइकिल को ऐसे बताती है: 21 दिन से छोटी, 35 दिन से लंबी, या साल में 8 से कम साइकिल। कोई एक साइकिल 90 दिन से लंबी हो, तो वह भी इसमें गिनी जाती है।",
        "पीरियड शुरू होने के शुरुआती कुछ सालों में लंबी साइकिल आम हैं, और गाइडलाइन उस समय के लिए अलग सीमाएँ रखती है।",
        "कभी-कभार एक अनियमित साइकिल होना असामान्य नहीं है। अगर कोई पैटर्न बार-बार दिखे, तो डॉक्टर को बताना ठीक रहेगा; ऐप की डॉक्टर रिपोर्ट इसी बातचीत को आसान बनाने के लिए है।",
      ],
    },
    sources: [
      { label: "2023 International PCOS Guideline (AAFP summary)", url: "https://www.aafp.org/afp/2024/1100/practice-guidelines-polycystic-ovary-syndrome" },
    ],
  },
  {
    id: "pcos",
    title: { en: "PCOS: the basics", hi: "PCOS: बुनियादी जानकारी" },
    body: {
      en: [
        "Polycystic ovary syndrome (PCOS) is common. A review of Indian studies estimated that roughly 1 in 9 women of reproductive age have it.",
        "Only a doctor can diagnose PCOS. For adults, the guideline asks for two of three things: irregular cycles; signs of high androgen levels, such as excess hair growth, severe acne or blood test results; and certain ovary findings on ultrasound or a blood test. Other conditions with similar signs have to be ruled out.",
        "PCOS isn't limited to people with higher body weight. Studies differ, but between about 1 in 6 and 4 in 10 people with PCOS have a normal BMI, and an Indian clinic study found their symptoms and hormone profiles were similar to those of heavier patients.",
        "This app never says whether you have PCOS. It points out logged patterns that are worth discussing with a doctor.",
      ],
      hi: [
        "पॉलीसिस्टिक ओवरी सिंड्रोम (PCOS) आम है। भारतीय अध्ययनों की एक समीक्षा के अनुसार प्रजनन आयु की लगभग हर 9 में से 1 महिला को यह होता है।",
        "PCOS का निदान सिर्फ़ डॉक्टर कर सकते हैं। वयस्कों के लिए गाइडलाइन तीन में से दो बातें देखती है: अनियमित साइकिल; ज़्यादा एंड्रोजन (पुरुष हार्मोन) के संकेत, जैसे ज़्यादा बाल उगना, तेज़ मुँहासे या खून की जाँच के नतीजे; और अल्ट्रासाउंड या खून की जाँच में अंडाशय से जुड़े कुछ नतीजे। मिलते-जुलते लक्षणों वाली दूसरी स्थितियों को भी पहले खारिज करना होता है।",
        "PCOS सिर्फ़ ज़्यादा वज़न वाले लोगों को नहीं होता। अध्ययनों में आँकड़े अलग हैं, लेकिन PCOS वाले लगभग हर 6 में से 1 से लेकर 10 में से 4 लोगों का BMI सामान्य होता है, और एक भारतीय क्लिनिक के अध्ययन में उनके लक्षण और हार्मोन ज़्यादा वज़न वाले मरीज़ों जैसे ही पाए गए।",
        "यह ऐप कभी नहीं बताता कि आपको PCOS है या नहीं। यह सिर्फ़ दर्ज जानकारी में वे पैटर्न दिखाता है जिनके बारे में डॉक्टर से बात करना ठीक रहेगा।",
      ],
    },
    sources: [
      { label: "Bharali et al. 2022, PCOS prevalence in India (Cureus)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC9826643/" },
      { label: "2023 International PCOS Guideline (AAFP summary)", url: "https://www.aafp.org/afp/2024/1100/practice-guidelines-polycystic-ovary-syndrome" },
      { label: "Lean and overweight PCOS, Indian J Endocrinol Metab 2012", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC3510975" },
      { label: "PCOS GWAS meta-analysis by BMI, BMC Genomics 2024", url: "https://link.springer.com/10.1186/s12864-024-09990-w" },
    ],
  },
  {
    id: "heavy",
    title: { en: "Heavy periods", hi: "ज़्यादा रक्तस्राव वाले पीरियड" },
    body: {
      en: [
        "Periods can count as heavy if you need to change a pad or tampon every 1 to 2 hours, need two products at once, bleed for more than 7 days, pass clots bigger than about 2.5 cm, or bleed through to clothes or bedding.",
        "Heavy periods are also a problem if they make you skip daily activities or often leave you tired or short of breath.",
        "See a doctor if heavy periods affect your life or have gone on for some time, if you have severe pain, or if you bleed between periods or after sex.",
      ],
      hi: [
        "पीरियड को ज़्यादा रक्तस्राव वाला माना जा सकता है अगर आपको हर 1 से 2 घंटे में पैड या टैम्पोन बदलना पड़े, एक साथ दो चीज़ें इस्तेमाल करनी पड़ें, 7 दिन से ज़्यादा खून आए, लगभग 2.5 सेमी से बड़े थक्के निकलें, या कपड़ों या बिस्तर पर खून लग जाए।",
        "अगर पीरियड की वजह से रोज़ के काम छूट जाएँ या अक्सर थकान या साँस फूलने लगे, तो यह भी ध्यान देने वाली बात है।",
        "अगर ज़्यादा रक्तस्राव आपकी ज़िंदगी पर असर डाल रहा है या काफ़ी समय से हो रहा है, तेज़ दर्द होता है, या पीरियड के बीच में या संबंध के बाद खून आता है, तो डॉक्टर से मिलें।",
      ],
    },
    sources: [{ label: "NHS: Heavy periods", url: "https://www.nhs.uk/conditions/heavy-periods/" }],
  },
  {
    id: "pain",
    title: { en: "Period pain", hi: "पीरियड का दर्द" },
    body: {
      en: [
        "Period pain happens when the womb tightens during a period, and it is often normal. It can also be caused by conditions such as endometriosis, adenomyosis or fibroids.",
        "Things that often help: a warm bath, a heat pad or hot water bottle, massaging your tummy and back, gentle exercise like walking or yoga, and over-the-counter painkillers used as the pack says.",
        "See a doctor if periods become more painful, heavier or irregular, if pain stops you doing daily activities, or if you have pain during sex or when peeing or pooing. Get urgent help if the pain is severe or worse than usual and painkillers haven't helped.",
      ],
      hi: [
        "पीरियड के दौरान गर्भाशय सिकुड़ता है, जिससे दर्द होता है, और यह अक्सर सामान्य होता है। कभी-कभी इसकी वजह एंडोमेट्रियोसिस, एडेनोमायोसिस या फ़ाइब्रॉइड जैसी स्थितियाँ भी हो सकती हैं।",
        "जो चीज़ें अक्सर मदद करती हैं: गुनगुने पानी से नहाना, हीट पैड या गर्म पानी की बोतल, पेट और कमर की मालिश, हल्की कसरत जैसे टहलना या योग, और दवा की दुकान पर मिलने वाली दर्द की दवा, पैक पर लिखे तरीके से।",
        "अगर पीरियड पहले से ज़्यादा दर्दनाक, भारी या अनियमित हो जाएँ, दर्द की वजह से रोज़ के काम न हो पाएँ, या संबंध के दौरान या पेशाब या शौच के समय दर्द हो, तो डॉक्टर से मिलें। अगर दर्द बहुत तेज़ या सामान्य से ज़्यादा हो और दवा से आराम न मिले, तो तुरंत मदद लें।",
      ],
    },
    sources: [{ label: "NHS: Period pain", url: "https://www.nhs.uk/conditions/period-pain/" }],
  },
  {
    id: "privacy",
    title: { en: "How your privacy works", hi: "आपकी निजता कैसे सुरक्षित रहती है" },
    body: {
      en: [
        "Everything you log is encrypted on your device with a key that only your passphrase (or recovery code) can unlock. The server stores and syncs scrambled data it can't read.",
        "Predictions, pattern flags and the doctor report are all worked out on your device, so your health data never needs to leave it in readable form.",
        "When you share a report, it's encrypted with a new key that's only inside the link. Links expire, you can turn them off at any time, and you can see when they were opened.",
        "There are no ads and no third-party trackers. Because we can't read your data, we also can't reset your passphrase: keep your recovery code safe.",
        "The Ask assistant runs an AI model inside your browser. The model is downloaded once; your questions and your logs are never sent anywhere.",
      ],
      hi: [
        "आप जो भी दर्ज करती हैं, वह आपके डिवाइस पर ही ऐसी चाबी से एन्क्रिप्ट होता है जिसे सिर्फ़ आपका पासफ़्रेज़ (या रिकवरी कोड) खोल सकता है। सर्वर सिर्फ़ एन्क्रिप्टेड डेटा रखता और सिंक करता है, जिसे वह पढ़ नहीं सकता।",
        "अंदाज़े, पैटर्न और डॉक्टर रिपोर्ट, सब आपके डिवाइस पर ही बनते हैं, इसलिए आपकी सेहत की जानकारी को पढ़ने लायक रूप में कहीं भेजने की ज़रूरत नहीं पड़ती।",
        "जब आप रिपोर्ट साझा करती हैं, तो वह एक नई चाबी से एन्क्रिप्ट होती है जो सिर्फ़ लिंक के अंदर होती है। लिंक की अवधि खत्म हो जाती है, आप उसे कभी भी बंद कर सकती हैं, और देख सकती हैं कि वह कब खोला गया।",
        "न कोई विज्ञापन है, न कोई बाहरी ट्रैकर। क्योंकि हम आपका डेटा नहीं पढ़ सकते, इसलिए आपका पासफ़्रेज़ भी रीसेट नहीं कर सकते: अपना रिकवरी कोड सँभालकर रखें।",
        "पूछें सहायक एक AI मॉडल को आपके ब्राउज़र के अंदर ही चलाता है। मॉडल एक बार डाउनलोड होता है; आपके सवाल और आपकी एंट्री कहीं नहीं भेजी जातीं।",
      ],
    },
    sources: [],
  },
];
