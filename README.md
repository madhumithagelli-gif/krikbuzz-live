# Krikbuzz Live

Krikbuzz Live is a production-oriented real-time cricket match centre with fan predictions, chat, commentary, leaderboards, and an AI match assistant.

## Current implementation status

Phases 1 and 2 provide the monorepo and UI foundation, health endpoint, PostgreSQL/Prisma schema and demo seed, real JWT/bcrypt authentication, role-based admin authorization, and auth screens. Match simulation, WebSocket feed, predictions, chat, and AI features remain planned; the admin simulation route intentionally returns HTTP 501.

## Technology stack

- React, Vite, JavaScript, Tailwind CSS, Lucide React, React Router
- Node.js, Express, native WebSockets, Zod
- PostgreSQL, Prisma
- JWT and bcryptjs
- Jest and Supertest
- Redis and AI providers prepared for future phases

## Prerequisites

- Node.js 20 or newer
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

## Running

```powershell
npm run dev
```

Frontend: `http://localhost:5173` (Vite uses the next available port if that port is occupied)  
Backend health: `http://localhost:5001/api/health`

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

Backend variables are documented in `backend/.env.example`; the frontend uses `frontend/.env.example`. `VITE_API_URL` is the backend origin (without `/api`); the centralized client adds that prefix. Set `FRONTEND_URL` to the exact Vite origin if Vite selects an alternate port. Set a unique `JWT_SECRET` of at least 32 characters in production. AI and Redis settings are optional. Never expose backend secrets through `VITE_*` variables.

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

Authentication integration tests use real PostgreSQL and refuse to run unless `TEST_DATABASE_URL` points to a separate database whose name includes `test`. Create `backend/.env.test` from the example and apply migrations to that database:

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

See [docs/api-contract.md](docs/api-contract.md). Health, signup, login, current-user, and admin-gated simulation (501 placeholder) endpoints are implemented.

## Testing

```powershell
npm run test --workspace backend
npm run build --workspace frontend
npm run lint --workspace frontend
npm run prisma:validate --workspace backend
```

## Roadmap

Later phases add JWT authentication and roles, persistent sequenced deliveries, native WebSocket replay, predictions and leaderboards, moderated chat, AI commentary and grounded questions, Redis scaling, PWA scorecards, voice queries, and push notifications.