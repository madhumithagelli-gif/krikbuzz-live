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

### Logout

`POST /auth/logout`

Requires `Authorization: Bearer <jwt>`. Revokes only the current session and returns HTTP `204`. The token can no longer be used after revocation.

### Active sessions

`GET /admin/sessions`

Admin-only. Returns every unexpired, non-revoked session, newest activity first:

```json
{
  "sessions": [
    {
      "id": "<session-id>",
      "createdAt": "<ISO timestamp>",
      "lastSeenAt": "<ISO timestamp>",
      "expiresAt": "<ISO timestamp>",
      "user": {
        "id": "<user-id>",
        "email": "fan@example.com",
        "name": "Cricket Fan",
        "role": "fan"
      }
    }
  ]
}
```

Session records are stored in PostgreSQL; only a session ID is included in the signed JWT, not the raw token in the database. Authenticated API requests update `lastSeenAt`. Sessions are removed from this list when revoked or expired. Closing a browser without logging out leaves its session listed until the token expires.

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

## Predictions and leaderboard

Prediction data is scoped to a match cycle and innings. Each authenticated user can submit one prediction per over. Allowed run buckets are `0-5`, `6-10`, and `11+`.

### Prediction window

`GET /matches/:id/predictions/window`

Public. Returns the current eligible window, or a closed state when no innings is accepting predictions:

```json
{"window":{"status":"open","isOpen":true,"cycleId":"<cycle-id>","cycleNumber":1,"innings":1,"inningsId":"<innings-id>","over":2,"currentOver":1,"lockReason":null}}
```

The current over is available until its first delivery is committed; after it begins, the following over is the eligible window. Predictions lock on that over's first delivery, including a wide or no-ball.

### Submit a prediction

`POST /matches/:id/predictions`

Requires `Authorization: Bearer <jwt>`. Request:

```json
{"innings":1,"over":2,"bucket":"6-10"}
```

Success returns HTTP `201` with `{ "prediction": { ... } }`. A closed/stale window or duplicate user/over prediction returns `409`; malformed input returns `400`; missing or invalid authentication returns `401`. Public signup roles and request-provided roles do not affect prediction ownership.

### Prediction history

`GET /matches/:id/predictions/mine`

Requires authentication. Returns the current user's latest 100 predictions, including cycle, innings, status, actual over runs, score, and settlement timestamp. No other user's prediction history is exposed.

### Leaderboard

`GET /matches/:id/leaderboard`

Public. Aggregates settled predictions across all cycles of the match. Entries include rank, user ID, display name, total points, settled/correct counts, and accuracy; email addresses and credentials are not returned. Exact-bucket predictions earn 10 points, adjacent buckets 3, and other buckets 0. Rankings use points, correct predictions, display name, then user ID as deterministic tie-breakers.

`GET /matches/:id/leaderboard/me` requires authentication and returns the current user's ranked entry, if any, plus the current cycle ID.

Predictions lock when the predicted over starts. At the over's completion they are settled from persisted delivery totals (including extras). If an innings ends partway through an over, a started over is settled from the deliveries played; predictions for unstarted overs are cancelled. Settlement is transactional and idempotent. Startup recovery reconciles unsettled rows against persisted balls before the automatic simulator is started.

## Fan chat

### Chat history

`GET /matches/:id/chat?before=<message-id>`

Public; returns the latest 50 messages in chronological order. `before` pages toward older messages, using a stable `(createdAt, id)` cursor. Responses include a public display name and timestamp only.

### Submit chat

`POST /matches/:id/chat`

Requires a Bearer token. Request:

```json
{"text":"Hello everyone!"}
```

Success returns HTTP `201` with `{ "message": { "id", "matchId", "userId", "name", "text", "createdAt" } }`. Text is trimmed and limited to 500 characters. The server permits five messages per user per match per ten seconds; a serialized PostgreSQL transaction enforces the limit and returns `429` when exceeded. Disallowed content returns `422` and is neither persisted nor broadcast. Accepted messages are saved before the `chat.message` WebSocket event is published.

When an AI provider is configured, moderation requires a validated structured response. If the provider is unavailable, a local blocklist/spam screen is used and documented as a non-AI fallback; this local policy is not a full moderation classifier.

## Ask the Match and AI outputs

### Ask the Match

`POST /matches/:id/ask`

Request:

```json
{"question":"Who is the top scorer?"}
```

Returns `{ "answer": "..." }`. Only supported statistic intents are answered. Counts and numerical facts are calculated from PostgreSQL; the optional LLM receives only the resulting fact and its response is checked for unsupported numerical claims and player names. Unsupported questions receive: `I don't have enough recorded match data to answer that question.` Requests are rate limited. Provider credentials and user data are never sent.

