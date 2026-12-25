# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre with persistent match simulation, WebSocket replay, fan predictions, moderated chat, and match-grounded AI features.

## Current implementation status

The project includes PostgreSQL-backed JWT authentication and roles, persistent T20 simulation, ordered native `/ws` replay/live events, reconnect recovery, cycle-scoped predictions and scoring, a database-backed leaderboard, persistent fan chat, provider-backed AI moderation, grounded Ask the Match, asynchronous commentary and innings summaries, and Lenis smooth scrolling. Optional AI output requires backend credentials; without them, factual fallbacks are clearly labeled. See the verification backlog for checks that remain deferred.

Latest local verification: database migrations are current; health and demo sequence smoke checks passed; frontend lint/build passed; and the 50-client WebSocket benchmark delivered all 250 expected messages with zero gaps/duplicates (max measured latency 5 ms). The full backend suite has not yet passed as a whole after the latest test fix; see [docs/verification-backlog.md](docs/verification-backlog.md) for the exact results and known limitations.

## Technology stack

- React, Vite, JavaScript, Tailwind CSS, Lucide React, React Router, Lenis
- Node.js, Express, Zod, native WebSockets
- PostgreSQL, Prisma
- JWT and bcryptjs
- Jest and Supertest
- Optional Gemini, Groq, or OpenRouter AI providers; Redis fan-out is not integrated

## Prerequisites

- Node.js 22 or newer
- npm 10 or newer
- PostgreSQL 16 or hosted PostgreSQL
- Docker Desktop (optional)

## Folder structure

```text
frontend/
  public/
  src/
backend/
  prisma/
  src/
docs/
.github/workflows/
docker-compose.yml
package.json
```

## Installation

Run in Windows PowerShell:

```powershell
cd "C:\Users\ravig.MARR\OneDrive\Desktop\Krikbuzz  Live a live cricket match centre with AI"
npm install
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
Copy-Item backend\.env.test.example backend\.env.test
```

The local backend example uses port `5001` to avoid conflicts; its code default remains `5000` when `PORT` is not set. The frontend URL variables target port `5001`.

## Database setup

Docker:

```powershell
docker compose up -d postgres
cd backend
npx prisma generate
npx prisma migrate dev --name init
npx prisma db seed
```

Hosted PostgreSQL alternative: set `DATABASE_URL` in `backend\.env`, then run the same Prisma commands.

When upgrading an existing database, apply the checked-in additive migrations with:

```powershell
npm run prisma:migrate --workspace backend
npm run prisma:seed --workspace backend
```

The repeatable seed upserts the demo match and its 11-player team rosters without resetting match status, deliveries, or sequence numbers.

Apply migrations before launching the updated backend:

```powershell
npx prisma migrate deploy --schema backend\prisma\schema.prisma
npx prisma generate --schema backend\prisma\schema.prisma
```

These commands apply pending migrations without resetting match data. Generate Prisma Client when the backend process is stopped; on Windows, a running process can hold the query-engine DLL open.

## Running

```powershell
npm run dev
```

Frontend: `http://localhost:5173` (Vite uses the next available port if that port is occupied)  
Backend health: `http://localhost:5001/api/health`

The seeded demo match is available at `http://localhost:5173/match/demo`. The backend simulator starts on server startup unless `SIMULATOR_ENABLED=false`; its default interval is two seconds.

Backend only:

```powershell
npm run dev --workspace backend
```

Frontend only:

```powershell
npm run dev --workspace frontend
```

## Commands

```powershell
npm run test
npm run build
npm run validate
npm run prisma:validate --workspace backend
npm run prisma:migrate --workspace backend
npm run prisma:seed --workspace backend
```

## Environment variables

Backend variables are documented in `backend/.env.example`; the frontend uses `frontend/.env.example`. `VITE_API_URL` is the backend origin (without `/api`); the centralized client adds that prefix. Set `FRONTEND_URL` to the exact Vite origin if Vite selects an alternate port. Set a unique `JWT_SECRET` of at least 32 characters in production. `SIMULATOR_ENABLED` controls the automatic demo runner and `SIMULATOR_INTERVAL_MS` accepts values from 100 through 3000 milliseconds (default 2000). Authentication tests do not start the runner. AI and Redis settings are optional. Never expose backend secrets through `VITE_*` variables.

