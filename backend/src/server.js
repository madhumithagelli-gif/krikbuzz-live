const http = require("http");
const app = require("./app");
const prisma = require("./config/prisma");
const { validateEnv } = require("./config/env");
const { startSimulator } = require("./services/simulatorRunner");
const { createWebSocketServer } = require("./services/websocketServer");
const { recoverUnsettledPredictions } = require("./services/predictionService");
const { recoverAiJobs, startAiWorker } = require("./services/aiJobService");

const env = validateEnv();
const server = http.createServer(app);
let simulator;
let websocketServer;
let aiWorker;

server.listen(env.PORT, () => {
  console.log(`Krikbuzz Live backend listening on port ${env.PORT}`);
  websocketServer = createWebSocketServer(server);
  Promise.all([recoverUnsettledPredictions(), recoverAiJobs()])
    .then(() => {
      aiWorker = startAiWorker();
      simulator = startSimulator({
        enabled: env.NODE_ENV !== "test" && env.SIMULATOR_ENABLED,
        intervalMs: env.SIMULATOR_INTERVAL_MS,
      });
    })
    .catch((error) => {
      console.error("Backend state recovery failed; simulator was not started", {
        code:
          error && typeof error.code === "string"
            ? error.code
            : "PREDICTION_RECOVERY_FAILED",
      });
      for (const socket of websocketServer.clients) {
        socket.close(1011, "Backend startup failed");
      }
      server.close(async () => {
        await prisma.$disconnect();
        process.exitCode = 1;
      });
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
  if (aiWorker) {
    await aiWorker.stop();
  }
  if (websocketServer) {
    for (const socket of websocketServer.clients) {
      socket.close(1001, "Server shutting down");
    }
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
