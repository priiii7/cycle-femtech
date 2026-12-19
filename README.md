# Cycle: a private period tracker for irregular cycles

**An end-to-end encrypted cycle tracker that predicts irregular cycles honestly, flags patterns worth taking to a doctor, and shares a doctor report through a link the server can't read.** English and Hindi.

Built because today's apps assume 28-day cycles, handle sensitive data loosely, and leave people with PCOS-like patterns without the information they need to seek care ([case study](docs/case-study.md)).

**Live app:** https://cycle-femtech.vercel.app · ▶ **[Watch the 1-minute demo](apps/web/demo/demo.mp4)**

| Next-period estimate | Patterns for a doctor | Doctor report | Hindi |
| --- | --- | --- | --- |
| ![Prediction](docs/images/prediction.png) | ![Flags](docs/images/insights.png) | ![Report](docs/images/report.png) | ![Hindi](docs/images/hindi.png) |

## Highlights

- **Zero-knowledge server.** Keys are derived on the device (Argon2id + HKDF). Every record is AES-256-GCM encrypted and bound to its user, id and version, so the server can't read, swap or replay data undetected ([ADR-001](docs/adr/001-end-to-end-encryption.md)).
- **Offline-first multi-device sync.** Optimistic concurrency, client-side three-way merge, and a per-user advisory lock that fixes a cursor race. A test reproduces the race and fails without the fix ([ADR-003](docs/adr/003-sync.md)).
- **Honest predictions.** A conjugate Bayesian model in the browser, evaluated walk-forward: 23% lower error than a fixed 28 days, with 80% ranges that cover 83% of outcomes. The evaluation caught and fixed overconfidence for irregular cycles ([ADR-002](docs/adr/002-on-device-prediction.md), [notebook](packages/predictor/eval/analysis.ipynb)).
- **AI assistant that never sees the server.** A small open model runs in the browser (WebGPU), answers only from sourced articles and the user's own logs, cites every fact, and sits behind safety rules and an answer check. Evaluated on tuning and held-out question sets, including emergencies and self-harm in English and Hindi ([ADR-009](docs/adr/009-on-device-ai-assistant.md), [results](packages/assistant/eval/results.md)).
- **Guideline-based, non-diagnostic flags** with evidence and sources ([ADR-006](docs/adr/006-non-diagnostic-flags.md)).
- **Doctor sharing without accounts.** The report is encrypted under a one-time key kept only in the link's `#fragment`; links expire and can be turned off, and views are logged ([ADR-004](docs/adr/004-share-links.md)).
- **Tested where it matters.** Unit tests, integration tests on real Postgres, multi-device simulations, tamper tests, plaintext "canary" scans of every store, Playwright browser tests (patient→doctor, two devices, Hindi), and a load test ([results](apps/api/load/results.md)).

## Architecture

```mermaid
flowchart LR
  subgraph Browser["User's browser (trusted)"]
    UI["Next.js app<br/>EN / HI"] --> Vault["Vault<br/>IndexedDB, encrypted"]
    UI --> Pred["Predictor + insights<br/>on-device"]
    UI --> AI["Ask assistant<br/>rules · retrieval · WebGPU model"]
    Vault --> Crypto["Crypto<br/>Argon2id · AES-256-GCM"]
  end
  subgraph Server["Server (assumed compromised)"]
    API["Express API<br/>auth · sync · shares"] --> DB[("PostgreSQL<br/>ciphertext only")]
  end
  Vault -- "ciphertext" --> API
  Doctor["Doctor's browser<br/>key from #fragment"] -- "link token only" --> API
```

