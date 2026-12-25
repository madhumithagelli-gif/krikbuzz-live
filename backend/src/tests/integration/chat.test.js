process.env.AI_PROVIDER = "";
process.env.AI_API_KEY = "";
process.env.AI_MODEL = "";

const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const app = require("../../app");
const prisma = require("../../config/prisma");
const { validateEnv } = require("../../config/env");
const { createTestMatch } = require("../helpers/matchFixture");
const { subscribeToMatchEvents } = require("../../services/matchEventPublisher");

jest.setTimeout(30000);

const testPrefix = `phase6-chat-${Date.now()}-${Math.random().toString(36).slice(2)}`;
let match;
let user;
let token;

describe("persistent moderated match chat", () => {
  beforeAll(async () => {
    await prisma.$connect();
    match = await createTestMatch(prisma, `${testPrefix}-main`);
    user = await prisma.user.create({
      data: {
        email: `${testPrefix}@example.test`,
        name: "Chat Fan",
        passwordHash: await bcrypt.hash("StrongPassword123!", 4),
      },
    });
    token = jwt.sign({}, validateEnv().JWT_SECRET, {
      algorithm: "HS256",
      subject: user.id,
      expiresIn: "1h",
      issuer: "krikbuzz-live",
      audience: "krikbuzz-live-client",
    });
  });

  afterAll(async () => {
    if (match) {
      await prisma.match.deleteMany({ where: { id: match.id } });
      await prisma.player.deleteMany({
        where: { team: { in: [match.teamA, match.teamB] } },
      });
    }
    if (user) await prisma.user.deleteMany({ where: { id: user.id } });
    await prisma.$disconnect();
  });

  it("persists and broadcasts safe messages without exposing private user fields", async () => {
    const events = [];
    const unsubscribe = subscribeToMatchEvents((event) => {
      if (event.matchId === match.id) events.push(event);
    });
    try {
      const response = await request(app)
        .post(`/api/matches/${match.id}/chat`)
        .set("Authorization", `Bearer ${token}`)
        .send({ text: "Great over, what a match!" });
      expect(response.status).toBe(201);
      expect(response.body.message).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          userId: user.id,
          name: "Chat Fan",
          text: "Great over, what a match!",
          createdAt: expect.any(String),
        }),
      );
      expect(response.body.message).not.toHaveProperty("email");

      const history = await request(app).get(`/api/matches/${match.id}/chat`);
      expect(history.body.messages).toEqual([response.body.message]);
      expect(events).toEqual([
        expect.objectContaining({
          type: "chat.message",
          id: response.body.message.id,
          text: response.body.message.text,
        }),
      ]);
    } finally {
      unsubscribe();
    }
  });

  it("rejects abusive messages before persistence", async () => {
    const response = await request(app)
      .post(`/api/matches/${match.id}/chat`)
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "I will hurt you" });
    expect(response.status).toBe(422);
    expect(
      await prisma.chatMessage.count({
        where: { matchId: match.id, text: "I will hurt you" },
      }),
    ).toBe(0);
  });

  it("enforces five messages per ten seconds under concurrent submissions", async () => {
    const burstMatch = await createTestMatch(prisma, `${testPrefix}-burst`);
    try {
      const responses = await Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          request(app)
            .post(`/api/matches/${burstMatch.id}/chat`)
            .set("Authorization", `Bearer ${token}`)
            .send({ text: `Message ${index}` }),
        ),
      );
      expect(responses.map((response) => response.status).sort()).toEqual([
        201, 201, 201, 201, 201, 429, 429, 429,
      ]);
      expect(
        await prisma.chatMessage.count({ where: { matchId: burstMatch.id } }),
      ).toBe(5);
    } finally {
      await prisma.match.deleteMany({ where: { id: burstMatch.id } });
      await prisma.player.deleteMany({
        where: { team: { in: [burstMatch.teamA, burstMatch.teamB] } },
      });
    }
  });
});
