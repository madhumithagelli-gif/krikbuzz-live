# API Contract

## Implemented

### Health

`GET /api/health`

Response: `200`

```json
{"status":"ok"}
```

This endpoint is public and does not require authentication.

### Signup

`POST /api/auth/signup`

Request:

```json
{"email":"fan@example.com","password":"StrongPassword123!","name":"Cricket Fan"}
```

Success: HTTP `201`

```json
{"token":"<jwt>","user":{"id":"<id>","email":"fan@example.com","name":"Cricket Fan","role":"fan"}}
```

Email is trimmed and lowercased. Passwords must be 12–128 characters and at most 72 UTF-8 bytes (bcrypt's input limit). Signup always assigns `fan`; role fields are rejected. Duplicate email returns HTTP `409`, invalid input returns HTTP `400`.

### Login

`POST /api/auth/login`

Request:

```json
{"email":"fan@example.com","password":"StrongPassword123!"}
```

Success: HTTP `200`, with the same `{ "token", "user" }` shape as signup. Invalid credentials return HTTP `401` with a generic message. Signup and login are rate limited.

### Current user

`GET /api/auth/me`

Requires `Authorization: Bearer <jwt>`. Returns:

```json
{"user":{"id":"<id>","email":"fan@example.com","name":"Cricket Fan","role":"fan"}}
```

User profiles never include password hashes.

### Simulation placeholder

`POST /api/matches/:id/simulate`

Requires an authenticated admin. Missing/invalid credentials return `401`, fans receive `403`, and admins receive `501 SIMULATOR_NOT_IMPLEMENTED` until a later phase.

## Planned contracts

These routes are intentionally not implemented in Phase 1.

### Matches

`GET /api/matches`

### Match balls

`GET /api/matches/:id/balls?since=0`

Response: `{"balls":[]}`

### Native WebSocket

`/ws?matchId=demo&since=0`

Every ball message must have the shape:

```json
{"type":"ball","seq":1}
```

`seq` must be an increasing integer. Replay must be ordered and must not duplicate or skip deliveries.

### Predictions

`POST /api/matches/:id/predictions`

Request: `{"innings":"string","over":1,"bucket":"0-5"}`

Bucket values are exactly `0-5`, `6-10`, and `11+`.

`GET /api/matches/:id/leaderboard`

### Chat

`POST /api/matches/:id/chat`

Request: `{"text":"string"}`

### Match AI

`POST /api/matches/:id/ask`

Request: `{"question":"string"}`

Response: `{"answer":"string"}`

## Security and setup

Configure `JWT_SECRET` with at least 32 random characters in production, `JWT_EXPIRES_IN` with a positive duration, and `FRONTEND_URL` with the allowed frontend origin. Create an admin only by setting `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the backend environment and running the repeatable Prisma seed. Public signup does not accept roles.

For example, create a signed-in session:

```powershell
$body = @{ email = "fan@example.com"; password = "StrongPassword123!"; name = "Cricket Fan" } | ConvertTo-Json
$session = Invoke-RestMethod -Method Post -Uri "http://localhost:5001/api/auth/signup" -ContentType "application/json" -Body $body
Invoke-RestMethod -Uri "http://localhost:5001/api/auth/me" -Headers @{ Authorization = "Bearer $($session.token)" }
```

Browser JWTs are held in `sessionStorage` for refresh restoration within a tab. This is not an HttpOnly cookie and remains readable by injected scripts; frontend XSS prevention is important. Test authentication with a separate `TEST_DATABASE_URL` database and run `npm run test --workspace backend`.
