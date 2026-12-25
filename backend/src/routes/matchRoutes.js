const express = require("express");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const prisma = require("../config/prisma");
const authenticate = require("../middleware/authenticate");
const authorizeRoles = require("../middleware/authorizeRoles");
const HttpError = require("../utils/HttpError");
const {
  getBallsSince,
  getMatchSummary,
  getScorecard,
} = require("../services/matchQueryService");
const { simulateNextBall } = require("../services/simulationService");
const {
  createPrediction,
  getCurrentMatchState,
  getLeaderboard,
  getPredictionHistory,
  getPredictionWindow,
} = require("../services/predictionService");
const {
  CHAT_MAX_LENGTH,
  createChatMessage,
  getChatHistory,
} = require("../services/chatService");
const { askMatch } = require("../services/askMatchService");
const { getProviderAvailability } = require("../services/aiProvider");

const router = express.Router();
const predictionSchema = z
  .object({
    innings: z.number().int().min(1).max(2),
    over: z.number().int().min(1).max(20),
    bucket: z.enum(["0-5", "6-10", "11+"]),
  })
  .strict();
const chatSchema = z
  .object({
    text: z.string().trim().min(1).max(CHAT_MAX_LENGTH),
  })
  .strict();
const askSchema = z
  .object({
    question: z.string().trim().min(1).max(300),
  })
  .strict();
const askRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    error: {
      code: "AI_RATE_LIMITED",
      message: "Please wait before asking another question",
    },
  },
});

function parseSince(value) {
  if (value === undefined) return 0;
  if (
    typeof value !== "string" ||
    !/^(0|[1-9]\d*)$/.test(value) ||
    !Number.isSafeInteger(Number(value))
  ) {
    throw new HttpError(400, "INVALID_SEQUENCE", "since must be a non-negative integer");
  }
  return Number(value);
}

router.get("/", async (req, res) => {
  const matches = await prisma.match.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
  res.json({
    matches: await Promise.all(
      matches.map((match) => getMatchSummary(prisma, match)),
    ),
  });
});

router.get("/:id/balls", async (req, res) => {
  const since = parseSince(req.query.since);
  const match = await prisma.match.findUnique({
    where: { id: req.params.id },
    select: { id: true },
  });
  if (!match) {
    throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
  }
  res.json({
    matchId: match.id,
    since,
    balls: await getBallsSince(prisma, match.id, since),
  });
});

router.get("/:id/scorecard", async (req, res) => {
  const match = await prisma.match.findUnique({ where: { id: req.params.id } });
  if (!match) {
    throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
  }
  res.json(await getScorecard(prisma, match));
});

router.get("/:id/commentary", async (req, res) => {
  const since = parseSince(req.query.since);
  const match = await prisma.match.findUnique({
    where: { id: req.params.id },
    select: { id: true },
  });
  if (!match) {
    throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
  }
  const commentary = await prisma.commentary.findMany({
    where: { matchId: match.id, seq: { gt: since } },
    orderBy: { seq: "desc" },
    take: 50,
    select: { id: true, seq: true, inningsId: true, text: true, source: true, createdAt: true },
  });
  res.json({ commentary: commentary.reverse() });
});

router.get("/:id/summaries", async (req, res) => {
  const match = await prisma.match.findUnique({
    where: { id: req.params.id },
    select: { id: true },
  });
  if (!match) {
    throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
  }
  const summaries = await prisma.inningsSummary.findMany({
    where: { matchId: req.params.id },
    orderBy: { createdAt: "desc" },
    take: 4,
    include: { innings: { select: { number: true, battingTeam: true } } },
  });
  res.json({
    summaries: summaries.map((summary) => ({
      innings: summary.innings.number,
      battingTeam: summary.innings.battingTeam,
      highlights: summary.highlights || summary.summary.split("\n"),
      createdAt: summary.createdAt,
    })),
  });
});

router.get("/:id/ask/status", async (req, res) => {
  const match = await prisma.match.findUnique({
    where: { id: req.params.id },
    select: { id: true },
  });
  if (!match) {
    throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
  }
  res.json({ ai: getProviderAvailability() });
});

router.get("/:id/predictions/window", async (req, res) => {
  res.json({ window: await getPredictionWindow(prisma, req.params.id) });
});

router.get("/:id/predictions/mine", authenticate, async (req, res) => {
  const predictions = await getPredictionHistory(
    prisma,
    req.params.id,
    req.user.id,
  );
  res.json({ predictions });
});

router.post("/:id/predictions", authenticate, async (req, res) => {
  const parsed = predictionSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message || "Invalid prediction",
    );
  }
  const prediction = await createPrediction({
    matchId: req.params.id,
    userId: req.user.id,
    inningsNumber: parsed.data.innings,
    over: parsed.data.over,
    bucket: parsed.data.bucket,
  });
  res.status(201).json({ prediction });
});

router.get("/:id/leaderboard/me", authenticate, async (req, res) => {
  const state = await getCurrentMatchState(prisma, req.params.id);
  const leaderboard = await getLeaderboard(prisma, req.params.id);
  res.json({
    currentCycleId: state.cycle?.id || null,
    currentUser: leaderboard.find((entry) => entry.userId === req.user.id) || null,
  });
});

router.get("/:id/leaderboard", async (req, res) => {
  const state = await getCurrentMatchState(prisma, req.params.id);
  res.json({
    scope: "all_cycles_for_match",
    currentCycleId: state.cycle?.id || null,
    leaderboard: await getLeaderboard(prisma, req.params.id),
  });
});

router.get("/:id/chat", async (req, res) => {
  const before = req.query.before;
  if (before !== undefined && typeof before !== "string") {
    throw new HttpError(400, "INVALID_CHAT_CURSOR", "Chat cursor is invalid");
  }
  res.json({
    messages: await getChatHistory(prisma, req.params.id, before),
  });
});

router.post("/:id/chat", authenticate, async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message || "Invalid chat message",
    );
  }
  const message = await createChatMessage({
    matchId: req.params.id,
    userId: req.user.id,
    text: parsed.data.text,
  });
  res.status(201).json({ message });
});

router.post("/:id/ask", askRateLimit, async (req, res) => {
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message || "Invalid question",
    );
  }
  const answer = await askMatch(prisma, req.params.id, parsed.data.question);
  res.json({ answer });
});

router.get("/:id", async (req, res) => {
  const match = await prisma.match.findUnique({ where: { id: req.params.id } });
  if (!match) {
    throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
  }
  res.json({ match: await getMatchSummary(prisma, match) });
});

router.post(
  "/:id/simulate",
  authenticate,
  authorizeRoles("admin"),
  async (req, res) => {
    res.status(200).json(await simulateNextBall({ matchId: req.params.id }));
  },
);

module.exports = router;
