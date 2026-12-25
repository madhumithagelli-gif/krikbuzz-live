# API Contract

All routes below are served beneath `http://localhost:5001/api` in the local configuration. Errors use `{ "error": { "code": "...", "message": "..." } }`.

## Health

`GET /health`

Public. Returns HTTP `200`:

```json
{"status":"ok"}
```

## Authentication

### Signup

`POST /auth/signup`

Request:

```json
{"email":"fan@example.com","password":"StrongPassword123!","name":"Cricket Fan"}
```

Success returns HTTP `201`:

```json
{"token":"<jwt>","user":{"id":"<id>","email":"fan@example.com","name":"Cricket Fan","role":"fan"}}
```

Email is trimmed and lowercased. Password length is 12–128 characters and bcrypt input is limited to 72 UTF-8 bytes. Signup always creates a fan; role fields are rejected. Duplicate email returns `409`; invalid input returns `400`.

### Login

`POST /auth/login`

Request:

```json
{"email":"fan@example.com","password":"StrongPassword123!"}
```

Success returns HTTP `200` with the same `{ "token", "user" }` shape as signup. Invalid credentials return HTTP `401` with a generic message. Signup and login are rate limited.

### Current user

`GET /auth/me`

Requires `Authorization: Bearer <jwt>`. Returns the authenticated public profile:

```json
{"user":{"id":"<id>","email":"fan@example.com","name":"Cricket Fan","role":"fan"}}
```

Password hashes are never included in API responses.

## Matches

### List matches

`GET /matches`

Public. Returns `{ "matches": [...] }`. Each item includes its teams, status, current cycle/innings summary, latest persisted sequence, and most recent completed-cycle result when available.

### Match detail

`GET /matches/:id`

Public. Returns `{ "match": { ... } }` with the same summary shape as a list item. An unknown ID returns `404 MATCH_NOT_FOUND`.

### Scorecard

`GET /matches/:id/scorecard`

Public. Returns the match summary, current/latest cycle, per-innings batting and bowling figures, extras, fall of wickets, current batters/bowler, recent deliveries, and completed-cycle results. Figures are calculated from persisted deliveries.

### Ball replay

`GET /matches/:id/balls?since=42`

Public. `since` is an optional non-negative integer sequence cursor; it defaults to `0`. The response contains only deliveries with a greater sequence, in ascending sequence order:

```json
{
  "matchId":"demo",
  "since":42,
  "balls":[
    {
      "id":"<id>",
      "matchId":"demo",
      "cycleId":"<cycle-id>",
      "cycleNumber":1,
      "inningsId":"demo-cycle-1-innings-1",
      "innings":1,
      "seq":43,
      "over":8,
      "overNumber":8,
      "deliveryNumber":2,
      "strikerId":"<player-id>",
      "nonStrikerId":"<player-id>",
      "bowlerId":"<player-id>",
      "batsman":"<name>",
      "bowler":"<name>",
      "battingRuns":1,
      "extraRuns":0,
      "runningRuns":0,
      "totalRuns":1,
      "extraType":"none",
      "isLegal":true,
      "wicket":false,
      "wicketKind":null,
      "wicketPlayerId":null,
      "wicketPlayer":null,
      "snapshot":{"runs":43,"wickets":2,"legalBalls":50},
      "timestamp":"<ISO timestamp>"
    }
  ]
}
```

Malformed cursors return HTTP `400 INVALID_SEQUENCE`. The sequence is match-wide and remains monotonic across innings, completed cycles, and server restarts.

### Admin simulation step

`POST /matches/:id/simulate`

Requires a valid database-backed admin session. It commits one generated delivery and updated score state in a PostgreSQL transaction, then returns HTTP `200`:

```json
{
  "ball":{"matchId":"demo","seq":43,"totalRuns":1},
  "match":{"id":"demo","latestSeq":43,"runs":43},
  "result":null
}
```

Missing/invalid/expired authentication returns `401`; authenticated fans receive `403`; an unknown match returns `404`. A lineup with fewer than 11 players or fewer than five bowling-eligible players returns a service error instead of recording a partial delivery.

## Simulator and delivery rules

The demo simulator starts automatically with the backend unless `SIMULATOR_ENABLED=false`. `SIMULATOR_INTERVAL_MS` defaults to `2000` and is constrained to 100–3000 milliseconds. The runner does not overlap its own ticks, waits for in-flight work during graceful shutdown, and is disabled in test mode.

Each transaction locks the match row, allocates the next global sequence, updates the ball/innings/match/cycle, and writes ordered outbox events atomically. Events are published after commit in `(seq, ordinal)` order. Internal event types are `match_cycle_started`, `over_started`, `ball`, `over_completed`, `innings_completed`, and `match_completed`. The current frontend polls match detail, scorecard, and ball replay every two seconds; a network WebSocket endpoint is not part of this phase.

The simulator models T20 innings (20 overs and 10 wickets), runs, wides, no-balls, byes, leg-byes, striker rotation, innings transitions, chases, and match results. Dismissals are intentionally simplified to legal, scoreless deliveries of the striker. This is a deterministic scoring engine with weighted random outcome generation, not a full rules engine or a real match-data feed.

## Environment, admin, and security

Configure `DATABASE_URL`, `PORT`, `FRONTEND_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `SIMULATOR_ENABLED`, and `SIMULATOR_INTERVAL_MS` in `backend/.env`. Production must use a unique JWT secret with at least 32 characters. CORS allows the configured frontend origin. Never put backend credentials or AI keys in frontend `VITE_*` variables.

Create or update the admin through the environment-based seed only: set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the backend environment, then run `npm run prisma:seed --workspace backend`. The password must meet the configured minimum and bcrypt byte limit. The seed is repeatable and never grants admin rights through public signup. Admin authorization always reads the current role from PostgreSQL.

The frontend holds the JWT in `sessionStorage` to restore the session after a page refresh in the current tab without retaining it across browser restarts. This avoids cookie/CSRF complexity for the current API but leaves the token readable to injected scripts; XSS prevention remains important. Passwords are never stored by the frontend.

## Tests

Integration tests use real PostgreSQL. Set `TEST_DATABASE_URL` in `backend/.env.test` to a separate database whose name includes `test`, then apply the checked-in migrations with `npx prisma migrate deploy --schema prisma/schema.prisma` from the backend directory. The test suite refuses to run without the separate test database configuration; never use the development database for tests.

Run all backend tests with `npm run test --workspace backend`. Frontend verification uses `npm run lint --workspace frontend` and `npm run build --workspace frontend`.

## Not implemented

Prediction submission/scoring, leaderboard, chat, AI assistant/commentary, and network WebSocket replay are future work. No placeholder response claims those features are active.
