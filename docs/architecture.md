# Architecture

## Runtime

React/Vite serves the match centre and calls the Express API beneath `/api`. The same persistent Node process runs the simulator, native `/ws` server, and a bounded three-worker AI job pool. PostgreSQL through Prisma is the source of truth for scores, auth, chat, predictions, commentary, and AI jobs. Redis is optional infrastructure and is not currently wired into the application.

```text
React dashboard ── HTTP /api ── Express ── Prisma ── PostgreSQL
       │                           │
       └──── WebSocket /ws ────────┤
                                   ├── match transaction + ordered outbox
                                   ├── simulator (one process)
                                   └── persistent AI job workers ── Gemini/Groq/OpenRouter
```

## Match transactions and WebSockets

`Match.latestSeq` is a persistent match-wide cursor and `(matchId, seq)` is unique. A simulator tick locks the match row, commits the delivery/innings/cycle and event outbox records in one transaction, then publishes the committed outbox in `(seq, ordinal)` order. Prediction submissions use that same row lock so locking and accepted predictions serialize with the first ball of an over.

WebSocket clients connect at `/ws?matchId=<id>&since=<seq>`. The server registers the client before reading the replay high-water mark, pages historical balls in sequence order, and buffers concurrent live events. It de-duplicates replay/live overlap, drains the live buffer, sends pings, bounds both replay and socket buffers, and closes slow clients. The browser only advances its processed cursor through contiguous sequences; a gap triggers reconnect replay with exponential backoff and jitter. Match REST endpoints load initial state and recover bounded chat/commentary/scorecard data; normal ball updates are WebSocket-driven.

Non-ball events share the outbox but do not move the ball cursor. Chat, predictions, leaderboard, commentary, and innings-summary events refresh their matching data separately.

## Data model

- `Match`, `MatchCycle`, `Innings`, `Player`, and `Ball` persist simulator state, player references, complete deliveries, and snapshots.
- `MatchEventOutbox` stores ordered post-commit events.
- `User` and `Prediction` store database-backed identities, roles, cycle-scoped predictions, settlement facts, and points.
- `ChatMessage` persists moderated user messages.
- `AiJob`, `Commentary`, and `InningsSummary` support restart-recoverable asynchronous commentary and summaries. Completed facts are rebuilt only from saved balls.

The demo match is `demo`. Its seed upserts teams and players without resetting deliveries or match status.

## Predictions and leaderboard

The prediction window is computed from the active innings. A fan may predict the current over before its first delivery or the next over after it starts. The first delivery (including wides/no-balls) locks pending predictions. Settlements use persisted `Ball.totalRuns`; terminal partial overs are settled from balls played and never-started overs are cancelled. A guarded status transition and one transaction prevent duplicate awards. Rankings aggregate settled predictions across all cycles of the match with deterministic tie-breakers.

## Chat and AI

Chat text is length-validated, moderated before storage, escaped by React's text rendering, and rate-limited under a locked database user row. If a configured provider fails, a disclosed local keyword/spam screen is used; it is not represented as AI moderation.

Ask the Match recognizes a fixed set of statistic intents, calculates answers from persisted scorecard/ball data, and never executes user-provided SQL. When configured, an LLM may rewrite only a verified fact; unsupported questions receive a fixed refusal. Commentary and three-highlight innings summaries run asynchronously from persisted delivery facts in a persistent job queue, with bounded retries and factual fallback.

## Security and operations

Authentication checks JWTs and reloads roles from PostgreSQL. Admin credentials, JWT secrets, and AI keys are backend environment variables. Browser JWTs remain in same-tab `sessionStorage` (XSS-readable). CORS allows the configured frontend origin. Automated integration tests require a separate database whose name includes `test`; tests never reset the development database.

## Scaling boundary

One backend process is the supported live-simulator configuration. The row lock prevents duplicate ticks only within the simulator's PostgreSQL critical section, but there is no distributed simulator lease or cross-instance WebSocket pub/sub. At high fan counts, a broker such as Redis would distribute outbox events and a single elected simulator would continue writing authoritative PostgreSQL state. Horizontal scaling and production load characteristics are not verified.
