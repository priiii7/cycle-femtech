# Load test results

Generated 2026-12-04 by `npm run load -w @femtech/api`. Machine: 2 vCPU (Intel(R) Xeon(R) Processor @ 2.30GHz), Postgres on the same machine. 20 s per scenario, 25 connections, fixed request rate.

Target (NFR-PERF-2): p95 under 300 ms at 100 requests/s. autocannon reports p97.5, which is stricter, so it's used for pass/fail.

| Scenario | Target rps | Achieved rps | p50 ms | p97.5 ms | p99 ms | Max ms | Non-2xx | Errors | vs target |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GET /sync/pull (200 records per page) | 100 | 100 | 23 | 69 | 87 | 178 | 0 | 0 | pass |
| POST /sync/push (5 records) | 100 | 100 | 40 | 100 | 112 | 202 | 0 | 0 | pass |
| GET /auth/me (session check) | 100 | 100 | 8 | 33 | 46 | 63 | 0 | 0 | pass |
| GET /sync/pull (200 records per page) | 300 | 300 | 22 | 54 | 60 | 137 | 0 | 0 | headroom |
| POST /sync/push (5 records) | 300 | 299 | 34 | 85 | 95 | 133 | 0 | 0 | headroom |
| GET /auth/me (session check) | 300 | 300 | 6 | 20 | 25 | 47 | 0 | 0 | headroom |

The 300 rps rows show headroom above the target. Numbers are from a shared cloud sandbox with the database on the same machine; treat them as a lower bound, not production capacity.
