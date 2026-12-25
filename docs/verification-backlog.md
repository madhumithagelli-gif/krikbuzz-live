# Verification Status and Backlog

## Verified locally

- Prisma validation passed. `prisma migrate status` reported four migrations applied and the development database `krikbuzz_live` up to date; no reset or reseed was run.
- Backend health returned `{"status":"ok"}` on port 5001.
- The demo match (`demo`) was available and live. Its persisted `latestSeq` advanced from 8614 to 8616 during a three-second smoke check.
- The 50-client WebSocket benchmark passed after correcting its accounting to retain each disconnected client's pre-reconnect deliveries: 250/250 expected messages, zero missing, zero duplicates, ten clients reconnected, ordered replay complete, 250 latency samples, average 0.27 ms, p95 2 ms, p99 4 ms, max 5 ms, duration 8.8 seconds. This is local development evidence, not a production-capacity guarantee.
- Frontend ESLint passed and the production Vite build passed.
- Production Docker Compose configuration validation passed. The backend image build stage and frontend image build completed; containers were not run.
- `git diff --check` passed before the last backend test/doc changes; rerun before delivery.
- Focused PostgreSQL tests passed after their respective changes: prediction/scoring (20 tests), simulator regression (7), chat/Ask (13), AI jobs/Ask/WebSocket (12); after the latest AI queue test fix, the AI job suite passed 2/2. These are distinct focused runs and should not be summed as one full-suite run.

## Full backend suite

The full suite was run twice during this work. The first run had 76/77 tests pass; the simulator completion test exceeded Jest's default five-second timeout. It passed when its file was rerun with a 30-second timeout (7/7). The second run had 75/77 pass; both failures were AI-job tests claiming arbitrary work from the shared pending-job queue. The service/test path was changed to scope these test claims by match, and the AI job integration file then passed 2/2. **The full suite has not been rerun after that fix, so a clean full-suite result is not claimed.** The backend test script now uses a bounded 30-second per-test timeout.

## Deferred verification

- Run `npm test --workspace backend` once after the latest AI queue fix; it uses the isolated PostgreSQL test database configured in `backend\.env.test`.
- Perform browser-based checks for guest/fan/admin flows, prediction/chat/Ask interactions, mobile and tablet layouts, keyboard and screen-reader labels, reduced motion, and nested scrolling.
- Test a real configured AI provider's moderation, generation, timeout, quota, and outage paths. No provider credentials were configured or sent to an external service.
- Start the production images against a disposable, isolated environment; successful image builds do not prove container readiness.
- Review production headers, rate limits, CORS, and WebSocket origin policy before public deployment.

## Known limitations and security risks

- Horizontal WebSocket fan-out and simulator leadership are single-process only. Redis is not integrated; do not run multiple simulator instances.
- WebSocket match access is public for public match IDs; a private-match authorization policy is not implemented.
- Authenticated prediction submission has no dedicated per-user rate limit.
- Leaderboard aggregation is unpaginated and loads settled predictions into application memory.
- Browser JWT storage uses `sessionStorage`; an XSS vulnerability could read the token. It is not an HttpOnly cookie.
- Without provider configuration, chat moderation uses local heuristics, which are less comprehensive than provider moderation and are explicitly labeled as fallback. Provider moderation is not verified end to end.
- AI output is constrained against verified facts, but generated natural-language claims cannot be proven semantically correct by the current basic name/number checks. Factual deterministic fallback remains available.
- The live 50-client measurement is a local single-process benchmark and does not validate production scale, multi-instance operation, or external network latency.
- PWA/offline scorecard, Web Push, voice input, Redis fan-out, and cross-instance simulator coordination are not implemented.
- Prisma currently warns that `package.json#prisma` is deprecated ahead of Prisma 7.
- `npm audit --omit=dev` reported four high-severity findings in `deepmerge-ts` and `effect` through the Prisma CLI/config dependency chain. npm's suggested `--force` remediation would downgrade Prisma to 6.12.0, so no automatic force-upgrade/downgrade was applied. Review a compatible Prisma fix before production; the Docker `npm ci` also reported six total findings (two moderate, four high).
- Docker verification update: the backend image build stage completed with Node 22, OpenSSL, and generated Prisma Client. Initial Linux builds exposed missing platform-specific native bindings and one transient npm registry timeout. After adding the locked Linux x64 bindings used by Vite, Lightning CSS, and Tailwind, the separate frontend image build passed. Images were not started, and the combined Compose build was not rerun after the dependency correction.

## No-claim rule

Do not represent deferred, failed, or unexecuted checks as passed. A local benchmark is not a production load test; Compose validation is not a deployment; and a missing AI provider configuration is not a verified provider integration.
