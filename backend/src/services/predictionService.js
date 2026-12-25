const prisma = require("../config/prisma");
const HttpError = require("../utils/HttpError");
const { publishPendingMatchEvents } = require("./matchEventPublisher");
const {
  bucketForRuns,
  pointsForPrediction,
} = require("./predictionScoring");

const PREDICTION_BUCKETS = ["0-5", "6-10", "11+"];
const bucketToDb = {
  "0-5": "ZERO_TO_FIVE",
  "6-10": "SIX_TO_TEN",
  "11+": "ELEVEN_PLUS",
};
const bucketFromDb = Object.fromEntries(
  Object.entries(bucketToDb).map(([label, value]) => [value, label]),
);

function currentOver(innings) {
  return Math.floor(innings.legalBalls / 6) + 1;
}

function getPredictionWindowState(match, cycle, innings) {
  if (!cycle || !innings || match.status !== "live" || innings.isComplete) {
    return {
      status: "closed",
      isOpen: false,
      cycleId: cycle?.id || null,
      cycleNumber: cycle?.cycleNumber || null,
      innings: innings?.number || null,
      over: null,
      currentOver: null,
      lockReason: "No active innings",
    };
  }

  const battingOver = currentOver(innings);
  const targetOver =
    innings.deliveriesInOver > 0 ? battingOver + 1 : battingOver;
  const available = targetOver <= 20;

  return {
    status: available ? "open" : "closed",
    isOpen: available,
    cycleId: cycle.id,
    cycleNumber: cycle.cycleNumber,
    innings: innings.number,
    inningsId: innings.inningsId,
    over: available ? targetOver : null,
    currentOver: battingOver,
    lockReason: available ? null : "The innings has no remaining overs",
  };
}

async function getCurrentMatchState(client, matchId) {
  const match = await client.match.findUnique({ where: { id: matchId } });
  if (!match) {
    throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
  }
  const cycle = match.cycleNumber
    ? await client.matchCycle.findUnique({
        where: {
          matchId_cycleNumber: {
            matchId,
            cycleNumber: match.cycleNumber,
          },
        },
      })
    : null;
  const innings = cycle
    ? await client.innings.findFirst({
        where: { matchId, cycleId: cycle.id, isComplete: false },
        orderBy: { number: "desc" },
      })
    : null;
  return { match, cycle, innings };
}

async function getPredictionWindow(client, matchId) {
  const { match, cycle, innings } = await getCurrentMatchState(client, matchId);
  return getPredictionWindowState(match, cycle, innings);
}

function predictionView(prediction) {
  return {
    id: prediction.id,
    matchId: prediction.matchId,
    cycleId: prediction.cycleId,
    cycleNumber: prediction.cycle?.cycleNumber ?? null,
    innings: prediction.innings?.number ?? null,
    inningsId: prediction.innings?.inningsId ?? null,
    over: prediction.over,
    bucket: bucketFromDb[prediction.bucket] || prediction.bucket,
    actualRuns: prediction.actualRuns,
    actualBucket: prediction.actualBucket
      ? bucketFromDb[prediction.actualBucket] || prediction.actualBucket
      : null,
    status: prediction.status === "scored" ? "settled" : prediction.status,
    points: prediction.points,
    settledAt: prediction.settledAt,
    createdAt: prediction.createdAt,
  };
}

