# Architecture

## Application and communication

The React frontend uses a centralized API client for HTTP calls. It polls match summary, scorecard, and sequence-cursor ball replay without overlapping requests. Express serves application routes beneath `/api` and formats errors centrally. A network WebSocket feed is not implemented in this phase.

## Authentication and authorization

PostgreSQL is the source of truth for users and roles. Signup stores bcryptjs password hashes and always assigns the `fan` role. JWTs use a configured secret, issuer, audience, algorithm, and expiration. Protected routes validate the token and retrieve the current user and role from PostgreSQL; authorization never trusts frontend role data.

## Database and scoring

PostgreSQL/Prisma models persist users, matches, match cycles, innings, players, deliveries, match-event outbox entries, predictions, chat, commentary, and innings summaries. The demo match uses ID `demo`; its repeatable seed upserts the 11-player roster without resetting match state.

`Match.latestSeq` is the global, match-wide delivery cursor. `(matchId, seq)` is unique. `MatchCycle` separates repeated T20 games while preserving that cursor. Each `Innings` row persists its scoreboard and current player IDs. `Ball` rows preserve delivery details and the post-delivery snapshot.

The scoring engine models 20 overs, 10 wickets, legal-ball and extras accounting, strike rotation, run/required rates, and innings/match results. The supported simulation dismissals are intentionally restricted to legal, scoreless deliveries of the striker. This bounded demo engine is not a complete interpretation of cricket laws.

## Simulator transactions and event ordering

The backend starts a demo-match runner unless `SIMULATOR_ENABLED=false`; its default interval is 2000ms and the configured maximum is 3000ms. The runner does not overlap its own ticks and is disabled in test mode.

Each tick opens a Prisma transaction and locks its `Match` row with `SELECT ... FOR UPDATE`. While holding that lock, the transaction reads the latest sequence, computes the delivery, creates its `Ball`, updates `Innings` and `Match` state, handles innings/cycle transitions, and writes corresponding outbox records. The unique match/sequence constraint is an additional integrity guard. A failed transaction leaves no partial cycle, innings, ball, event, or cursor update.

After commit, a per-match serialized publisher drains pending outbox records in `(seq, ordinal)` order and marks each published. Internal lifecycle events are `match_cycle_started`, `over_started`, `ball`, `over_completed`, `innings_completed`, and `match_completed`. Clients replay balls with `GET /api/matches/:id/balls?since=<seq>`; the polling dashboard deduplicates by sequence and keeps recent deliveries in order.

## Security and operations

Authentication endpoints are rate limited. JWTs are stored in browser `sessionStorage` for same-tab refresh restoration; this is readable to injected scripts, so frontend XSS protection remains a security requirement. CORS uses the configured `FRONTEND_URL`. Admin seed credentials are environment-only; public signup cannot create admins. Test integration suites use a dedicated PostgreSQL database and never reset the development database.

## Future work

The following are not implemented: native WebSocket replay, prediction locks/scoring and leaderboards, moderated chat, AI commentary/questions, Redis fan-out, PWA scorecards, voice queries, and push notifications. If scaling beyond one backend process, use a durable cross-process broker such as Redis for live event fan-out while retaining PostgreSQL as the authority for replay and score state.
