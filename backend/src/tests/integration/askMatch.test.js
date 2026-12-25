process.env.AI_PROVIDER = "";
process.env.AI_API_KEY = "";
process.env.AI_MODEL = "";

const request = require("supertest");
const app = require("../../app");
const prisma = require("../../config/prisma");
const { createTestMatch } = require("../helpers/matchFixture");
const { simulateNextBall } = require("../../services/simulationService");

jest.setTimeout(30000);

describe("grounded Ask the Match API", () => {
  let match;

  beforeAll(async () => {
    await prisma.$connect();
    match = await createTestMatch(
      prisma,
      `phase7-ask-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    await simulateNextBall({ matchId: match.id, random: () => 0.55 });
  });

  afterAll(async () => {
    if (match) {
      await prisma.match.deleteMany({ where: { id: match.id } });
      await prisma.player.deleteMany({
        where: { team: { in: [match.teamA, match.teamB] } },
      });
    }
    await prisma.$disconnect();
  });

  it("answers a score question from persisted match data", async () => {
    const [response, persisted] = await Promise.all([
      request(app).post(`/api/matches/${match.id}/ask`).send({
        question: "What is the current score?",
      }),
      prisma.innings.findFirst({
        where: { matchId: match.id },
        orderBy: { number: "desc" },
      }),
    ]);
    expect(response.status).toBe(200);
    expect(response.body.answer).toContain(
      `${persisted.runs}/${persisted.wickets}`,
    );
  });

  it("refuses unsupported questions and validates malformed input", async () => {
    const unsupported = await request(app)
      .post(`/api/matches/${match.id}/ask`)
      .send({ question: "Predict next week's lottery numbers" });
    const invalid = await request(app)
      .post(`/api/matches/${match.id}/ask`)
      .send({ question: "" });
    expect(unsupported.body.answer).toBe(
      "I don't have enough recorded match data to answer that question.",
    );
    expect(invalid.status).toBe(400);
  });
});
