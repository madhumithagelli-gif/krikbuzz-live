const { EventEmitter } = require("node:events");
const prisma = require("../config/prisma");

const events = new EventEmitter();
const queues = new Map();

function subscribeToMatchEvents(listener) {
  events.setMaxListeners(Math.max(100, events.getMaxListeners()));
  events.on("match-event", listener);
  return () => events.off("match-event", listener);
}

async function drainMatchEvents(client, matchId) {
  while (true) {
    const pendingEvents = await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Match" WHERE "id" = ${matchId} FOR UPDATE`;

      const pending = await tx.matchEventOutbox.findMany({
        where: { matchId, publishedAt: null },
        orderBy: [{ seq: "asc" }, { ordinal: "asc" }],
        take: 100,
      });
      if (pending.length === 0) {
        return [];
      }

      for (const event of pending) {
        await tx.matchEventOutbox.update({
          where: { id: event.id },
          data: { publishedAt: new Date() },
        });
      }
      return pending.map((event) => event.payload);
    });

    if (pendingEvents.length === 0) {
      return;
    }
    for (const event of pendingEvents) {
      events.emit("match-event", {
        ...event,
        ...(event.type === "ball" ? { publishedAt: Date.now() } : {}),
      });
    }
  }
}

function broadcastMatchEvent(event) {
  events.emit("match-event", event);
}

async function publishPendingMatchEvents(matchId, client = prisma) {
  const previous = queues.get(matchId) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  queues.set(matchId, current);
  await previous;

  try {
    await drainMatchEvents(client, matchId);
  } finally {
    release();
    if (queues.get(matchId) === current) {
      queues.delete(matchId);
    }
  }
}

module.exports = {
  broadcastMatchEvent,
  publishPendingMatchEvents,
  subscribeToMatchEvents,
};
