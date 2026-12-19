# ADR-002: Cycle prediction runs on the device, with a conjugate Bayesian model

**Status:** Accepted · 2026-12-03

## Context

The server only holds ciphertext (ADR-001), so predictions must be computed where the data is decrypted: in the browser. The people this app is for often have irregular cycles. A prediction that shows one confident date is wrong for them most of the time and erodes trust (studies report distress when an app's date doesn't match reality).

## Decision

- **Model:** cycle lengths on a log scale, with a Normal-Inverse-Gamma prior. It's conjugate, so the posterior after each cycle is exact arithmetic, and the next-cycle prediction is a Student-t. The app shows the median and an 80% range.
- **Late periods:** once today passes the most likely date, the distribution is conditioned on "the cycle has lasted at least this long". The range moves later instead of pointing at a date that has passed.
- **Prior (v2):** centred on 29.3 days (Bull et al. 2019), with a deliberately weak prior on variability (α₀ = 1). The v1 prior (α₀ = 3) made ranges far too narrow for irregular users. See the evaluation notebook.
- **Period detection** follows Li et al. (2020): bleeding heavier than spotting, broken by at most one non-bleeding day. Cycles outside 10–90 days are excluded from the model (Bull et al.'s accepted range) and cycles over 90 days are surfaced separately.
- **Main thread, no Web Worker.** The SRS planned a Web Worker; measurement shows a prediction takes about 0.02 ms, so a worker would add complexity for no benefit.

## Evaluation (simulated data)

Walk-forward evaluation on 2,000 simulated test people (19,262 predictions), with the population split by person. Against "mean of last 3 cycles", the shipped model has 10% lower mean absolute error overall. Against a fixed 28 days, it's 23% lower overall and 38% lower for PCOS-like profiles. 80% ranges cover 82.8% overall, but unevenly: 89% for regular, 76% for moderately irregular and 69% for PCOS-like profiles. Full method, charts and limitations: `packages/predictor/eval/analysis.ipynb`.

## Consequences

- No server-side ML, no data leaves the device for prediction, and predictions work offline.
- The model is small enough to explain line by line in an interview or a code review.
- Ranges are still somewhat narrow for very irregular cycles and somewhat wide for regular ones. The tried-and-measured fix (a mixture prior) gained about 3 points of coverage and wasn't worth its complexity.
- Results are on simulated data. A licensed public dataset or a consenting-user study is needed before claiming real-world accuracy.

## Alternatives considered

- **Mean of recent cycles** (common in apps): simple, but no honest uncertainty and more error.
- **Gradient-boosted or neural models:** need far more data than one person's history, can't be trained centrally without seeing plaintext, and give no calibrated per-person range.
- **Mixture prior** (regular / variable / long-cycle components): evaluated, modest gain, rejected for now.
