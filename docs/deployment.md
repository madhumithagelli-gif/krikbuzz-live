# Deployment Preparation

## Supported topology

Deploy the frontend as static files and the backend as a persistent Node.js container/process behind a TLS-terminating reverse proxy. Use managed PostgreSQL. The backend hosts the always-running demo simulator, native WebSocket endpoint, and AI workers; it must not be deployed as a short-lived serverless function. Current runtime fan-out is single-instance; Redis scaling is not implemented.

For Vercel SPA hosting, keep the project root at `frontend`; `frontend/vercel.json` rewrites client routes such as `/signup` to `index.html`.

## Required backend environment

- `NODE_ENV=production`
- `PORT=5001`
- `DATABASE_URL` for managed PostgreSQL
- `JWT_SECRET` with a unique random secret of at least 32 characters
- `FRONTEND_URL` set to the exact public HTTPS origin
- Optional `SIMULATOR_ENABLED` and `SIMULATOR_INTERVAL_MS`
- Optional `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_TIMEOUT_MS`
- Optional backend-only `ADMIN_EMAIL` and `ADMIN_PASSWORD` for the repeatable seed

The frontend build uses public origins only:

- `VITE_API_URL=https://api.example.com` (origin, no `/api` suffix)
- `VITE_WS_URL=wss://api.example.com`

Do not use localhost URLs, JWT secrets, AI keys, or database credentials in frontend variables.

## Docker Compose

Provide variables in the shell or a private deployment environment; do not commit a production `.env`:

```powershell
$env:DATABASE_URL = "postgresql://<user>:<password>@<host>:5432/<database>?sslmode=require"
$env:JWT_SECRET = "<unique-random-secret-of-at-least-32-characters>"
$env:FRONTEND_URL = "https://app.example.com"
$env:VITE_API_URL = "https://api.example.com"
$env:VITE_WS_URL = "wss://api.example.com"
docker compose -f docker-compose.production.yml build
docker compose -f docker-compose.production.yml run --rm backend npx prisma migrate deploy --schema prisma\schema.prisma
docker compose -f docker-compose.production.yml up -d
```

The frontend container listens on host port `8080` and the backend on `5001`. Configure TLS and proxy WebSocket upgrade headers/long connection timeouts so APIs use HTTPS and `/ws` upgrades use WSS. `GET /api/health` is the backend health check. The persistent backend owns the demo simulator.

For a managed host instead of Docker, build the frontend with the same Vite variables, run `npm run prisma:generate --workspace backend` during build, run `npx prisma migrate deploy --schema backend\prisma\schema.prisma` as a release step, and start the backend with `npm run start --workspace backend`.

The checked-in migrations create the user-session table used for login tracking. Run the migration release step before serving the updated backend. Existing users remain in PostgreSQL, but tokens issued before session tracking was enabled do not have a stored session record; users must log in again after deployment.

## Manual approval and production checks

No hosting account, domain, API key, paid service, or database is created by this repository. Before exposing the app, configure TLS, production CORS, backups, database network rules, JWT/admin secrets, provider quotas, and monitoring. Verify persistent WebSocket support and do not deploy multiple simulator instances without first adding a distributed lease and pub/sub. AI keys are optional; absent credentials use labeled factual fallback behavior.
