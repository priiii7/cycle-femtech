# ADR-001: End-to-end encryption with a zero-knowledge server

**Status:** Accepted · 2026-12-02

## Context

Women's health apps hold some of the most sensitive data people track: cycles, symptoms, sexual activity, pregnancy. Studies of popular apps have found privacy policies that contradict app behaviour and data shared with third parties. We want users to be able to trust the app without trusting its operator.

## Decision

All health data is encrypted on the client with AES-256-GCM before it is stored or synced. The server stores ciphertext plus the minimum metadata sync needs (record ID, version, timestamps, an opaque kind code).

- A random 256-bit **master key** encrypts records.
- The master key is stored on the server only **wrapped**: once by a key derived from the passphrase (Argon2id → HKDF), once by a key derived from a recovery code shown at signup.
- Each ciphertext is bound to `userId`, `recordId`, `version` and `kind` as AES-GCM associated data, so the server cannot swap, move or replay records undetected.

## Consequences

- A full database breach, or a legal demand, exposes no health data.
- **The server can't compute anything on health data.** Prediction, pattern flags and report generation must run on the device (ADR-002).
- **Forgetting the passphrase and losing the recovery code means losing the data.** The signup flow must make the recovery code impossible to skip.
- Search, analytics and server-side debugging of user data are impossible by design.
- A web app can't fully protect against a malicious server serving modified JavaScript. This is accepted for v1 and noted in the threat model.

## Alternatives considered

- **Server-side encryption at rest** (database or disk encryption): protects against stolen disks, not against a compromised server or the operator. Rejected.
- **Client-side encryption with server-held keys**: same trust problem. Rejected.