| Doc | What's in it |
| --- | --- |
| [Case study](docs/case-study.md) | Problem, users, product decisions, results, next steps |
| [Threat model](docs/threat-model.md) | Assets, adversaries, STRIDE table with the test covering each row |
| [ADRs](docs/adr/) | One page per major decision: encryption, prediction, sync, sharing, flags, auth, sessions, on-device AI |
| [Assistant evaluation](packages/assistant/eval/results.md) | Retrieval, declining and safety-stop scores on tuning and held-out questions |
| [Evaluation notebook](packages/predictor/eval/analysis.ipynb) | Predictor method, charts, findings, limitations |
| [Load test results](apps/api/load/results.md) | Latency at 100 and 300 requests/s |

## Status

All five planned phases are complete: encrypted core, sync, prediction, flags with doctor sharing, and polish (Hindi, explainers, account settings, load test, demo). Since then: an on-device AI assistant.

| Part | What it does | Tests |
| --- | --- | --- |
| `packages/crypto` | Key derivation, key wrapping, record and share encryption | 29 unit |
| `packages/vault` | Encrypted IndexedDB store, sync engine, three-way merge | 19 unit |
| `packages/predictor` | Period detection, Bayesian cycle model, baselines, evaluation | 23 unit + evaluation notebook |
| `packages/insights` | Guideline-sourced pattern flags, doctor report builder | 18 unit |
| `packages/assistant` | Sourced knowledge base, retrieval, safety rules, prompts, answer checks | 18 unit + tuning and held-out eval sets |
| `apps/api` | Auth, sessions, account, rate limits, sync, share links | 74 integration (real Postgres), incl. 11 multi-device |
| `apps/web` | Journal, sync, prediction, flags, doctor report and sharing, doctor viewer, settings, explainers, Ask assistant, Hindi | 16 end-to-end (Playwright) |

## Layout

```
apps/
  api/          Express API (auth, sync; sharing later)
  web/          Next.js app (all decryption happens here)
packages/
  crypto/       client-side encryption (runs in browser and Node)
  vault/        encrypted IndexedDB store + sync engine; plaintext only in memory
  predictor/    on-device cycle prediction + evaluation (eval/)
  insights/     pattern flags and the doctor report, computed on the device
  schemas/      Zod request/response schemas shared by web and api
  db/           Prisma schema, migrations, client factory
docs/
  adr/          architecture decision records
```

Internal packages export TypeScript source directly (Turborepo "just-in-time" packages). The API build bundles them with tsup.

## Setup

Requires Node 20+ and PostgreSQL 14+.

```bash
npm install

# Databases (adjust user/password to taste)
createuser femtech --createdb --pwprompt        # password: femtech
createdb -O femtech femtech_dev
createdb -O femtech femtech_test

# Environment
cp .env.example apps/api/.env
cp .env.example packages/db/.env
# then set SERVER_SECRET in apps/api/.env:
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

npm run db:generate        # generate the Prisma client
npm run db:migrate         # apply migrations to femtech_dev

npm test                   # unit + integration (API tests reset femtech_test)
npm run dev                # API on :4000, web on http://localhost:3000

# End-to-end browser tests (builds the web app, starts both servers)
createdb -O femtech femtech_e2e_test
npx playwright install chromium   # once
npm run e2e

# Load test (builds the API, runs it against femtech_test)
npm run load -w @femtech/api

# Re-record the demo video (needs ffmpeg)
bash apps/web/demo/make-demo.sh
```

Test database names must end in `_test`. The reset helper refuses to touch anything else.

## Deploying

Two Vercel projects (API and web) from this repo, with Neon Postgres. Steps and
environment variables: [docs/deploy.md](docs/deploy.md).

