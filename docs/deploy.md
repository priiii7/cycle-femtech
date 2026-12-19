# Deploying to Vercel

The app is two Vercel projects from this one repository, plus a Postgres database:

| Project | Root directory | What it is |
| --- | --- | --- |
| `cycle-femtech-api` | `apps/api` | The Express API as a serverless function ([`src/vercel.ts`](../apps/api/src/vercel.ts)) |
| `cycle-femtech` | `apps/web` | The Next.js app |
| Neon Postgres | (Vercel Marketplace) | Connected to the API project; it sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED` |

Each project has a `vercel.json` with its install and build commands. The API build also
runs `prisma migrate deploy` against the unpooled database URL, so the schema is always
current.

## Environment variables

**API project**

| Name | Value |
| --- | --- |
| `SERVER_SECRET` | 32 random bytes, base64. `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `CORS_ORIGINS` | The web app's URL, e.g. `https://cycle-femtech.vercel.app` |
| `NODE_ENV` | `production` |
| `CRON_SECRET` | Any long random string; Vercel Cron sends it when calling `/cron/purge` |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Set by the Neon integration |

**Web project**

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | The API's URL, e.g. `https://cycle-femtech-api.vercel.app` |

## Differences from running it on one server

- **Share purge** runs once a day through Vercel Cron instead of hourly. Expired links
  are already refused when read; the purge only deletes their ciphertext.
- **Rate limits** are counted per function instance, so they're looser than on a single
  server. A shared store such as Redis would fix this before real traffic.
- **Cold starts** add a second or two to the first request after a quiet period.
