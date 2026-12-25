const http = require("http");
const app = require("./app");
const prisma = require("./config/prisma");
const { validateEnv } = require("./config/env");
const { startSimulator } = require("./services/simulatorRunner");

const env = validateEnv();
const server = http.createServer(app);
let simulator;

server.listen(env.PORT, () => {
  console.log(`Krikbuzz Live backend listening on port ${env.PORT}`);
  simulator = startSimulator({
    enabled: env.NODE_ENV !== "test" && env.SIMULATOR_ENABLED,
    intervalMs: env.SIMULATOR_INTERVAL_MS,
  });
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received; shutting down gracefully`);
  const shutdownTimeout = setTimeout(() => {
    process.exit(1);
  }, 10000);
  shutdownTimeout.unref();
  if (simulator) {
    await simulator.stop();
  }
  server.close(async () => {
    try {
      await prisma.$disconnect();
      clearTimeout(shutdownTimeout);
      process.exit(0);
    } catch (error) {
      console.error("Backend shutdown failed", {
        code:
          error && typeof error.code === "string"
            ? error.code
            : "SHUTDOWN_FAILED",
      });
      clearTimeout(shutdownTimeout);
      process.exit(1);
    }
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
