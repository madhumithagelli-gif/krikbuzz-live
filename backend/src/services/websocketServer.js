const { WebSocketServer, WebSocket } = require("ws");
const prisma = require("../config/prisma");
const { subscribeToMatchEvents } = require("./matchEventPublisher");
const { ballView } = require("./matchQueryService");

function parseSince(value) {
  if (value === undefined) return 0;
  if (!/^(0|[1-9]\d*)$/.test(String(value))) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function createWebSocketServer(server, options = {}) {
  const wss = new WebSocketServer({
    server,
    path: "/ws",
    perMessageDeflate: false,
    maxPayload: 16 * 1024,
  });
  const client = options.prisma || prisma;
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.isAlive === false) {
        socket.terminate();
      } else {
        socket.isAlive = false;
        socket.ping();
      }
    }
  }, options.heartbeatIntervalMs || 30000);
  heartbeat.unref();
  wss.on("close", () => clearInterval(heartbeat));

  wss.on("connection", (socket, request) => {
    const url = new URL(request.url, "http://localhost");
    const matchId = url.searchParams.get("matchId");
    const since = parseSince(url.searchParams.get("since"));

    if (!matchId) {
      socket.close(1008, "matchId is required");
      return;
    }
    if (since === null) {
      socket.close(1008, "since must be a non-negative integer");
      return;
    }

    let accepted = true;
    let replayed = false;
    let replayCursor = since;
    const bufferedLiveEvents = [];
    const seenSequences = new Set();
    const seenSequenceOrder = [];
    const maxBufferedEvents = options.maxBufferedEvents || 10000;
    socket.isAlive = true;
    socket.on("pong", () => {
      socket.isAlive = true;
    });

    const unsubscribe = subscribeToMatchEvents((event) => {
      if (event.matchId !== matchId || socket.readyState !== WebSocket.OPEN) return;
      if (replayed) {
        sendEvent(event);
      } else {
        if (bufferedLiveEvents.length >= maxBufferedEvents) {
          socket.close(1013, "Replay buffer exceeded");
          return;
        }
        bufferedLiveEvents.push(event);
      }
    });

    function sendEvent(event) {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (socket.bufferedAmount > (options.maxBufferedBytes || 1024 * 1024)) {
        socket.close(1013, "Client is too slow");
        return;
      }
      if (event.type === "ball" && event.seq !== undefined) {
        if (seenSequences.has(event.seq)) return;
        seenSequences.add(event.seq);
        seenSequenceOrder.push(event.seq);
        if (seenSequenceOrder.length > 4096) {
          seenSequences.delete(seenSequenceOrder.shift());
        }
      }
      socket.send(
        JSON.stringify(
          event.type === "ball" && !Number.isFinite(event.publishedAt)
            ? { ...event, publishedAt: Date.now() }
            : event,
        ),
      );
    }

    (async () => {
      try {
        const match = await client.match.findUnique({
          where: { id: matchId },
          select: { latestSeq: true },
        });
        if (!match) {
          socket.close(1008, "Unknown match");
          return;
        }
        const highWater = match.latestSeq;
        if (options.beforeReplayQuery) await options.beforeReplayQuery();
        if (!accepted || socket.readyState !== WebSocket.OPEN) return;
        while (replayCursor < highWater) {
          const balls = await client.ball.findMany({
            where: {
              matchId,
              seq: { gt: replayCursor, lte: highWater },
            },
            orderBy: { seq: "asc" },
            take: 500,
            include: {
              matchCycle: { select: { cycleNumber: true } },
              innings: { select: { inningsId: true, number: true } },
            },
          });
          if (!balls.length) break;
          for (const ball of balls) {
            if (ball.seq !== replayCursor + 1) {
              throw new Error("Replay sequence gap");
            }
            replayCursor = ball.seq;
            sendEvent({
              type: "ball",
              matchId,
              ...ballView(ball),
            });
          }
        }
        if (replayCursor !== highWater) {
          throw new Error("Replay did not reach its high-water mark");
        }

        replayed = true;
        socket.send(JSON.stringify({
          type: "replay_complete",
          matchId,
          cursor: replayCursor,
        }));

        bufferedLiveEvents
          .filter(
            (event) =>
              event.type !== "ball" ||
              event.seq === undefined ||
              event.seq > highWater,
          )
          .sort((left, right) =>
            (left.seq || 0) - (right.seq || 0) ||
            (left.ordinal || 0) - (right.ordinal || 0),
          )
          .forEach((event) => sendEvent(event));
        bufferedLiveEvents.length = 0;
      } catch (error) {
        console.error("WebSocket replay failed", {
          code:
            error && typeof error.code === "string"
              ? error.code
              : "WEBSOCKET_REPLAY_FAILED",
        });
        if (socket.readyState === WebSocket.OPEN) {
          socket.close(1011, "Replay failed");
        }
      }
    })();

    socket.on("error", () => {
      accepted = false;
      unsubscribe();
    });
    socket.on("close", () => {
      accepted = false;
      unsubscribe();
    });
  });

  return wss;
}

module.exports = { createWebSocketServer };
