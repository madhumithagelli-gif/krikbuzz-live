const request = require("supertest");
const app = require("../../app");
const prisma = require("../../config/prisma");
const { createTestMatch } = require("../helpers/matchFixture");
const { simulateNextBall } = require("../../services/simulationService");
const {
  subscribeToMatchEvents,
} = require("../../services/matchEventPublisher");

const testPrefix = `phase3-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const matchIds = [`${testPrefix}-api`, `${testPrefix}-cycle`, `${testPrefix}-rollback`];
const matches = {};

describe("persistent T20 match API and simulation", () => {
  beforeAll(async () => {
    await prisma.$connect();
    for (const id of matchIds) {
      matches[id] = await createTestMatch(prisma, id);
    }
  });

  afterAll(async () => {
    for (const match of Object.values(matches)) {
      await prisma.match.deleteMany({ where: { id: match.id } });
      await prisma.player.deleteMany({
        where: { team: { in: [match.teamA, match.teamB] } },
      });
    }
    await prisma.$disconnect();
  });

  it("serves a public match list, detail, health, and a not-found response", async () => {
    const [health, list, detail, missing] = await Promise.all([
      request(app).get("/api/health"),
      request(app).get("/api/matches"),
      request(app).get(`/api/matches/${matches[matchIds[0]].id}`),
      request(app).get("/api/matches/phase3-unknown-match"),
    ]);

    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: "ok" });
    expect(list.status).toBe(200);
    expect(list.body.matches.some((match) => match.id === matches[matchIds[0]].id)).toBe(true);
    expect(detail.body.match.teams.map((team) => team.name)).toEqual([
      matches[matchIds[0]].teamA,
      matches[matchIds[0]].teamB,
    ]);
    expect(missing.status).toBe(404);
  });

  it("persists a scored delivery and replays it after the sequence cursor", async () => {
    const match = matches[matchIds[0]];
    const simulated = await simulateNextBall({ matchId: match.id, random: () => 0.55 });
    const replay = await request(app)
      .get(`/api/matches/${match.id}/balls`)
      .query({ since: simulated.ball.seq - 1 });
    const scorecard = await request(app).get(`/api/matches/${match.id}/scorecard`);

    expect(simulated.ball).toEqual(
      expect.objectContaining({
        matchId: match.id,
        innings: 1,
        seq: expect.any(Number),
        battingRuns: 1,
        totalRuns: 1,
        snapshot: expect.objectContaining({ runs: 1, wickets: 0 }),
      }),
    );
    expect(simulated.match.currentInnings.runs).toBe(1);
    expect(replay.status).toBe(200);
    expect(replay.body.balls.map((ball) => ball.seq)).toEqual([simulated.ball.seq]);
    expect(scorecard.body.innings[0].batsmen[0]).toEqual(
      expect.objectContaining({ runs: 1, balls: 1 }),
    );
  });

  it("rejects malformed sequence cursors", async () => {
    const response = await request(app)
      .get(`/api/matches/${matches[matchIds[0]].id}/balls`)
      .query({ since: "-1" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_SEQUENCE");
  });

  it("serializes concurrent requests and publishes ordered outbox events", async () => {
    const match = matches[matchIds[0]];
    const emitted = [];
    const unsubscribe = subscribeToMatchEvents((event) => {
      if (event.matchId === match.id) emitted.push(event);
    });
    const before = await prisma.match.findUnique({ where: { id: match.id } });

    try {
      const deliveries = await Promise.all([
        simulateNextBall({ matchId: match.id, random: () => 0 }),
        simulateNextBall({ matchId: match.id, random: () => 0 }),
      ]);
      const sequences = deliveries.map(({ ball }) => ball.seq).sort((a, b) => a - b);
      const after = await prisma.match.findUnique({ where: { id: match.id } });
      const outbox = await prisma.matchEventOutbox.findMany({
        where: { matchId: match.id, seq: { gt: before.latestSeq } },
        orderBy: [{ seq: "asc" }, { ordinal: "asc" }],
      });

      expect(sequences).toEqual([before.latestSeq + 1, before.latestSeq + 2]);
      expect(after.latestSeq).toBe(before.latestSeq + 2);
      expect(outbox.every((event) => event.publishedAt instanceof Date)).toBe(true);
      expect(emitted.map(({ seq, type }) => ({ seq, type }))).toEqual(
        outbox.map(({ seq, type }) => ({ seq, type })),
      );
      expect(emitted.some((event) => event.type === "ball")).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it("continues the persisted delivery sequence after reconnecting to PostgreSQL", async () => {
    const match = matches[matchIds[0]];
    const first = await simulateNextBall({ matchId: match.id, random: () => 0 });
    await prisma.$disconnect();
    await prisma.$connect();
    const second = await simulateNextBall({ matchId: match.id, random: () => 0 });

    expect(second.ball.seq).toBe(first.ball.seq + 1);
    expect(
      await prisma.ball.findUnique({
        where: { matchId_seq: { matchId: match.id, seq: second.ball.seq } },
      }),
    ).not.toBeNull();
  });

  it("completes both innings, persists the result, and starts the next cycle without resetting sequence", async () => {
    const match = matches[matchIds[1]];
    const wicketDelivery = () => simulateNextBall({ matchId: match.id, random: () => 0.34 });

    let lastResult;
    for (let index = 0; index < 10; index += 1) {
      lastResult = await wicketDelivery();
    }
    expect(lastResult.match.currentInnings.number).toBe(2);
    expect(lastResult.match.currentInnings.target).toBe(1);

    for (let index = 0; index < 10; index += 1) {
      lastResult = await wicketDelivery();
    }
    expect(lastResult.match.status).toBe("completed");
    expect(lastResult.match.result).toBe("Match tied");
    expect(lastResult.match.winner).toBeNull();
    expect(lastResult.match.latestSeq).toBe(20);

    const nextCycle = await simulateNextBall({ matchId: match.id, random: () => 0 });
    expect(nextCycle.ball.seq).toBe(21);
    expect(nextCycle.ball.cycleNumber).toBe(2);
    expect(nextCycle.ball.innings).toBe(1);
    expect(nextCycle.match.status).toBe("live");

    const cycles = await prisma.matchCycle.findMany({
      where: { matchId: match.id },
      orderBy: { cycleNumber: "asc" },
    });
    expect(cycles.map((cycle) => cycle.status)).toEqual(["completed", "live"]);
  });

  it("rolls back cycle, innings, ball and sequence changes when scoring fails", async () => {
    const match = matches[matchIds[2]];
    await expect(
      simulateNextBall({ matchId: match.id, random: () => 1 }),
    ).rejects.toThrow("Random source must return a number in [0, 1)");

    const [savedMatch, cycleCount, ballCount, inningsCount] = await Promise.all([
      prisma.match.findUnique({ where: { id: match.id } }),
      prisma.matchCycle.count({ where: { matchId: match.id } }),
      prisma.ball.count({ where: { matchId: match.id } }),
      prisma.innings.count({ where: { matchId: match.id } }),
    ]);
    expect(savedMatch.latestSeq).toBe(0);
    expect(savedMatch.cycleNumber).toBe(0);
    expect([cycleCount, ballCount, inningsCount]).toEqual([0, 0, 0]);
  });
});
