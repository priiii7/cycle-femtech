# Case study: a cycle tracker for people current apps fail

*Priya Kumari · B.Tech ECE (Data Science), SRM IST · December 2026*

## The problem

Three gaps in today's period apps fall hardest on the same people:

1. **Predictions assume regular cycles.** Many apps place ovulation 14 days before the next expected period, which is inaccurate for most people ([University of Sydney](https://sydney.edu.au/news-opinion/news/2024/10/02/can-you-trust-your-period-tracking-app-.html)).
2. **Privacy promises don't match behaviour.** A CHI 2024 study of female health apps found contradictions between privacy policies and in-app features, and flawed consent ([UCL](https://www.ucl.ac.uk/news/2024/may/female-health-apps-misuse-highly-sensitive-data)).
3. **PCOS is diagnosed late.** Ethnic Indian women reported a one-year delay before seeking help and a seven-month diagnostic delay, linked to poor information ([2022 survey](https://pmc.ncbi.nlm.nih.gov/articles/PMC9740300)). A review of Indian studies puts prevalence at roughly 1 in 9 women ([Bharali et al. 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9826643/)).

**Target user:** someone with irregular cycles who wants to know whether a doctor's visit is worth it and what to bring, and who doesn't trust apps with this data.

## The bet

Make **privacy the headline and irregular cycles the reason**. A PCOS "risk score" was the obvious, flashier idea. I rejected it: without clinical data its accuracy can't be defended, and it would be a medical claim. Instead the product does three things existing apps don't:

| User need | What I built | How I know it works |
| --- | --- | --- |
| "Don't pretend my cycle is regular" | On-device Bayesian predictor with an 80% range that moves later when a period is late | 23% lower error than a fixed 28 days; 83% range coverage on simulated data |
| "Help me decide whether to see a doctor" | Pattern flags tied to published thresholds (PCOS guideline, FIGO, CDC), each with its evidence and source | Threshold and wording tests, including a test that no flag diagnoses |
| "Make the visit useful" | One-page doctor report; private link that expires and can be turned off | Browser test: a doctor opens it with no account; the key never reaches the server |
| "Don't make me trust you" | End-to-end encryption; the server stores only ciphertext | Every test suite dumps the database and searches for plaintext |

## Decisions and trade-offs

**Simple auth now, stronger auth later.** OPAQUE (a password protocol where the server never sees anything derived from the password) is the gold standard but takes weeks. A client-derived login key gives the core guarantee, that the server can't read data, in days. OPAQUE is documented as the upgrade path ([ADR-007](adr/007-client-derived-auth-key.md)).

**Measure before shipping the model, and pick the simpler fix.** The first predictor had low error, but its "80%" ranges held only 56% of the time for PCOS-like cycles: it was confidently wrong for exactly the target users. I traced the cause to an over-strong prior, and fixing it raised coverage to 69% without changing error. A more complex mixture model added only about 3 more points, so I shipped the simpler one ([notebook](../packages/predictor/eval/analysis.ipynb)).

**Flags inform; they don't diagnose.** Each flag states what was logged and the published threshold it crosses. PCOS is named only when irregular cycles and acne or hair-growth signs appear together, and even then as "among the signs doctors consider" ([ADR-006](adr/006-non-diagnostic-flags.md)).

**A share link is a bearer secret.** Doctor accounts would be more secure, but nobody signs up before a first visit. I accepted bearer links and limited the risk: 7-day default expiry, instant turn-off, a view log, and the key kept out of server logs and Referer headers ([ADR-004](adr/004-share-links.md)).

**AI that keeps the privacy promise.** Sending questions to a hosted model would have been the easy way to add AI, and it would have broken the product's core promise. The assistant runs a small open model inside the browser instead, answers only from the sourced articles and the user's own summary, and is wrapped in safety rules and an answer check. I evaluated the parts that decide what the model may see and say on a tuning set and a held-out set, and reported both: the held-out set exposed a missed self-harm phrasing (fixed straight away) and off-topic questions that keyword search doesn't decline (documented, not hidden) ([ADR-009](adr/009-on-device-ai-assistant.md)).

**Hindi for the app, English for the report.** The interface is fully bilingual. The doctor report stays in English, since that's what clinicians in India are most likely to read, and the Hindi UI says so.

## Results

| Metric | Result |
| --- | --- |
| Prediction error (simulated, 19,262 walk-forward predictions) | 4.40 days vs 4.87 (mean of last 3) and 5.73 (fixed 28 days) |
| 80% range coverage | 83% overall; 89% regular, 76% moderately irregular, 69% PCOS-like |
| API latency at 100 req/s | p97.5 33–100 ms against a 300 ms target ([results](../apps/api/load/results.md)) |
| AI assistant, held-out questions | Right article given to the model 95%; emergencies caught 100%, wrongly blocked 0%; off-topic declined 33% ([results](../packages/assistant/eval/results.md)) |
| Automated tests | Unit, integration on real Postgres, multi-device sync, browser end-to-end |

## What I'd do next

1. **Validate on real data**, through a licensed dataset or a consented study. Every model result here is simulated, and the simulator and the prior share sources, which can flatter the model.
2. **Account recovery flow** using the recovery code, which the crypto already supports but the UI doesn't yet expose.
3. **Ask for years since first period** (optional, encrypted), so flags use age-appropriate thresholds.
4. **Better retrieval and a rated answer set for the assistant:** a small embedding model for retrieval, and 50 questions with answers rated by a clinician, run on real hardware.
5. **Nonce-based CSP and OPAQUE** to close the two biggest remaining security gaps.
6. **Product metrics:** measure activation (first period logged), retention, and the share of users who create a doctor report. A privacy-first app can't use third-party analytics, so this needs privacy-preserving, aggregate counting designed in from the start.
