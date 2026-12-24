# Architecture

## Communication

The React frontend uses a centralized API client for HTTP calls and a planned native WebSocket connection for live deliveries. The Express backend exposes application routes beneath `/api` and uses a centralized JSON error format.

## Database

PostgreSQL is the source of truth. Prisma models cover users, matches, innings, players, balls, predictions, chat, commentary, and innings summaries. Match IDs and delivery sequences are stored permanently. The demo match uses ID `demo`.

Ball uniqueness is enforced by `(matchId, seq)`. Prediction uniqueness is enforced by `(userId, matchId, inningsId, over)`. Prisma relation fields ensure cascading cleanup where appropriate.

## WebSocket replay

The future WebSocket handler will use database replay for `since` and maintain a live subscription. Historical replay and live append must share a match-scoped cursor or lock so a client cannot miss or duplicate an event. Each delivery will be persisted before broadcast.

## Predictions

Predictions will use database transactions to lock an over when it starts, enforce one prediction per user per match per innings per over, score completed overs, and update leaderboard data from the same transaction.

## Asynchronous AI

AI commentary will be queued after durable delivery persistence and broadcasting. AI latency will never block the real-time feed.

## Grounded AI answers

Match questions will read verified database statistics and pass only relevant grounded data to an AI provider.

## Horizontal scaling

Redis Pub/Sub will fan match events between backend instances. PostgreSQL remains authoritative for replay and state.