`GET /matches/:id/ask/status` reports whether a provider is configured and its provider/model name; it does not disclose keys.

### Commentary and innings summaries

`GET /matches/:id/commentary?since=<seq>` returns up to 50 ball-linked commentary lines. `GET /matches/:id/summaries` returns saved innings summaries, each with exactly three highlights. Commentary and summaries are generated asynchronously from persisted ball data. Their `commentary.ready` and `innings_summary.ready` WebSocket events are separate from delivery cursor advancement. Without a provider, deterministic factual fallback output is labeled `factual_fallback`; it is not claimed to be AI-generated. Provider jobs retry with bounded backoff and recover after restarts.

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

Each transaction locks the match row, allocates the next global sequence, updates the ball/innings/match/cycle, and writes ordered outbox events atomically. Prediction submissions use the same match-row lock, serializing acceptance with the start of a delivery. Events are published after commit in `(seq, ordinal)` order. Event types include `match_cycle_started`, `over_started`, `ball`, `over_completed`, `innings_completed`, `match_completed`, `prediction.window.open`, `prediction.window.locked`, `prediction.settled`, `prediction.cancelled`, `leaderboard.updated`, `chat.message`, `commentary.ready`, and `innings_summary.ready`.

The simulator models T20 innings (20 overs and 10 wickets), runs, wides, no-balls, byes, leg-byes, striker rotation, innings transitions, chases, and match results. Dismissals are intentionally simplified to legal, scoreless deliveries of the striker. This is a deterministic scoring engine with weighted random outcome generation, not a full rules engine or a real match-data feed.

## Native WebSocket

Connect to the exact endpoint:

`ws://localhost:5001/ws?matchId=demo&since=42`

`matchId` is required. `since` is an optional non-negative integer sequence cursor and defaults to `0`. The server first sends ordered historical `ball` messages with sequences greater than `since`, then sends `replay_complete` with the replay cursor, and then forwards future match events.

Example:

```json
{"type":"ball","matchId":"demo","seq":43,"over":8,"deliveryNumber":2,"batsman":"<name>","bowler":"<name>","battingRuns":1,"extraRuns":0,"runningRuns":0,"totalRuns":1,"extraType":"none","isLegal":true,"wicket":false,"snapshot":{"runs":43,"wickets":2,"legalBalls":50}}
```

```json
{"type":"replay_complete","matchId":"demo","cursor":43}
```

The browser reconnects after a close, reconnecting with the highest sequence it has received. The server de-duplicates replay/live overlap by sequence and emits ordered database replay before future events for that connection.

Prediction lifecycle events carry match/cycle/innings/over identifiers and aggregate counts only. Chat broadcasts contain persisted public message fields only. After relevant events or replay completion, the browser refreshes authorized prediction history, public leaderboard, and bounded chat/AI history through REST endpoints.

## Environment, admin, and security

Configure `DATABASE_URL`, `PORT`, `FRONTEND_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `SIMULATOR_ENABLED`, and `SIMULATOR_INTERVAL_MS` in `backend/.env`. Production must use a unique JWT secret with at least 32 characters. CORS allows the configured frontend origin. Never put backend credentials or AI keys in frontend `VITE_*` variables.

Create or update the admin through the environment-based seed only: set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the backend environment, then run `npm run prisma:seed --workspace backend`. The password must meet the configured minimum and bcrypt byte limit. The seed is repeatable and never grants admin rights through public signup. Admin authorization always reads the current role from PostgreSQL.

The frontend holds the JWT in `sessionStorage` to restore the session after a page refresh in the current tab without retaining it across browser restarts. This avoids cookie/CSRF complexity for the current API but leaves the token readable to injected scripts; XSS prevention remains important. Passwords are never stored by the frontend.

## Tests

Integration tests use real PostgreSQL. Set `TEST_DATABASE_URL` in `backend/.env.test` to a separate database whose name includes `test`, then apply the checked-in migrations with `npx prisma migrate deploy --schema prisma/schema.prisma` from the backend directory. The test suite refuses to run without the separate test database configuration; never use the development database for tests.

Run all backend tests with `npm run test --workspace backend`. Focused Phase 5 scoring and PostgreSQL tests use `npm run test --workspace backend -- src/tests/unit/predictionScoring.test.js src/tests/integration/predictions.test.js`. Frontend verification uses `npm run lint --workspace frontend` and `npm run build --workspace frontend`.

## Not implemented

Redis multi-instance fan-out, PWA/offline scorecards, Web Push, and voice input remain unimplemented optional extensions. WebSocket delivery replay is implemented for public match IDs.
