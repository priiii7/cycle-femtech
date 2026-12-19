/**
 * Load test for the API (NFR-PERF-2: p95 sync latency under 300 ms at 100 requests/s).
 *
 * Starts the BUILT server (dist/server.js) as a separate process against a throwaway
 * test database, seeds one user with 500 encrypted records, then drives each scenario
 * at a fixed request rate with autocannon. Writes load/results.md and load/results.json.
 *
 *   npm run load -w @femtech/api
 *
 * autocannon reports p97.5 and p99, not p95; both are stricter than the target.
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import autocannon from "autocannon";
import { createAccountKeys, encryptRecord, type KdfParams } from "@femtech/crypto";
import { resetTestDatabase } from "@femtech/db";

const HERE = dirname(fileURLToPath(import.meta.url));
const DB_URL = process.env.LOAD_DATABASE_URL ?? "postgresql://femtech:femtech@localhost:5432/femtech_test";
const PORT = 4300;
const BASE = `http://localhost:${PORT}`;
const KDF: KdfParams = { algorithm: "argon2id", memoryKiB: 19 * 1024, iterations: 2, parallelism: 1 };
const DURATION_S = Number(process.env.LOAD_DURATION ?? 20);
const RATES = [100, 300];
const TARGET_P95_MS = 300;

async function main() {
  await resetTestDatabase(DB_URL);
  const server = spawn("node", [join(HERE, "..", "dist", "server.js")], {
    env: {
      ...process.env,
      DATABASE_URL: DB_URL,
      SERVER_SECRET: Buffer.alloc(32, 3).toString("base64"),
      PORT: String(PORT),
      NODE_ENV: "test", // request logging off, as it would be behind a log sampler
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
  try {
    await waitForHealth();
    const { token, userId, masterKey } = await seedUser();
    await seedRecords(token, userId, masterKey, 500);
    const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

    // A realistic push: 5 new encrypted day logs. Each request gets fresh ids.
    const sampleBox = await encryptRecord(masterKey, { userId, recordId: "x", version: 1, kind: 1 }, {
      date: "2026-12-01", flow: "medium", symptoms: ["cramps", "acne"], pain: 5, note: "a typical note of moderate length",
    });
    const pushBody = () =>
      JSON.stringify({
        records: Array.from({ length: 5 }, () => ({
          id: crypto.randomUUID(), kind: 1, version: 1, baseVersion: 0, deleted: false, box: sampleBox,
          clientUpdatedAt: new Date().toISOString(),
        })),
      });

    const scenarios = [
      { name: "GET /sync/pull (200 records per page)", requests: [{ method: "GET" as const, path: "/sync/pull?since=0&limit=200", headers: auth }] },
      {
        name: "POST /sync/push (5 records)",
        requests: [{ method: "POST" as const, path: "/sync/push", headers: auth, setupRequest: (r: Record<string, unknown>) => ({ ...r, body: pushBody() }) }],
      },
      { name: "GET /auth/me (session check)", requests: [{ method: "GET" as const, path: "/auth/me", headers: auth }] },
    ];

    const results: Row[] = [];
    for (const rate of RATES) {
      for (const s of scenarios) {
        const r = await autocannon({
          url: BASE,
          connections: 25,
          overallRate: rate,
          duration: DURATION_S,
          requests: s.requests as never,
        });
        const row: Row = {
          scenario: s.name,
          targetRps: rate,
          achievedRps: Math.round(r.requests.average),
          p50: r.latency.p50,
          p975: r.latency.p97_5,
          p99: r.latency.p99,
          max: r.latency.max,
          non2xx: r.non2xx,
          errors: r.errors + r.timeouts,
        };
        results.push(row);
        console.log(fmt(row));
      }
    }
    write(results);
  } finally {
    server.kill("SIGTERM");
  }
}

interface Row {
  scenario: string;
  targetRps: number;
  achievedRps: number;
  p50: number;
  p975: number;
  p99: number;
  max: number;
  non2xx: number;
  errors: number;
}

const fmt = (r: Row) =>
  `${r.scenario.padEnd(40)} @${String(r.targetRps).padStart(3)} rps  got ${r.achievedRps}  p50 ${r.p50} ms  p97.5 ${r.p975} ms  p99 ${r.p99} ms  non-2xx ${r.non2xx}  errors ${r.errors}`;

async function waitForHealth() {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch {
      // not up yet
    }
    await sleep(200);
  }
  throw new Error("server didn't start");
}

async function seedUser() {
  const keys = await createAccountKeys("load test passphrase here", KDF);
  const res = await fetch(`${BASE}/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: `load-${Date.now()}@example.com`, authKey: keys.authKey, envelope: keys.envelope }),
  });
  if (res.status !== 201) throw new Error(`register failed ${res.status}`);
  const body = (await res.json()) as { token: string; user: { id: string } };
  return { token: body.token, userId: body.user.id, masterKey: keys.masterKey };
}

async function seedRecords(token: string, userId: string, masterKey: CryptoKey, n: number) {
  for (let i = 0; i < n; i += 100) {
    const records = await Promise.all(
      Array.from({ length: Math.min(100, n - i) }, async (_, j) => {
        const id = crypto.randomUUID();
        const date = new Date(Date.UTC(2025, 0, 1) + (i + j) * 86_400_000).toISOString().slice(0, 10);
        return {
          id, kind: 1, version: 1, baseVersion: 0, deleted: false,
          box: await encryptRecord(masterKey, { userId, recordId: id, version: 1, kind: 1 }, { date, flow: "light", symptoms: [] }),
          clientUpdatedAt: new Date().toISOString(),
        };
      }),
    );
    const res = await fetch(`${BASE}/sync/push`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ records }),
    });
    if (!res.ok) throw new Error(`seed failed ${res.status}`);
  }
}

function write(rows: Row[]) {
  const machine = `${cpus().length} vCPU (${cpus()[0]?.model ?? "unknown"}), Postgres on the same machine`;
  writeFileSync(join(HERE, "results.json"), JSON.stringify({ generatedAt: new Date().toISOString(), machine, durationS: DURATION_S, rows }, null, 2) + "\n");
  const pass = (r: Row) => (r.p975 <= TARGET_P95_MS && r.non2xx === 0 && r.errors === 0 ? "pass" : "FAIL");
  const md = [
    "# Load test results",
    "",
    `Generated ${new Date().toISOString().slice(0, 10)} by \`npm run load -w @femtech/api\`. Machine: ${machine}. ${DURATION_S} s per scenario, 25 connections, fixed request rate.`,
    "",
    `Target (NFR-PERF-2): p95 under ${TARGET_P95_MS} ms at 100 requests/s. autocannon reports p97.5, which is stricter, so it's used for pass/fail.`,
    "",
    "| Scenario | Target rps | Achieved rps | p50 ms | p97.5 ms | p99 ms | Max ms | Non-2xx | Errors | vs target |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.scenario} | ${r.targetRps} | ${r.achievedRps} | ${r.p50} | ${r.p975} | ${r.p99} | ${r.max} | ${r.non2xx} | ${r.errors} | ${r.targetRps === 100 ? pass(r) : "headroom"} |`),
    "",
    "The 300 rps rows show headroom above the target. Numbers are from a shared cloud sandbox with the database on the same machine; treat them as a lower bound, not production capacity.",
    "",
  ].join("\n");
  writeFileSync(join(HERE, "results.md"), md);
}

await main();
