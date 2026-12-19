# Threat model

**Design assumption:** the server and its database are compromised. An attacker who gets everything stored server-side should learn no health data.

## Assets

- Cycle and symptom logs, notes, flags, predictions (health data)
- Shared doctor reports
- The fact that someone uses the app, and when (metadata)
- Account credentials and session tokens

## Adversaries

| Adversary | Can do |
| --- | --- |
| Database thief / curious or compelled operator | Read everything server-side |
| Network attacker | Observe or tamper with traffic (TLS assumed, but not trusted alone) |
| Malicious third-party script | Run in the page if one were ever loaded |
| Someone who gets a share link | Open it |
| Person with brief access to an unlocked device | Use the open app |
| Another user | Call the API with their own valid session |

## What the server holds

| Data | Form |
| --- | --- |
| Email | Plaintext (needed to log in) |
| Login secret | Argon2id hash of a client-derived key (ADR-007) |
| Master key | Wrapped twice (passphrase-derived key, recovery key); unusable without either |
| Records | AES-256-GCM ciphertext bound to user, record id, version and kind; plaintext `kind` number, `version`, `seq`, timestamps |
| Shared reports | Ciphertext under a one-time key that only the link holds; deleted on expiry or revoke |
| Share labels | Encrypted with the master key |
| Share views | Time, coarse browser/OS, keyed truncated IP hash |
| Session tokens, link tokens | SHA-256 only |

## Threats and mitigations (STRIDE)

| | Threat | Mitigation | Tested by | Residual risk |
| --- | --- | --- | --- | --- |
| **S** | Credential stuffing / guessing | Argon2id client and server side; per-IP and per-email rate limits | `auth.test.ts` | Weak passphrases (strength meter at signup) |
| **S** | Account enumeration | Fake deterministic salts; identical responses and timing for unknown emails | `auth.test.ts` | `/auth/register` 409 reveals a taken email until email verification exists |
| **T** | Server alters, swaps or replays records | AEAD with (user, id, version, kind) as associated data; client rejects | `multidevice.test.ts` | Withholding records, or rollback to a copy with its original version |
| **T** | Server swaps one share's ciphertext into another link | Share id bound as associated data | `share.test.ts` | — |
| **R** | Dispute over who viewed a report | Access log per link | `shares.test.ts` | Log is kept by the server, so trusted to it |
| **I** | Database breach or legal demand | Only ciphertext and minimal metadata stored | DB "canary" tests in every suite | Metadata: record counts, activity times, number of shares and views |
| **I** | Share link leaked | Key in fragment (never sent to servers), no-referrer, expiry (default 7 days), turn off, view log | `share.spec.ts` (key never in any request) | Anyone with the full link before expiry can read it; it sits in the doctor's browser history |
| **I** | Third-party script exfiltrates keys | No third-party scripts; strict CSP; `frame-ancestors 'none'` | `journal.spec.ts` (headers, zero CSP violations) | Compromised npm dependency at build time; `'unsafe-inline'` scripts until nonce-based CSP |
| **I** | Unlocked device left open | Master key in memory only; lock on reload and after 15 min idle | `journal.spec.ts` | Someone using the app inside the idle window |
| **I** | AI feature leaks questions or logs | Model runs in the browser (WebGPU); only public model files are downloaded; CSP lists those hosts explicitly | `ask.spec.ts` (question never in any request) | A compromised model host could serve a different model; it still runs sandboxed with no network access beyond the CSP |
| **T** | Model gives a diagnosis, a dose, or chats through an emergency | Safety rules before the model; retrieval-only context; answer checked for citations, diagnosis claims and doses before display | `assistant.test.ts`, eval sets, `ask.spec.ts` | Rules miss phrasings they weren't written for; held-out set tracks this |
| **D** | Flooding endpoints | Rate limits, body size caps, batch size caps, active-share cap | API tests | Large-scale DDoS (infrastructure) |
| **E** | Reading or editing another user's data | Every query scoped to the session's user; composite record keys | `sync-api.test.ts`, `shares.test.ts` | — |

## Out of scope for v1

- **Malicious JavaScript from the server.** A web app trusts the code it's served, which could read keys or link fragments. Native apps, or code signing with reproducible builds, would address this.
- **Compromised endpoint** (malware on the user's or doctor's device).
- **Traffic analysis** of sync timing.
