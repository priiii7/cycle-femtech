# ADR-006: Pattern flags describe what was logged; they never diagnose

**Status:** Accepted · 2026-12-04

## Context

The product's motivating problem is late diagnosis of conditions like PCOS. It's tempting to build a "PCOS risk score". That would be medically irresponsible without clinical validation, could frighten or falsely reassure users, and could make the app a regulated medical device.

## Decision

- Flags state **what the user logged** and **the published threshold it crosses**, with the source linked, and suggest raising it with a doctor.
- Thresholds come from published definitions: the 2023 International PCOS Guideline (cycles under 21 or over 35 days, fewer than 8 a year, any cycle over 90 days, hirsutism and severe acne as clinical signs), FIGO (cycle variation beyond about 7–9 days), and CDC (periods over 7 days). The one app-defined threshold (pain of 7/10 or more in two or more cycles) says so explicitly.
- A condition is named only when irregular cycles **and** acne or excess hair growth are both present. Even then the wording is "among the signs doctors consider… only a doctor can assess this", never "you may have".
- Every surface shows that flags aren't a diagnosis and assume an adult at least 3 years after their first period. The guideline uses different thresholds in the first years after periods start.
- A test asserts that no flag text contains phrases like "you have" or "diagnos".

## Consequences

- Users get specific, sourced reasons to see a doctor and a report to bring, which addresses the information gap behind late diagnosis without the app making claims it can't back up.
- Flags are only as good as the logging. Missed logs can create false "long cycle" flags, which the wording acknowledges.
- Age isn't collected, so the adult thresholds may over-flag teenagers. Asking for years since first period (optional, encrypted) is a possible future improvement.
