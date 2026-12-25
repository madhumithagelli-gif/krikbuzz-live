# Evaluator Walkthrough

## Design answers

1. **How does a reconnecting fan receive missed balls?** The browser reconnects with its last contiguous ball sequence. The WebSocket server snapshots the database high-water mark, pages persisted balls in ascending order, and buffers live events registered before replay begins. It removes overlap and drains buffered events; the browser refuses to advance across a gap.
2. **How are replay races prevented?** A connection subscribes before reading the high-water mark. Committed events arriving during paged replay are buffered, database replay is bounded in pages, and overlapping ball sequences are de-duplicated before live mode.
3. **How is statistic fabrication prevented?** Ask-the-Match accepts only known statistic intents and calculates facts from PostgreSQL. The optional model sees a verified fact only; unsupported intents are refused and generated numerical/name claims are checked.
4. **How are duplicate predictions prevented?** A unique cycle/user/match/innings/over database key is combined with a transaction and the match-row lock.
5. **How are predictions locked?** The simulator changes pending predictions to locked in the same match transaction as the first delivery of the over, including illegal wides/no-balls.
6. **How are duplicate points prevented?** Settlement only updates rows in `locked` state and writes actual values, points, and settled status atomically. Startup recovery applies the same guarded transition.
7. **How does moderation work?** A configured provider returns validated structured categories before storage. Provider outages use an explicitly disclosed local keyword/spam fallback; it is not called AI moderation and is less comprehensive.
8. **How is chat rate limiting enforced?** A PostgreSQL user-row lock serializes same-user chat submissions; a transaction counts messages in the previous ten seconds for that match before inserting.
9. **How does the simulator recover after restart?** Match sequence and score state are persisted in PostgreSQL. Startup reconciles unsettled predictions and stale AI jobs before the simulator begins.
10. **What breaks first at 100,000 fans?** A single Node process, per-connection WebSocket memory/network bandwidth, and process-local event fan-out. Current local benchmark is not evidence for that scale.
11. **How would Redis improve scale?** Redis Pub/Sub or a durable stream would fan out committed events across WebSocket instances. PostgreSQL remains authoritative for scoring/replay; a single elected simulator must continue writing authoritative state.
12. **How does offline caching distinguish cached/live data?** A PWA/offline scorecard cache is not implemented. Do not present cached values as live; the current connection indicator shows live/reconnecting/offline explicitly.

## Demo sequence

1. Open the live demo and point out the persisted scoreboard, connection state, ball feed, scorecard, and factual/AI commentary source label.
2. Sign up as a fan, predict the eligible over, submit a chat message, and ask a supported scorecard question.
3. Watch an over start; show the prediction lock, then settlement/points and leaderboard update.
4. Disconnect/reconnect the browser and show missed balls replay in sequence.
5. Show the admin route using an environment-seeded admin, then explain that the simulator remains PostgreSQL-backed.
6. State honestly whether an AI provider is configured, that Redis/PWA/Push/voice are not implemented, and present the actual local 50-client benchmark output.
