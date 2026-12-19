# ADR-007: Client-derived auth key for v1, OPAQUE as a later upgrade

**Status:** Accepted · 2026-12-02

## Context

The passphrase unlocks the user's data (ADR-001), so the server must never receive it. The server still has to authenticate logins.

## Decision

The browser runs Argon2id on the passphrase, then uses HKDF to split the result into two independent keys:

- **authKey**: sent to the server over TLS as the login secret. The server hashes it again with Argon2id before storing it.
- **wrappingKey**: never leaves the device; unwraps the master key.

Because the two keys come from HKDF with different labels, the authKey reveals nothing about the wrappingKey.

The salt and KDF parameters come from `POST /auth/prelogin`. For unknown emails it returns a deterministic fake salt (an HMAC of the email under a server secret), so the endpoint can't be used to discover accounts.

## Consequences

- Simple to implement and test (days, not weeks), using only WebCrypto and Argon2 (WASM).
- The server never sees the passphrase or anything that unlocks data.
- Weakness: someone who intercepts an authKey (e.g. a TLS-terminating proxy) can log in as that user until the passphrase changes. They still cannot decrypt data, because the wrapped master key needs the wrappingKey.
- Weakness: someone holding a user's salt, KDF params and wrapped master key can attempt offline guessing of the passphrase. Argon2id at 64 MiB makes this slow; a passphrase strength meter at signup is required.

## Alternatives considered

- **OPAQUE** (an asymmetric password-authenticated key exchange): the server never receives any password-derived secret, even over TLS, and offline guessing needs the server's private key too. Stronger, but a much larger implementation and fewer mature JavaScript libraries. Planned as a later upgrade; the envelope format is versioned to allow it.
- **SRP**: older PAKE with a history of implementation pitfalls. Rejected in favour of OPAQUE for any future upgrade.
