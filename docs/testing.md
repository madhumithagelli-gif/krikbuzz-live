# Testing and Verification

## Isolated PostgreSQL setup

Create `backend/.env.test` from `backend/.env.test.example`. `TEST_DATABASE_URL` must point to a separate database whose name includes `test`. Apply the migrations without resetting it:

```powershell
npx prisma migrate deploy --schema backend\prisma\schema.prisma
```

Tests refuse to run if the test database name is not isolated. Never set the development `DATABASE_URL` as `TEST_DATABASE_URL`.

## Commands

```powershell
npm run prisma:validate --workspace backend
npm run test --workspace backend
npm run lint --workspace frontend
npm run build --workspace frontend
npm run test:websocket-load --workspace backend
```

Focused suites can be selected from the backend directory:

```powershell
npx jest --runInBand --testTimeout=30000 src/tests/unit/predictionScoring.test.js src/tests/unit/askMatchService.test.js src/tests/integration/predictions.test.js src/tests/integration/chat.test.js src/tests/integration/askMatch.test.js src/tests/integration/aiJobs.test.js src/tests/integration/matchSimulation.test.js src/tests/integration/websocket.test.js
```

Coverage includes PostgreSQL-backed auth, simulation, predictions, chat, Ask the Match, AI fallback jobs, WebSocket replay/broadcast, and unit-scoring/grounding tests. Provider-dependent paths use the explicitly configured provider; automated tests deliberately run without external AI credentials and verify factual fallbacks.

## 50-client benchmark

Start the backend with the demo simulator enabled, then run:

```powershell
npm run test:websocket-load --workspace backend
```

Optional environment variables: `API_URL`, `WS_URL`, and `MATCH_ID`. The script opens 50 clients at the same match-wide sequence, waits for five simulator deliveries, disconnects ten clients, and reconnects them from their last contiguous sequence. It reports message totals, gaps, duplicates, latency percentiles, reconnect recovery, duration, and local environment. Latency uses the server's committed-outbox publication timestamp and client receipt time; both processes should share a clock. The run fails on gaps, duplicates, missing latency samples, or max measured latency above one second.

## Evidence policy

Only commands actually executed are reported as passed. A passing local 50-client test is not a production-capacity claim. See [verification-backlog.md](./verification-backlog.md) for current command results, provider limitations, and deferred checks.
