const { EventEmitter } = require("node:events");
const prisma = require("../config/prisma");

const events = new EventEmitter();
const queues = new Map();

function subscribeToMatchEvents(listener) {
  events.on("match-event", listener);
  return () => events.off("match-event", listener);
}

async function drainMatchEvents(client, matchId) {
  while (true) {
    const published = await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Match" WHERE "id" = ${matchId} FOR UPDATE`;

      const pending = await tx.matchEventOutbox.findMany({
        where: { matchId, publishedAt: null },
        orderBy: [{ seq: "asc" }, { ordinal: "asc" }],
        take: 100,
      });
      if (pending.length === 0) {
        return false;
      }

      for (const event of pending) {
        events.emit("match-event", event.payload);
        await tx.matchEventOutbox.update({
          where: { id: event.id },
          data: { publishedAt: new Date() },
        });
      }
      return true;
    });

    if (!published) {
      return;
    }
  }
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

module.exports = { publishPendingMatchEvents, subscribeToMatchEvents };
