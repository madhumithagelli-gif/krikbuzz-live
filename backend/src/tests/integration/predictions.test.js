const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const app = require("../../app");
const prisma = require("../../config/prisma");
const { validateEnv } = require("../../config/env");
const { createTestMatch } = require("../helpers/matchFixture");
const { simulateNextBall } = require("../../services/simulationService");
const { recoverUnsettledPredictions } = require("../../services/predictionService");
const { subscribeToMatchEvents } = require("../../services/matchEventPublisher");

const testPrefix = `phase5-predictions-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const match = { id: `${testPrefix}-match` };
const userEmail = `${testPrefix}@example.test`;
let user;
let token;

function authHeader() {
  return { Authorization: `Bearer ${token}` };
}

async function createActiveInnings(matchDetails, cycleNumber, firstSeq) {
  const cycle = await prisma.matchCycle.create({
    data: {
      matchId: matchDetails.id,
      cycleNumber,
      firstSeq,
    },
  });
  await prisma.match.update({
    where: { id: matchDetails.id },
    data: { cycleNumber },
  });
  const [batters, bowler] = await Promise.all([
    prisma.player.findMany({
      where: { team: matchDetails.teamA },
      orderBy: { battingOrder: "asc" },
      take: 2,
    }),
    prisma.player.findFirst({
      where: { team: matchDetails.teamB, role: "all_rounder" },
      orderBy: { battingOrder: "asc" },
    }),
  ]);
  const innings = await prisma.innings.create({
    data: {
      inningsId: `${matchDetails.id}-cycle-${cycleNumber}-innings-1`,
      matchId: matchDetails.id,
      cycleId: cycle.id,
      battingTeam: matchDetails.teamA,
      bowlingTeam: matchDetails.teamB,
      number: 1,
      strikerId: batters[0].id,
      nonStrikerId: batters[1].id,
      currentBowlerId: bowler.id,
    },
  });
  return { cycle, innings };
}

describe("persistent prediction API and settlement", () => {
  beforeAll(async () => {
    await prisma.$connect();
    Object.assign(match, await createTestMatch(prisma, match.id));
    user = await prisma.user.create({
      data: {
        email: userEmail,
        name: "Prediction Fan",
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
    await prisma.match.deleteMany({ where: { id: match.id } });
    await prisma.player.deleteMany({
      where: { team: { in: [match.teamA, match.teamB] } },
    });
    if (user) await prisma.user.deleteMany({ where: { id: user.id } });
    await prisma.$disconnect();
  });

  it("serializes concurrent submissions and settles a prediction once the over completes", async () => {
    for (let ball = 0; ball < 6; ball += 1) {
      await simulateNextBall({ matchId: match.id, random: () => 0 });
    }

    const windowResponse = await request(app).get(
      `/api/matches/${match.id}/predictions/window`,
    );
    expect(windowResponse.body.window).toEqual(
      expect.objectContaining({
        isOpen: true,
        cycleNumber: 1,
        innings: 1,
        over: 2,
      }),
    );

    const payload = { innings: 1, over: 2, bucket: "6-10" };
    const submissions = await Promise.all([
      request(app).post(`/api/matches/${match.id}/predictions`).set(authHeader()).send(payload),
      request(app).post(`/api/matches/${match.id}/predictions`).set(authHeader()).send(payload),
    ]);
    expect(submissions.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(submissions.find((response) => response.status === 201).body.prediction).not.toHaveProperty("user");

    const events = [];
    const unsubscribe = subscribeToMatchEvents((event) => {
      if (event.matchId === match.id) events.push(event);
    });
    try {
      for (let ball = 0; ball < 6; ball += 1) {
        await simulateNextBall({ matchId: match.id, random: () => 0.55 });
      }
    } finally {
      unsubscribe();
    }

    const history = await request(app)
      .get(`/api/matches/${match.id}/predictions/mine`)
      .set(authHeader());
    expect(history.status).toBe(200);
    expect(history.body.predictions).toHaveLength(1);
    expect(history.body.predictions[0]).toEqual(
      expect.objectContaining({
        over: 2,
        status: "settled",
        actualRuns: 6,
        actualBucket: "6-10",
        points: 10,
      }),
    );
    expect(JSON.stringify(history.body)).not.toContain(userEmail);

    const leaderboard = await request(app).get(`/api/matches/${match.id}/leaderboard`);
    expect(leaderboard.body.leaderboard[0]).toEqual(
      expect.objectContaining({
        rank: 1,
        userId: user.id,
        name: "Prediction Fan",
        totalPoints: 10,
        correctPredictions: 1,
      }),
    );
    expect(JSON.stringify(leaderboard.body)).not.toContain(userEmail);
    expect(events.map(({ type }) => type)).toEqual(
      expect.arrayContaining([
        "prediction.window.locked",
        "prediction.settled",
        "leaderboard.updated",
      ]),
    );

    const predictionId = history.body.predictions[0].id;
    await prisma.prediction.update({
      where: { id: predictionId },
      data: {
        status: "locked",
        actualRuns: null,
        actualBucket: null,
        points: 0,
        settledAt: null,
      },
    });
    await recoverUnsettledPredictions();
    const repaired = await prisma.prediction.findUnique({ where: { id: predictionId } });
    expect(repaired).toEqual(
      expect.objectContaining({
        status: "settled",
        actualRuns: 6,
        points: 10,
      }),
    );

    const outboxCount = await prisma.matchEventOutbox.count({
      where: { matchId: match.id },
    });
    await recoverUnsettledPredictions();
    expect(
      await prisma.matchEventOutbox.count({ where: { matchId: match.id } }),
    ).toBe(outboxCount);

    const currentMatch = await prisma.match.findUnique({
      where: { id: match.id },
      select: { latestSeq: true },
    });
    const secondCycle = await createActiveInnings(
      match,
      2,
      currentMatch.latestSeq + 1,
    );
    const nextCyclePrediction = await request(app)
      .post(`/api/matches/${match.id}/predictions`)
      .set(authHeader())
      .send({ innings: 1, over: 1, bucket: "0-5" });
    expect(nextCyclePrediction.status).toBe(201);
    expect(nextCyclePrediction.body.prediction.cycleId).toBe(secondCycle.cycle.id);
    expect(nextCyclePrediction.body.prediction.cycleId).not.toBe(
      history.body.predictions[0].cycleId,
    );
  });

  it.each([
    ["wide", 0.92],
    ["noball", 0.96],
  ])("locks a prediction on the first %s delivery", async (extraType, random) => {
    const illegalBallMatch = await createTestMatch(
      prisma,
      `${testPrefix}-${extraType}`,
    );
    try {
      await createActiveInnings(illegalBallMatch, 1, 1);
      const submission = await request(app)
        .post(`/api/matches/${illegalBallMatch.id}/predictions`)
        .set(authHeader())
        .send({ innings: 1, over: 1, bucket: "0-5" });
      expect(submission.status).toBe(201);

      const illegalDelivery = await simulateNextBall({
        matchId: illegalBallMatch.id,
        random: () => random,
      });
      expect(illegalDelivery.ball.extraType).toBe(extraType);
      const saved = await prisma.prediction.findUnique({
        where: { id: submission.body.prediction.id },
      });
      expect(saved.status).toBe("locked");
    } finally {
      await prisma.match.deleteMany({ where: { id: illegalBallMatch.id } });
      await prisma.player.deleteMany({
        where: {
          team: { in: [illegalBallMatch.teamA, illegalBallMatch.teamB] },
        },
      });
    }
  });

  it("settles a partially completed over and cancels predictions for unstarted overs", async () => {
    const partialMatch = await createTestMatch(prisma, `${testPrefix}-partial`);
    try {
      for (let ball = 0; ball < 6; ball += 1) {
        await simulateNextBall({ matchId: partialMatch.id, random: () => 0.34 });
      }
      const overTwo = await request(app)
        .post(`/api/matches/${partialMatch.id}/predictions`)
        .set(authHeader())
        .send({ innings: 1, over: 2, bucket: "0-5" });
      expect(overTwo.status).toBe(201);

      await simulateNextBall({ matchId: partialMatch.id, random: () => 0.34 });
      const overThree = await request(app)
        .post(`/api/matches/${partialMatch.id}/predictions`)
        .set(authHeader())
        .send({ innings: 1, over: 3, bucket: "11+" });
      expect(overThree.status).toBe(201);

      const events = [];
      const unsubscribe = subscribeToMatchEvents((event) => {
        if (event.matchId === partialMatch.id) events.push(event);
      });
      try {
        for (let wicket = 0; wicket < 3; wicket += 1) {
          await simulateNextBall({ matchId: partialMatch.id, random: () => 0.34 });
        }
      } finally {
        unsubscribe();
      }

      const [settled, cancelled] = await Promise.all([
        prisma.prediction.findUnique({
          where: { id: overTwo.body.prediction.id },
        }),
        prisma.prediction.findUnique({
          where: { id: overThree.body.prediction.id },
        }),
      ]);
      expect(settled).toEqual(
        expect.objectContaining({
          status: "settled",
          actualRuns: 0,
          points: 10,
        }),
      );
      expect(cancelled.status).toBe("cancelled");
      expect(events.map(({ type }) => type)).toContain("prediction.cancelled");
    } finally {
      await prisma.match.deleteMany({ where: { id: partialMatch.id } });
      await prisma.player.deleteMany({
        where: { team: { in: [partialMatch.teamA, partialMatch.teamB] } },
      });
    }
  });

  it("validates prediction requests and requires authentication", async () => {
    const unauthenticated = await request(app)
      .post(`/api/matches/${match.id}/predictions`)
      .send({ innings: 1, over: 2, bucket: "6-10" });
    expect(unauthenticated.status).toBe(401);

    const invalid = await request(app)
      .post(`/api/matches/${match.id}/predictions`)
      .set(authHeader())
      .send({ innings: 3, over: 21, bucket: "unbounded" });
    expect(invalid.status).toBe(400);
  });
});
