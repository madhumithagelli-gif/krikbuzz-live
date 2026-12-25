FROM node:22-bookworm-slim

WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci

COPY backend ./backend
RUN npm run prisma:generate --workspace backend

ENV NODE_ENV=production
ENV PORT=5001
EXPOSE 5001
WORKDIR /app/backend
CMD ["node", "src/server.js"]