## API

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/auth/prelogin` | Salt and KDF params for an email (a stable fake salt if no account exists) |
| POST | `/auth/register` | Create account from `{ email, authKey, envelope }`; returns a session |
| POST | `/auth/login` | `{ email, authKey }` → session token and key envelope |
| POST | `/auth/logout` | End this session |
| POST | `/auth/logout-all` | End every session for this user |
| GET | `/auth/me` | Current user |
| PUT | `/account/passphrase` | Change passphrase (re-auth; same master key re-wrapped; other sessions signed out) |
| DELETE | `/account` | Delete account and all data (re-auth) |
| POST | `/sync/push` | Up to 200 encrypted records, each with the server version it was based on; returns accepted and conflicts |
| GET | `/sync/pull?since=&limit=` | Records changed since a cursor, in order, paged |
| POST | `/shares` | Store an encrypted report (client-chosen id, expiry 1–30 days); returns the link token |
| GET | `/shares` | Your links: status, views, last viewed (labels stay encrypted) |
| DELETE | `/shares/:id` | Turn a link off; deletes its ciphertext at once |
| GET | `/shares/:id/access` | When it was viewed, by "Viewer 1/2…", from which browser/OS |
| GET | `/public/shares/:token` | For the doctor's browser: the ciphertext, if the link is live. No session; rate-limited; logged |
| GET | `/health` | Liveness |

Authenticated requests send `Authorization: Bearer <token>`.

### Login flow (what the web app does)

1. `POST /auth/prelogin` → `{ salt, kdf }`
2. In the browser: `derivePassphraseKeys(passphrase, salt, kdf)` → `authKey`
3. `POST /auth/login` → `{ token, envelope }`
4. In the browser: `unlockWithPassphrase(passphrase, envelope)` → master key, held in memory only

## Cycle prediction: results

The predictor runs in the browser on decrypted data ([ADR-002](docs/adr/002-on-device-prediction.md)). It models each person's cycle lengths with a conjugate Bayesian model (log-normal with a Normal-Inverse-Gamma prior) and shows a most likely date plus an 80% range. The range moves later when a period is late.

Walk-forward evaluation on **simulated** data: 2,000 test people, 19,262 predictions, split by person. Profiles are informed by published app studies. Full notebook: [`packages/predictor/eval/analysis.ipynb`](packages/predictor/eval/analysis.ipynb).

| Model | Mean abs. error | 80% range coverage (target 80%) |
| --- | --- | --- |
| Every cycle is 28 days | 5.73 days | 9% |
| Mean of last 3 cycles | 4.87 days | 67% |
| Bayesian, v1 prior | 4.40 days | 73% |
| **Bayesian, shipped prior** | **4.40 days** | **83%** (regular 89%, moderately irregular 76%, PCOS-like 69%) |

- **10% lower error than "mean of last 3", 23% lower than a fixed 28 days** (38% lower for PCOS-like profiles).
- **Ranges are honest:** v1's ranges were far too confident for irregular users (56% coverage for PCOS-like). The diagnosis was an over-strong variance prior. Fixing it raised PCOS-like coverage to 69% without changing the error. A mixture prior was also tested and rejected: it gained about 3 more points at a large complexity cost.
- **About 0.02 ms per prediction**, so no Web Worker is needed.

![Coverage by history length](packages/predictor/eval/results/coverage_by_history.png)

Reproduce: `npm run eval -w @femtech/predictor`, then (with `pip install -r packages/predictor/eval/requirements.txt`) `npm run eval:notebook -w @femtech/predictor`.

## Pattern flags and the doctor report

The app checks the last 12 months of logs against published definitions and lists **patterns worth mentioning to a doctor**. It never offers a diagnosis ([ADR-006](docs/adr/006-non-diagnostic-flags.md)).

| Flag | Threshold | Source |
| --- | --- | --- |
| Long cycles | 2+ cycles over 35 days | 2023 International PCOS Guideline |
| Few periods | Fewer than 8 in a year (needs a year of logs) | 2023 International PCOS Guideline |
| Short cycles | 2+ cycles under 21 days | 2023 International PCOS Guideline |
| Very long gap | Any cycle, or the current one, over 90 days | 2023 International PCOS Guideline |
| Variable cycles | Shortest to longest over 9 days (4+ cycles) | FIGO |
| Long periods | 2+ periods over 7 days | CDC |
| Acne or excess hair growth | In 3+ cycles; linked to PCOS only alongside irregular-cycle flags | 2023 International PCOS Guideline |
| Severe pain | 7/10+ in 2+ cycles | App-defined (labelled as such) |

The **doctor report** is a one-page summary built on the device: cycle-length chart against the 21–35 day range, cycles table, symptom frequency, pain, flags with evidence, next-period estimate, and notes (opt-in). It can be printed, saved as a PDF, or **shared through a link** ([ADR-004](docs/adr/004-share-links.md)):

- The report is encrypted with a fresh key that lives only in the link's `#fragment`. The server stores ciphertext it can't read.
- Links expire (1–30 days) and can be turned off at once; the ciphertext is deleted either way.
- The owner sees each view ("Viewer 1 · Chrome on Windows") but never the viewer's IP.
- A browser test opens the link as a doctor and asserts the key never appears in any request.

