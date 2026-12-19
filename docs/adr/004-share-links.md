# ADR-004: Share links with the key in the URL fragment

**Status:** Accepted · 2026-12-04

## Context

Users need to give a doctor their history without the doctor creating an account, and without the server ever being able to read it (ADR-001). Doctors open links on clinic computers and phones, so the link has to work in any browser with nothing to install.

## Decision

1. The patient's browser builds the report (`@femtech/insights`) and encrypts it with a **fresh random 256-bit key**, unrelated to the master key. The ciphertext is bound to a client-chosen share id as AES-GCM associated data.
2. The server stores the ciphertext and returns a random 256-bit **link token**; only the token's SHA-256 is stored.
3. The link is `https://…/r/<token>#k=<key>`. Browsers never send the `#fragment` to servers, and the app sends `Referrer-Policy: no-referrer`, so the key doesn't leak through Referer headers either.
4. The doctor's browser fetches the ciphertext with the token, decrypts with the key from the fragment, validates the result against the `ReportData` schema, and renders it.
5. **Expiry** (1–30 days, default 7) is enforced on every fetch. The ciphertext is deleted when a link expires (hourly purge, and on first expired read) or is **turned off**, which takes effect immediately.
6. Each view is logged with a coarse client ("Chrome on Windows") and a keyed, truncated hash of the IP, shown to the owner as "Viewer 1", "Viewer 2". The owner never sees the IP, and the hash can't be reversed without the server secret.
7. The optional label ("Dr Rao") is encrypted with the user's master key, so even the name of their doctor isn't stored readably.
8. At most 20 active links per user; the public endpoint is rate-limited per IP and sends `Cache-Control: no-store`.

## Consequences

- The server can't read shared reports, and a database leak exposes neither reports nor working links.
- **A link is a bearer secret.** Anyone who gets the full link can read the report until it expires or is turned off. The UI says so and recommends sending it directly to the doctor.
- The full link lives in the doctor's browser history. Short default expiry and the "turn off" button limit the exposure.
- A shared report is a **snapshot**: later logs don't appear in it. Users create a new link for an updated report.
- Like the rest of the web app, this trusts the JavaScript the server delivers. A malicious server could serve code that reads the fragment. Out of scope for v1 (see the threat model).

## Alternatives considered

- **Doctor accounts with public keys:** stronger (no bearer link), but every doctor would need to sign up. That's a non-starter for a first visit.
- **PDF by email or messaging app:** simple, but the file lives forever in inboxes and chats, can't be revoked, and the user has no idea if it was opened.
- **Server-side encryption with server-held keys:** breaks the zero-knowledge model.
- **Key in the query string:** query strings reach server logs, proxies and Referer headers. Rejected.
