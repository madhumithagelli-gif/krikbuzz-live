const express = require("express");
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

const router = express.Router();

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