To create an administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (at least 12 characters) in `backend/.env`, then run `npm run prisma:seed --workspace backend`. The seed upserts that account with the admin role. Signup always creates a fan.

## Authentication

Signup: `POST http://localhost:5001/api/auth/signup`

```json
{"email":"fan@example.com","password":"StrongPassword123!","name":"Cricket Fan"}
```

Login: `POST http://localhost:5001/api/auth/login`

```json
{"email":"fan@example.com","password":"StrongPassword123!"}
```

Both return `{ "token": "...", "user": { "id": "...", "email": "...", "name": "...", "role": "fan" } }`. Send the token on authenticated requests as `Authorization: Bearer <token>`. `GET /api/auth/me` returns the current public user.

The browser stores the JWT in `sessionStorage` to survive refreshes within the current tab without persisting it across browser restarts. This avoids server-side cookie/CSRF complexity for this API, but a successful XSS attack could still read the token; keep the frontend dependencies and output protected from injection. Passwords are never stored in browser storage.

## Test database

Integration tests use real PostgreSQL and refuse to run unless `TEST_DATABASE_URL` points to a separate database whose name includes `test`. Create `backend/.env.test` from the example and apply migrations to that database:

```powershell
Copy-Item backend\.env.test.example backend\.env.test
docker compose exec -T postgres psql -U krikbuzz -d postgres -c "CREATE DATABASE krikbuzz_auth_test;"
$env:DATABASE_URL = "postgresql://krikbuzz:krikbuzz@localhost:5432/krikbuzz_auth_test?schema=public"
npx prisma migrate deploy --schema backend\prisma\schema.prisma
npm run test --workspace backend
```

Run the database creation command once per local PostgreSQL instance; for hosted PostgreSQL, create a separate test database through the provider.
Never point test settings to the development database.

## API contract

See [docs/api-contract.md](docs/api-contract.md). Health, authentication, match list/detail, scorecard, ball replay, predictions, leaderboard, and admin-only simulation endpoints are implemented.

## Testing

```powershell
npm run test --workspace backend
npm run test:websocket-load --workspace backend
npm run build --workspace frontend
npm run lint --workspace frontend
npm run prisma:validate --workspace backend
```

Database-backed tests require `backend\.env.test` to point to an isolated database with `test` in its name. For a Phase 5-only run after migrations and Prisma Client generation:

```powershell
npm run test --workspace backend -- src/tests/unit/predictionScoring.test.js src/tests/integration/predictions.test.js
```

## WebSockets and AI configuration

The browser connects locally to `ws://localhost:5001/ws?matchId=demo&since=<seq>`. Production frontend builds must use `VITE_API_URL=https://api.example.com` and `VITE_WS_URL=wss://api.example.com`. Configure `AI_PROVIDER` (`gemini`, `groq`, or `openrouter`), `AI_API_KEY`, `AI_MODEL`, and optional `AI_TIMEOUT_MS` in the backend environment. Leave them empty for labeled factual fallbacks and local chat screening. Never pass provider keys through `VITE_*`.

`REDIS_URL` is reserved but Redis pub/sub is not implemented. The currently supported live configuration uses one backend simulator/WebSocket process.

## Production preparation

Dockerfiles and `docker-compose.production.yml` build a persistent backend and static frontend. Use managed PostgreSQL and a TLS-terminating host/reverse proxy configured for HTTPS and WSS. Follow [docs/deployment.md](docs/deployment.md); nothing is deployed or created externally by these instructions.

## Additional documentation

- [docs/architecture.md](docs/architecture.md)
- [docs/api-contract.md](docs/api-contract.md)
- [docs/testing.md](docs/testing.md)
- [docs/deployment.md](docs/deployment.md)
- [docs/walkthrough.md](docs/walkthrough.md)
- [docs/verification-backlog.md](docs/verification-backlog.md)