# Deployment

## Backend

Deploy the Express service to Railway or Render. Configure `NODE_ENV=production`, `PORT`, `DATABASE_URL`, `JWT_SECRET`, and `FRONTEND_URL`. Run migrations and seed operations only through a controlled deployment process.

The platform must support long-lived WebSocket upgrades.

## Frontend

Build `frontend/dist` with `npm run build --workspace frontend` and deploy it to Vercel or a static host. Set `VITE_API_URL` and `VITE_WS_URL` at build time. Never place backend secrets in frontend variables.

## PostgreSQL

Use managed PostgreSQL. Restrict database access and use SSL according to the provider. Run `npx prisma migrate deploy` before starting the backend.

## Redis

Redis is optional for Phase 1. For horizontal scaling, configure `REDIS_URL` and deploy managed Redis.
