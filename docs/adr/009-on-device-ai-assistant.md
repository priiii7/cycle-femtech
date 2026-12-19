# ADR-009: An AI assistant that runs on the device

**Status:** accepted · December 2026

## Context

People want to ask plain questions ("are my cycles irregular?", "what helps cramps?")
and get an answer that uses their own logs. A language model is the obvious tool. But
the app's whole promise is that nobody, including us, can read a user's health data
(ADR-001). Sending questions and logs to a hosted model API would break that promise
on day one, however good the provider's policies are.

Health answers also carry a different kind of risk: a confident wrong answer, a
diagnosis, a medicine dose, or a chatty reply to someone describing an emergency.

## Options

| Option | Privacy | Answer quality | Cost and reach |
| --- | --- | --- | --- |
| Hosted model API (send question + logs) | Breaks the core promise | Best | Per-question cost; works everywhere |
| Hosted model, question only, no logs | Questions themselves are sensitive ("am I pregnant?") | Good, but can't use the user's data | Per-question cost |
| **Small model in the browser (WebGPU)** | **Nothing leaves the device** | **Adequate for short, grounded answers** | **One-time ~0.3–1 GB download; needs a recent browser and GPU** |
| No AI: search the explainers | Nothing leaves the device | Passages, not answers | Works everywhere |

## Decision

Run a small open model (Qwen2.5 Instruct, 1.5B or 0.5B parameters, 4-bit) in the
browser with WebLLM, in a web worker. Keep the no-AI search as the fallback, so the page
is useful on every device.

The model is never trusted on its own. Four layers sit around it:

1. **Safety rules first.** Plain patterns (English, Hindi, Hinglish) catch emergencies
   (fainting, very heavy bleeding, pregnancy with bleeding or pain, severe pain that
   painkillers don't help) and self-harm. These questions never reach the model; the
   user gets "get help now" with India's numbers (112, Tele-MANAS 14416). Rules, not a
   model, so they behave the same every time and are tested.
2. **Retrieval decides what the model may know.** BM25 over the sourced Learn articles
   picks up to three passages. If nothing scores above a threshold, the answer is "I
   don't have a sourced answer", without calling the model.
3. **A narrow prompt.** Answer only from the numbered sources and the user's own cycle
   summary, cite each fact, at most four sentences, never diagnose, never give doses,
   answer in the UI language.
4. **Every answer is checked before it's shown.** It must cite a real source and must
   not contain a diagnosis claim or a dose. If it fails, the user sees the sourced
   passages instead, with a note saying why.

"Do I have PCOS?" and dose questions still get general information, with a fixed note
that only a doctor can diagnose and that doses come from the pack or a pharmacist.

## Consequences

- **Privacy holds.** The only network traffic is downloading public model files from
  Hugging Face and the WebLLM binary repo, which the CSP allows explicitly. An e2e test
  asserts the question text never appears in any request.
- **Reach is limited.** WebGPU is in current Chrome and Edge on most laptops, not in
  every browser. Those users get passages, not generated answers.
- **First use is slow.** The standard model is about 1 GB. It's opt-in, shows progress,
  is cached, and can be removed from the Ask page in one click.
- **Quality is bounded by the knowledge base.** Six articles cover cycles, irregularity,
  PCOS, heavy periods, pain and privacy. The assistant says so rather than improvising.
- **Keyword retrieval has a known weak spot:** off-topic questions that share a word
  with an article ("oily hair" → PCOS) aren't declined (held-out: 1 of 3). The prompt
  and the citation check are the second line of defence. An embedding model would fix
  this and is the next step.
- **What's measured:** retrieval, declining, safety stops and notes, on a 70-question
  tuning set and a 28-question held-out set ([results](../../packages/assistant/eval/results.md)).
  The model's own wording isn't scored in CI (no GPU there); that needs a human-rated
  set on real hardware.
