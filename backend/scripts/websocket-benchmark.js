const WebSocket = require("ws");

const clientCount = 50;
const disconnectCount = 10;
const deliveryCount = 5;
const timeoutMs = 45_000;
const apiUrl = (process.env.API_URL || "http://localhost:5001/api").replace(/\/$/, "");
const wsUrl = (process.env.WS_URL || apiUrl.replace(/^http/, "ws").replace(/\/api$/, "")).replace(/\/$/, "");
const matchId = process.env.MATCH_ID || "demo";
const openSockets = new Set();

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readLatestSeq() {
  const response = await fetch(`${apiUrl}/matches/${encodeURIComponent(matchId)}`);
  if (!response.ok) throw new Error(`Match API returned HTTP ${response.status}`);
  const payload = await response.json();
  return payload.match.latestSeq;
}

function connectClient(since, priorMessages = []) {
  const socket = new WebSocket(
    `${wsUrl}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`,
  );
  openSockets.add(socket);
  socket.once("close", () => openSockets.delete(socket));
  const client = {
    socket,
    messages: [...priorMessages],
    replayComplete: false,
    opened: new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    }),
    replayed: null,
  };
  client.replayed = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("WebSocket replay timed out")), timeoutMs);
    socket.on("message", (raw) => {
      let event;
      try {
        event = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (event.type === "replay_complete" && !client.replayComplete) {
        client.replayComplete = true;
        clearTimeout(timeout);
        resolve();
      }
      if (event.type === "ball") {
        client.messages.push({
          seq: event.seq,
          receivedAt: Date.now(),
          publishedAt: event.publishedAt,
        });
      }
    });
  });
  return client;
}

async function waitForSequence(clients, sequence, deadline) {
  while (Date.now() < deadline) {
    if (clients.every((client) => client.messages.some((message) => message.seq >= sequence))) {
      return;
    }
    await wait(50);
  }
  throw new Error(`Timed out waiting for delivery ${sequence}`);
}

function contiguousCursor(client, initialSequence) {
  const sequences = new Set(client.messages.map((message) => message.seq));
  let cursor = initialSequence;
  while (sequences.has(cursor + 1)) cursor += 1;
  return cursor;
}

async function run() {
  const startedAt = Date.now();
  const baseSequence = await readLatestSeq();
  const targetSequence = baseSequence + deliveryCount;
  let clients = Array.from({ length: clientCount }, () => connectClient(baseSequence));
  await Promise.all(clients.map((client) => client.opened));
  await Promise.all(clients.map((client) => client.replayed));

  const firstWaveDeadline = Date.now() + timeoutMs;
  await waitForSequence(clients, baseSequence + 3, firstWaveDeadline);
  const disconnected = clients.slice(0, disconnectCount);
  const active = clients.slice(disconnectCount);
  for (const client of disconnected) client.socket.close();

  const latestSequenceDeadline = Date.now() + timeoutMs;
  let latest = baseSequence;
  while (Date.now() < latestSequenceDeadline) {
    latest = await readLatestSeq();
    if (latest >= targetSequence) break;
    await wait(200);
  }
  if (latest < targetSequence) {
    throw new Error("Timed out waiting for the demo simulator to generate deliveries");
  }
  await waitForSequence(active, targetSequence, Date.now() + timeoutMs);

  const reconnecting = disconnected.map((client) =>
    connectClient(
      contiguousCursor(client, baseSequence),
      client.messages,
    ),
  );
  await Promise.all(reconnecting.map((client) => client.opened));
  await Promise.all(reconnecting.map((client) => client.replayed));
  clients = [...active, ...reconnecting];
  await waitForSequence(clients, targetSequence, Date.now() + timeoutMs);

  const expectedSequences = Array.from(
    { length: deliveryCount },
    (_, index) => baseSequence + index + 1,
  );
  const missing = [];
  const duplicateCount = { value: 0 };
  for (const [index, client] of clients.entries()) {
    const received = client.messages
      .map((message) => message.seq)
      .filter((sequence) => sequence > baseSequence && sequence <= targetSequence);
    const unique = new Set(received);
    duplicateCount.value += received.length - unique.size;
    for (const sequence of expectedSequences) {
      if (!unique.has(sequence)) missing.push({ client: index + 1, sequence });
    }
  }

  const latencies = clients
    .flatMap((client) => client.messages)
    .filter(
      (message) =>
        message.seq > baseSequence &&
        message.seq <= targetSequence &&
        Number.isFinite(message.publishedAt),
    )
    .map((message) => Math.max(0, message.receivedAt - message.publishedAt))
    .sort((left, right) => left - right);
  const percentile = (fraction) =>
    latencies.length
      ? latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * fraction) - 1)]
      : null;
  const report = {
    environment: "local development",
    matchId,
    clients: clientCount,
    deliveries: deliveryCount,
    expectedMessages: clientCount * deliveryCount,
    receivedMessages: clients.reduce(
      (count, client) =>
        count +
        client.messages.filter(
          (message) =>
            message.seq > baseSequence && message.seq <= targetSequence,
        ).length,
      0,
    ),
    missingMessages: missing.length,
    duplicateMessages: duplicateCount.value,
    latencySamples: latencies.length,
    averageLatencyMs: latencies.length
      ? Number((latencies.reduce((sum, value) => sum + value, 0) / latencies.length).toFixed(2))
      : null,
    p95LatencyMs: percentile(0.95),
    p99LatencyMs: percentile(0.99),
    maxLatencyMs: latencies.length ? latencies[latencies.length - 1] : null,
    reconnectClients: disconnectCount,
    reconnectReplay: missing.length === 0 ? "complete and ordered" : "incomplete",
    durationMs: Date.now() - startedAt,
  };
  for (const client of clients) client.socket.close();
  console.log(JSON.stringify(report, null, 2));
  if (
    report.missingMessages ||
    report.duplicateMessages ||
    !report.latencySamples ||
    report.maxLatencyMs > 1000
  ) {
    process.exitCode = 1;
  }
}

run().catch((error) => {
  for (const socket of openSockets) socket.close();
  console.error("WebSocket benchmark failed", {
    message: error && typeof error.message === "string" ? error.message : "Unknown error",
  });
  process.exitCode = 1;
});
