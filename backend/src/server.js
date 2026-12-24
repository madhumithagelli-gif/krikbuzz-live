const http = require("http");
const app = require("./app");
const prisma = require("./config/prisma");
const { validateEnv } = require("./config/env");

const env = validateEnv();
const server = http.createServer(app);

server.listen(env.PORT, () => {
  console.log(`Krikbuzz Live backend listening on port ${env.PORT}`);
});

async function shutdown(signal) {
  console.log(`${signal} received; shutting down gracefully`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });

  setTimeout(() => {
    process.exit(1);
  }, 10000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
