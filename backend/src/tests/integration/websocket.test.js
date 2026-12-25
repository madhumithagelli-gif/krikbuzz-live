const http = require("node:http");
const WebSocket = require("ws");
const prisma = require("../../config/prisma");
const { createWebSocketServer } = require("../../services/websocketServer");
const { simulateNextBall } = require("../../services/simulationService");
const { createTestMatch } = require("../helpers/matchFixture");

describe("native WebSocket replay and broadcast", () => {
  let server;
  let wss;
  let match;
  let beforeReplayQuery = async () => {};

  beforeAll(async () => {
    await prisma.$connect();
    const id = `phase4-ws-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    match = await createTestMatch(prisma, id);
    server = http.createServer((_request, response) => {
      response.writeHead(404).end();
    });
    wss = createWebSocketServer(server, {
      prisma,
      beforeReplayQuery: () => beforeReplayQuery(),
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  });

  afterAll(async () => {
    for (const socket of wss ? wss.clients : []) {
      socket.terminate();
    }
    if (wss) {
      await new Promise((resolve) => wss.close(resolve));
    }
    await new Promise((resolve) => server.close(resolve));
    await prisma.match.delete({ where: { id: match.id } });
    await prisma.player.deleteMany({
      where: { team: { in: [match.teamA, match.teamB] } },
    });
    await prisma.$disconnect();
  });

  function address() {
    const port = server.address().port;
    return `ws://127.0.0.1:${port}/ws?matchId=${encodeURIComponent(match.id)}`;
  }

  function connect(since = 0) {
    const socket = new WebSocket(`${address()}&since=${since}`);
    return socket;
  }

  function waitForMessage(socket, predicate, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off("message", onMessage);
        reject(new Error("Timed out waiting for WebSocket message"));
      }, timeoutMs);
      function onMessage(_data, data) {
        const raw = data || _data;
        let message;
        try {
          message = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (predicate(message)) {
          clearTimeout(timer);
          socket.off("message", onMessage);
          resolve(message);
        }
      }
      socket.on("message", onMessage);
    });
  }

  it("broadcasts ordered deliveries to 50 clients", async () => {
    const sockets = Array.from({ length: 50 }, () => connect());
    await Promise.all(sockets.map((socket) =>
      new Promise((resolve, reject) => {
        socket.once("open", resolve);
        socket.once("error", reject);
      }),
    ));

    await Promise.all(sockets.map((socket) =>
      waitForMessage(socket, (message) => message.type === "replay_complete"),
    ));

    const before = await prisma.match.findUnique({ where: { id: match.id } });
    const received = sockets.map((socket) =>
      waitForMessage(socket, (message) =>
        message.type === "ball" && message.seq === before.latestSeq + 1,
      ),
    );
    await simulateNextBall({
      matchId: match.id,
      random: () => 0,
    });
    await Promise.all(received);

    for (const socket of sockets) socket.close();
  }, 30000);

  it("replays reconnect history without missing or duplicating sequences", async () => {
    const first = await simulateNextBall({
      matchId: match.id,
      random: () => 0.55,
    });
    const firstCursor = first.ball.seq - 1;

    const socket = connect(firstCursor);
    await new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    const replay = await new Promise((resolve, reject) => {
      const deliveries = [];
      const timer = setTimeout(() => reject(new Error("Reconnect replay timed out")), 5000);
      socket.on("message", (data) => {
        const message = JSON.parse(data.toString());
        if (message.type === "ball") deliveries.push(message.seq);
        if (message.type === "replay_complete") {
          clearTimeout(timer);
          resolve(deliveries);
        }
      });
    });

    expect(replay).toContain(first.ball.seq);
    expect([...new Set(replay)].length).toBe(replay.length);
    socket.close();

    const second = await simulateNextBall({
      matchId: match.id,
      random: () => 0,
    });
    const reconnected = connect(first.ball.seq);
    await new Promise((resolve, reject) => {
      reconnected.once("open", resolve);
      reconnected.once("error", reject);
    });
    const reconnectedReplay = await new Promise((resolve, reject) => {
      const deliveries = [];
      const timer = setTimeout(() => reject(new Error("Reconnect replay timed out")), 5000);
      reconnected.on("message", (data) => {
        const message = JSON.parse(data.toString());
        if (message.type === "ball") deliveries.push(message.seq);
        if (message.type === "replay_complete") {
          clearTimeout(timer);
          resolve(deliveries);
        }
      });
    });
    expect(reconnectedReplay).toContain(second.ball.seq);
    expect([...new Set(reconnectedReplay)].length).toBe(reconnectedReplay.length);
    reconnected.close();
  }, 15000);

  it("buffers a delivery committed after replay high-water selection", async () => {
    let releaseReplay;
    let notifyReplayStarted;
    const replayStarted = new Promise((resolve) => {
      notifyReplayStarted = resolve;
    });
    beforeReplayQuery = () =>
      new Promise((resolve) => {
        releaseReplay = resolve;
        notifyReplayStarted();
      });
    const socket = connect(await prisma.match.findUnique({
      where: { id: match.id },
      select: { latestSeq: true },
    }).then(({ latestSeq }) => latestSeq));
    await new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    await replayStarted;
    const simulated = await simulateNextBall({
      matchId: match.id,
      random: () => 0.55,
    });
    const received = [];
    const deliveryPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Buffered delivery timed out")), 5000);
      const onMessage = (data) => {
        const event = JSON.parse(data.toString());
        if (event.type === "ball") received.push(event.seq);
        if (event.type === "ball" && event.seq === simulated.ball.seq) {
          clearTimeout(timer);
          socket.off("message", onMessage);
          resolve();
        }
      };
      socket.on("message", onMessage);
    });
    releaseReplay();
    try {
      await deliveryPromise;
    } finally {
      beforeReplayQuery = async () => {};
    }
    expect(received.filter((sequence) => sequence === simulated.ball.seq)).toHaveLength(1);
    socket.close();
  }, 15000);
});
