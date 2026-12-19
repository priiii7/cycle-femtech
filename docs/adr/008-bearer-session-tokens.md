# ADR-008: Opaque bearer tokens for sessions

**Status:** Accepted · 2026-12-02

## Context

After login the client needs a credential for API calls. The web app (Vercel) and API (separate host) are likely on different domains.

## Decision

Login returns a 256-bit random token. The client sends it as `Authorization: Bearer <token>`. The server stores only its SHA-256 in the `Session` table, with a 30-day expiry. Logout deletes the row; `/auth/logout-all` deletes every row for the user.

## Consequences

- No CSRF exposure, since browsers never attach the token automatically.
- Cross-domain deployment works without third-party cookie issues.
- Instant revocation: deleting the row ends the session (unlike JWTs, which stay valid until expiry).
- A database leak doesn't expose usable tokens, because only hashes are stored.
- The token is readable by JavaScript, so an XSS bug could steal it. This adds little risk beyond what XSS already means for this app: the master key itself lives in page memory. The defence for both is a strict Content Security Policy and no third-party scripts.

## Alternatives considered

- **httpOnly cookies**: protect the token from XSS but need CSRF protection and are awkward across domains. Worth revisiting if web and API share a domain.
- **JWTs**: stateless but can't be revoked before expiry without a denylist, which removes the benefit.
