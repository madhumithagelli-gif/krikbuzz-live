const prisma = require("../config/prisma");
const HttpError = require("../utils/HttpError");
const { publishPendingMatchEvents } = require("./matchEventPublisher");
const { assessChatMessage } = require("./chatModeration");

const CHAT_WINDOW_MS = 10_000;
const CHAT_MAX_MESSAGES = 5;
const CHAT_MAX_LENGTH = 500;

function messageView(message) {
  return {
    id: message.id,
    matchId: message.matchId,
    userId: message.userId,
    name: message.user.name,
    text: message.text,
    createdAt: message.createdAt,
  };
}

async function getChatHistory(client, matchId, before) {
  const match = await client.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) {
    throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
  }

  const cursor = before
    ? await client.chatMessage.findUnique({
        where: { id: before },
        select: { matchId: true, createdAt: true },
      })
    : null;
  if (before && (!cursor || cursor.matchId !== matchId)) {
    throw new HttpError(400, "INVALID_CHAT_CURSOR", "Chat cursor is invalid");
  }

  const messages = await client.chatMessage.findMany({
    where: {
      matchId,
      isRemoved: false,
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: before } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
    include: { user: { select: { id: true, name: true } } },
  });
  return messages.reverse().map(messageView);
}

async function createChatMessage({ client = prisma, matchId, userId, text }) {
  const assessment = await assessChatMessage(text);
  if (!assessment.allowed) {
    throw new HttpError(
      422,
      "CHAT_MESSAGE_REJECTED",
      "This message does not meet the chat guidelines",
    );
  }

  const created = await client.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE
    `;
    const recentCount = await tx.chatMessage.count({
      where: {
        matchId,
        userId,
        createdAt: { gte: new Date(Date.now() - CHAT_WINDOW_MS) },
      },
    });
    if (recentCount >= CHAT_MAX_MESSAGES) {
      throw new HttpError(
        429,
        "CHAT_RATE_LIMITED",
        "You can send up to five messages every ten seconds",
      );
    }

    await tx.$queryRaw`SELECT "id" FROM "Match" WHERE "id" = ${matchId} FOR UPDATE`;
    const match = await tx.match.findUnique({
      where: { id: matchId },
      select: { id: true, latestSeq: true },
    });
    if (!match) {
      throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
    }
    const message = await tx.chatMessage.create({
      data: { matchId, userId, text },
      include: { user: { select: { id: true, name: true } } },
    });
    const ordinalResult = await tx.matchEventOutbox.aggregate({
      where: { matchId, seq: match.latestSeq },
      _max: { ordinal: true },
    });
    const event = {
      type: "chat.message",
      ...messageView(message),
    };
    await tx.matchEventOutbox.create({
      data: {
        matchId,
        seq: match.latestSeq,
        ordinal: (ordinalResult._max.ordinal ?? -1) + 1,
        type: event.type,
        payload: event,
      },
    });
    return message;
  });
  await publishPendingMatchEvents(matchId, client);
  return messageView(created);
}

module.exports = {
  CHAT_MAX_LENGTH,
  CHAT_MAX_MESSAGES,
  createChatMessage,
  getChatHistory,
};
