const { simulateNextBall } = require("./simulationService");

function safeErrorDetails(error) {
  return {
    code:
      error && typeof error.code === "string"
        ? error.code
        : "SIMULATOR_TICK_FAILED",
    message:
      error && error.statusCode && typeof error.message === "string"
        ? error.message
        : "Unexpected simulator error",
  };
}

function startSimulator({
  enabled,
  intervalMs,
  matchId = "demo",
  simulate = simulateNextBall,
  logger = console,
}) {
  if (!enabled) {
    return { stop: async () => {} };
  }

  let stopping = false;
  let inFlight = null;

  const tick = () => {
    if (stopping || inFlight) return;
    inFlight = simulate({ matchId })
      .catch((error) => {
        logger.error("Simulator tick failed", safeErrorDetails(error));
      })
      .finally(() => {
        inFlight = null;
      });
  };

  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();

  return {
    async stop() {
      stopping = true;
      clearInterval(timer);
      if (inFlight) {
        await inFlight;
      }
    },
  };
}

module.exports = { startSimulator };
