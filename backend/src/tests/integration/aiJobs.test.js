process.env.AI_PROVIDER = "";
process.env.AI_API_KEY = "";
process.env.AI_MODEL = "";

const prisma = require("../../config/prisma");
const { createTestMatch } = require("../helpers/matchFixture");
const { simulateNextBall } = require("../../services/simulationService");
const { processNextJob } = require("../../services/aiJobService");

jest.setTimeout(30000);

describe("asynchronous factual AI jobs", () => {
  let matches = [];

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    for (const match of matches) {
      await prisma.match.deleteMany({ where: { id: match.id } });
      await prisma.player.deleteMany({
        where: { team: { in: [match.teamA, match.teamB] } },
      });
    }
    await prisma.$disconnect();
  });

  it("creates separately persisted factual commentary without delaying ball simulation", async () => {
    const match = await createTestMatch(
      prisma,
      `phase7-commentary-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    matches.push(match);
    const result = await simulateNextBall({
      matchId: match.id,
      random: () => 0.55,
    });
    expect(result.ball.seq).toBe(1);

    expect(await processNextJob({ matchId: match.id })).toBe(true);
    const commentary = await prisma.commentary.findUnique({
      where: { matchId_seq: { matchId: match.id, seq: result.ball.seq } },
    });
    expect(commentary).toEqual(
      expect.objectContaining({
        source: "factual_fallback",
        text: expect.stringContaining(`${result.ball.snapshot.runs}/${result.ball.snapshot.wickets}`),
      }),
    );
    expect(
      await prisma.aiJob.findFirst({
        where: { matchId: match.id, seq: result.ball.seq, type: "commentary" },
      }),
    ).toEqual(expect.objectContaining({ status: "completed" }));
  });

  it("persists exactly three verified highlights for a completed innings", async () => {
    const match = await createTestMatch(
      prisma,
      `phase7-summary-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    matches.push(match);
    for (let index = 0; index < 10; index += 1) {
      await simulateNextBall({ matchId: match.id, random: () => 0.34 });
    }
    for (let index = 0; index < 11; index += 1) {
      await processNextJob({ matchId: match.id });
    }
    const summary = await prisma.inningsSummary.findFirst({
      where: { matchId: match.id },
    });
    expect(summary.highlights).toHaveLength(3);
    expect(summary.highlights.join(" ")).toContain("finished on");
    expect(
      await prisma.aiJob.findFirst({
        where: {
          matchId: match.id,
          type: "innings_summary",
        },
      }),
    ).toEqual(expect.objectContaining({ status: "completed" }));
  });
});