async function createPrediction({ matchId, userId, inningsNumber, over, bucket, client = prisma }) {
  try {
    return await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Match" WHERE "id" = ${matchId} FOR UPDATE`;
      const { match, cycle, innings } = await getCurrentMatchState(tx, matchId);
      const window = getPredictionWindowState(match, cycle, innings);

      if (
        !window.isOpen ||
        window.innings !== inningsNumber ||
        window.over !== over
      ) {
        throw new HttpError(
          409,
          "PREDICTION_WINDOW_CLOSED",
          "Predictions are only accepted for the upcoming over",
        );
      }

      const prediction = await tx.prediction.create({
        data: {
          userId,
          matchId,
          cycleId: cycle.id,
          inningsId: innings.id,
          over,
          bucket: bucketToDb[bucket],
          status: "pending",
        },
        include: {
          cycle: { select: { cycleNumber: true } },
          innings: { select: { number: true, inningsId: true } },
        },
      });
      return predictionView(prediction);
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error.code === "P2002") {
      throw new HttpError(
        409,
        "PREDICTION_ALREADY_EXISTS",
        "You have already predicted this over",
      );
    }
    throw error;
  }
}

async function lockPredictionsForOver(tx, { matchId, cycleId, inningsId, over }) {
  const result = await tx.prediction.updateMany({
    where: {
      matchId,
      cycleId,
      inningsId,
      over,
      status: "pending",
    },
    data: { status: "locked" },
  });
  return result.count;
}

async function settlePredictionsForOver(tx, { matchId, cycleId, inningsId, over }) {
  const predictions = await tx.prediction.findMany({
    where: {
      matchId,
      cycleId,
      inningsId,
      over,
      status: "locked",
    },
    select: { id: true, bucket: true },
  });
  if (predictions.length === 0) return 0;

  const totals = await tx.ball.aggregate({
    where: { matchId, matchCycleId: cycleId, inningsId, overNumber: over },
    _sum: { totalRuns: true },
  });
  const actualRuns = totals._sum.totalRuns || 0;
  const actualBucket = bucketForRuns(actualRuns);
  const settledAt = new Date();

  for (const prediction of predictions) {
    const predictedBucket = bucketFromDb[prediction.bucket];
    await tx.prediction.updateMany({
      where: { id: prediction.id, status: "locked" },
      data: {
        actualRuns,
        actualBucket: bucketToDb[actualBucket],
        points: pointsForPrediction(predictedBucket, actualBucket),
        status: "settled",
        settledAt,
      },
    });
  }
  return predictions.length;
}

async function cancelUnstartedPredictions(tx, { matchId, cycleId, inningsId }) {
  const result = await tx.prediction.updateMany({
    where: {
      matchId,
      cycleId,
      inningsId,
      status: "pending",
    },
    data: { status: "cancelled" },
  });
  return result.count;
}

async function getPredictionHistory(client, matchId, userId) {
  const match = await client.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) {
    throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
  }
  const predictions = await client.prediction.findMany({
    where: { matchId, userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
    include: {
      cycle: { select: { cycleNumber: true } },
      innings: { select: { number: true, inningsId: true } },
    },
  });
  return predictions.map(predictionView);
}

async function getLeaderboard(client, matchId) {
  const predictions = await client.prediction.findMany({
    where: { matchId, status: { in: ["settled", "scored"] } },
    select: {
      userId: true,
      bucket: true,
      actualBucket: true,
      points: true,
      user: { select: { name: true } },
    },
  });
  const byUser = new Map();
  for (const prediction of predictions) {
    let row = byUser.get(prediction.userId);
    if (!row) {
      row = {
        userId: prediction.userId,
        name: prediction.user.name,
        totalPoints: 0,
        totalSettledPredictions: 0,
        correctPredictions: 0,
      };
      byUser.set(prediction.userId, row);
    }
    row.totalPoints += prediction.points;
    row.totalSettledPredictions += 1;
    if (prediction.bucket === prediction.actualBucket) {
      row.correctPredictions += 1;
    }
  }

  return [...byUser.values()]
    .map((row) => ({
      ...row,
      accuracy: row.totalSettledPredictions
        ? (row.correctPredictions / row.totalSettledPredictions) * 100
        : 0,
    }))
    .sort(
      (left, right) =>
        right.totalPoints - left.totalPoints ||
        right.correctPredictions - left.correctPredictions ||
        left.name.localeCompare(right.name) ||
        left.userId.localeCompare(right.userId),
    )
    .map((row, index) => ({ rank: index + 1, ...row }));
}