See [`docs/threat-model.md`](docs/threat-model.md) for the full threat model.

## How the web app handles keys

- **Signup:** the browser creates all keys (Argon2id at 64 MiB, about a second), registers, then shows the recovery code once. Continuing requires ticking a box and typing the code's first 4 characters.
- **Session:** the token and the key envelope (ciphertext) are kept in `localStorage`. The master key lives only in memory.
- **Reload or idle for 15 minutes:** the journal locks. Unlocking needs only the passphrase and works offline.
- **Storage:** each day's log is one AES-GCM record in IndexedDB. Dates, symptoms and notes are inside the ciphertext. On unlock, everything is decrypted into memory once, so no plaintext index is ever written.
- **Sync:** runs on unlock, 1.5 s after a change, on reconnect, when the tab becomes visible, and every minute. Offline changes queue locally and go out when the network returns. See [ADR-003](docs/adr/003-sync.md) for the protocol and merge rules.
- **Sign out:** ends the server session. Encrypted local data stays on the device.

## Security properties tested

- The database never contains the passphrase, authKey, recovery code or session token (a test dumps every row and searches for them).
- authKeys are hashed again server-side with Argon2id; session tokens are stored as SHA-256.
- Wrong passphrase and unknown email return identical responses, and both run one Argon2 verification.
- `/auth/prelogin` can't be used to discover which emails have accounts.
- The key envelope is only returned after a successful login.
- KDF settings below a floor (19 MiB, 2 iterations) are rejected at registration.
- Login attempts are rate-limited per IP and per email.
- Validation errors name fields but never echo values; request bodies are never logged.
- In a real browser: after logging symptoms and a note, neither IndexedDB, `localStorage` nor the server database contains them, the passphrase or the recovery code.
- Strict Content Security Policy (no third-party scripts; `wasm-unsafe-eval` only for Argon2 and the on-device model; the only outside hosts are the public model files) with zero violations across the browser tests.
- Records moved to another ID, opened under another key, or edited on disk are detected and reported as unreadable.
- Sync: devices editing offline converge to identical data in any sync order. A server that alters ciphertext, replays an old copy under a new version, or serves one user's record to another is detected, and the record is rejected.
- Sync cursor can't skip records under concurrent pushes. The test fails reliably if the per-user advisory lock is removed.
- Users can't read or overwrite each other's records, even by reusing an id.
- Shared reports: the database holds no report content, label, link token or key. Turned-off and expired links stop at once and their ciphertext is deleted. A wrong or truncated key fails safely.
- Flags never contain diagnostic phrasing (asserted by a test).

Known gap: `/auth/register` returns 409 for a taken email, which does reveal that the account exists. Closing this needs email verification (send a link either way), which is planned with the email work.

## Note on Prisma migrations

`packages/db/prisma/migrations/*/migration.sql` was written by hand in Prisma's format, because Prisma's migration engine couldn't be downloaded where this was built. Before adding the next migration, run this once to confirm the database matches the schema (it should print an empty migration):

```bash
cd packages/db
npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script
```