async function recoverUnsettledPredictions(client = prisma) {
  const matchRows = await client.prediction.findMany({
    where: { status: { in: ["pending", "locked"] } },
    distinct: ["matchId"],
    select: { matchId: true },
  });

  for (const { matchId } of matchRows) {
    const settledOverKeys = [];
    await client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Match" WHERE "id" = ${matchId} FOR UPDATE`;
      const candidates = await tx.prediction.findMany({
        where: { matchId, status: { in: ["pending", "locked"] } },
        select: {
          cycleId: true,
          inningsId: true,
          over: true,
          status: true,
          cycle: { select: { status: true } },
          innings: {
            select: { isComplete: true, deliveriesInOver: true, number: true },
          },
        },
      });
      const groups = new Map();
      for (const prediction of candidates) {
        const key = `${prediction.cycleId}:${prediction.inningsId}:${prediction.over}`;
        if (!groups.has(key)) groups.set(key, { ...prediction, key });
      }

      for (const prediction of groups.values()) {
        const overWhere = {
          matchId,
          matchCycleId: prediction.cycleId,
          inningsId: prediction.inningsId,
          overNumber: prediction.over,
        };
        const [deliveryCount, legalBallCount] = await Promise.all([
          tx.ball.count({ where: overWhere }),
          tx.ball.count({ where: { ...overWhere, isLegal: true } }),
        ]);
        if (
          deliveryCount > 0 &&
          (legalBallCount >= 6 ||
            prediction.innings.isComplete ||
          prediction.cycle?.status === "completed")
        ) {
          await lockPredictionsForOver(tx, prediction);
          const count = await settlePredictionsForOver(tx, prediction);
          if (count) settledOverKeys.push(prediction);
        } else if (deliveryCount > 0) {
          await lockPredictionsForOver(tx, prediction);
        } else if (
          prediction.innings.isComplete ||
          prediction.cycle?.status === "completed"
        ) {
          await cancelUnstartedPredictions(tx, {
            matchId,
            cycleId: prediction.cycleId,
            inningsId: prediction.inningsId,
          });
        }
      }

      if (settledOverKeys.length) {
        const latest = await tx.match.findUnique({
          where: { id: matchId },
          select: { latestSeq: true },
        });
        let ordinal = await tx.matchEventOutbox.aggregate({
          where: { matchId, seq: latest.latestSeq },
          _max: { ordinal: true },
        });
        let nextOrdinal = (ordinal._max.ordinal ?? -1) + 1;
        for (const prediction of settledOverKeys) {
          const payload = {
            matchId,
            cycleId: prediction.cycleId,
            inningsId: prediction.inningsId,
            innings: prediction.innings.number,
            over: prediction.over,
          };
          await tx.matchEventOutbox.createMany({
            data: [
              {
                matchId,
                seq: latest.latestSeq,
                ordinal: nextOrdinal++,
                type: "prediction.settled",
                payload: { type: "prediction.settled", ...payload },
              },
              {
                matchId,
                seq: latest.latestSeq,
                ordinal: nextOrdinal++,
                type: "leaderboard.updated",
                payload: { type: "leaderboard.updated", matchId, cycleId: prediction.cycleId },
              },
            ],
          });
        }
      }
    });
    if (settledOverKeys.length) {
      await publishPendingMatchEvents(matchId, client);
    }
  }
}

module.exports = {
  PREDICTION_BUCKETS,
  bucketForRuns,
  cancelUnstartedPredictions,
  createPrediction,
  getCurrentMatchState,
  getLeaderboard,
  getPredictionHistory,
  getPredictionWindow,
  getPredictionWindowState,
  lockPredictionsForOver,
  pointsForPrediction,
  recoverUnsettledPredictions,
  settlePredictionsForOver,
};
