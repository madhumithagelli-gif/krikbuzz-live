const prisma = require("../config/prisma");
const HttpError = require("../utils/HttpError");
const {
  applyDelivery,
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  generateDelivery,
} = require("./scoringEngine");
const { ballView, getMatchSummary } = require("./matchQueryService");
const { publishPendingMatchEvents } = require("./matchEventPublisher");
const {
  cancelUnstartedPredictions,
  lockPredictionsForOver,
  settlePredictionsForOver,
} = require("./predictionService");
const { fallbackCommentary } = require("./aiJobService");

const BOWLING_ROLES = new Set(["bowler", "all_rounder"]);
const MAX_PENDING_COMMENTARY_JOBS = 500;

async function getRoster(client, team) {
  const roster = await client.player.findMany({
    where: { team },
    orderBy: [{ battingOrder: "asc" }, { createdAt: "asc" }],
  });
  if (roster.length < 11) {
    throw new HttpError(
      503,
      "MATCH_ROSTER_INCOMPLETE",
      `The ${team} match roster is not ready for simulation`,
    );
  }
  return roster.slice(0, 11);
}

function getBowlers(roster, team) {
  const bowlers = roster.filter((player) => BOWLING_ROLES.has(player.role));
  if (bowlers.length < 5) {
    throw new HttpError(
      503,
      "MATCH_BOWLERS_INCOMPLETE",
      `The ${team} roster needs at least five bowling players`,
    );
  }
  return bowlers;
}

function selectBowler(roster, overNumber) {
  const bowlers = getBowlers(roster, roster[0].team);
  return bowlers[(overNumber - 1) % bowlers.length];
}

async function createInnings(
  client,
  { matchId, cycleId, cycleNumber, number, battingTeam, bowlingTeam, target },
) {
  const [battingRoster, bowlingRoster] = await Promise.all([
    getRoster(client, battingTeam),
    getRoster(client, bowlingTeam),
  ]);
  const initialBowler = selectBowler(bowlingRoster, 1);
  return client.innings.create({
    data: {
      inningsId: `${matchId}-cycle-${cycleNumber}-innings-${number}`,
      matchId,
      cycleId,
      battingTeam,
      bowlingTeam,
      number,
      target,
      strikerId: battingRoster[0].id,
      nonStrikerId: battingRoster[1].id,
      currentBowlerId: initialBowler.id,
    },
  });
}

function serializeState(innings) {
  return {
    runs: innings.runs,
    wickets: innings.wickets,
    legalBalls: innings.legalBalls,
    extras: innings.extras,
    deliveriesInOver: innings.deliveriesInOver,
    nextBatterIndex: innings.nextBatterIndex,
    strikerId: innings.strikerId,
    nonStrikerId: innings.nonStrikerId,
    bowlerId: innings.currentBowlerId,
    target: innings.target,
    isComplete: innings.isComplete,
  };
}

function getResult(innings, firstInnings) {
  if (innings.runs >= innings.target) {
    const wicketsRemaining = 10 - innings.wickets;
    return {
      winner: innings.battingTeam,
      result: `${innings.battingTeam} won by ${wicketsRemaining} wickets`,
    };
  }
  if (innings.runs === firstInnings.runs) {
    return { winner: null, result: "Match tied" };
  }
  return {
    winner: innings.bowlingTeam,
    result: `${innings.bowlingTeam} won by ${firstInnings.runs - innings.runs} runs`,
  };
}

async function simulateNextBall(
  { matchId = "demo", random = Math.random, client = prisma } = {},
) {
  const result = await client.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Match" WHERE "id" = ${matchId} FOR UPDATE`;
      let match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) {
        throw new HttpError(404, "MATCH_NOT_FOUND", "Match not found");
      }

      const seq = match.latestSeq + 1;
      const pendingEvents = [];
      let cycle = match.cycleNumber
        ? await tx.matchCycle.findUnique({
            where: {
              matchId_cycleNumber: {
                matchId,
                cycleNumber: match.cycleNumber,
              },
            },
          })
        : null;

      if (!cycle || cycle.status === "completed") {
        const cycleNumber = match.cycleNumber + 1;
        cycle = await tx.matchCycle.create({
          data: {
            matchId,
            cycleNumber,
            firstSeq: seq,
          },
        });
        match = await tx.match.update({
          where: { id: matchId },
          data: { cycleNumber, status: "live" },
        });
        pendingEvents.push({
          type: "match_cycle_started",
          payload: {
            type: "match_cycle_started",
            matchId,
            cycleId: cycle.id,
            cycleNumber,
            seq,
            battingTeam: match.teamA,
            bowlingTeam: match.teamB,
          },
        });
        await createInnings(tx, {
          matchId,
          cycleId: cycle.id,
          cycleNumber,
          number: 1,
          battingTeam: match.teamA,
          bowlingTeam: match.teamB,
          target: null,
        });
      }

      let innings = await tx.innings.findFirst({
        where: { matchId, cycleId: cycle.id, isComplete: false },
        orderBy: { number: "desc" },
      });
      if (!innings) {
        throw new HttpError(
          409,
          "MATCH_STATE_INCONSISTENT",
          "Match has no active innings",
        );
      }

      const battingRoster = await getRoster(tx, innings.battingTeam);
      const bowlingRoster = await getRoster(tx, innings.bowlingTeam);
      const state = serializeState(innings);
      const generated = generateDelivery(random);
      const nextBatterId =
        generated.wicketKind && state.wickets < 9
          ? battingRoster[state.nextBatterIndex]?.id
          : undefined;
      const scored = applyDelivery(
        state,
        {
          ...generated,
          ...(generated.wicketKind
            ? { wicketPlayerId: state.strikerId }
            : {}),
        },
        { nextBatterId },
      );

      const overNumber = Math.floor(innings.legalBalls / 6) + 1;
      const deliveryNumber = innings.deliveriesInOver + 1;
      const striker = battingRoster.find(
        (player) => player.id === innings.strikerId,
      );
      const bowler = bowlingRoster.find(
        (player) => player.id === innings.currentBowlerId,
      );
      const dismissed = scored.delivery.wicketPlayerId
        ? battingRoster.find(
            (player) => player.id === scored.delivery.wicketPlayerId,
          )
        : null;
      if (!striker || !bowler || scored.delivery.wicket && !dismissed) {
        throw new HttpError(
          409,
          "MATCH_LINEUP_INCONSISTENT",
          "Match lineup is incomplete",
        );
      }

      let nextState = scored.state;
      if (
        scored.overComplete &&
        !scored.inningsComplete
      ) {
        const nextOverNumber = overNumber + 1;
        nextState = {
          ...nextState,
          bowlerId: selectBowler(bowlingRoster, nextOverNumber).id,
        };
      }

      const snapshot = {
        cycleNumber: cycle.cycleNumber,
        innings: innings.number,
        battingTeam: innings.battingTeam,
        runs: nextState.runs,
        wickets: nextState.wickets,
        legalBalls: nextState.legalBalls,
        overs: formatOvers(nextState.legalBalls),
        runRate: calculateRunRate(nextState.runs, nextState.legalBalls),
        target: innings.target,
        requiredRunRate:
          innings.target === null || nextState.isComplete
            ? null
            : calculateRequiredRunRate(
                innings.target,
                nextState.runs,
                nextState.legalBalls,
              ),
      };
      if (state.deliveriesInOver === 0) {
        await lockPredictionsForOver(tx, {
          matchId,
          cycleId: cycle.id,
          inningsId: innings.id,
          over: overNumber,
        });
      }
      const ball = await tx.ball.create({
        data: {
          matchId,
          matchCycleId: cycle.id,
          inningsId: innings.id,
          seq,
          overNumber,
          deliveryNumber,
          strikerId: striker.id,
          nonStrikerId: innings.nonStrikerId,
          bowlerId: bowler.id,
          batsman: striker.name,
          bowler: bowler.name,
          battingRuns: scored.delivery.battingRuns,
          extraRuns: scored.delivery.extraRuns,
          runningRuns: scored.delivery.runningRuns,
          totalRuns: scored.delivery.totalRuns,
          extraType: scored.delivery.extraType,
          isLegal: scored.delivery.isLegal,
          wicket: scored.delivery.wicket,
          wicketKind: scored.delivery.wicketKind || null,
          wicketPlayer: dismissed ? dismissed.name : null,
          wicketPlayerId: dismissed ? dismissed.id : null,
          snapshot,
        },
      });
      const pendingCommentaryJobs = await tx.aiJob.count({
        where: {
          matchId,
          type: "commentary",
          status: { in: ["pending", "processing"] },
        },
      });
      if (pendingCommentaryJobs < MAX_PENDING_COMMENTARY_JOBS) {
        await tx.aiJob.create({
          data: {
            matchId,
            seq,
            inningsId: innings.id,
            type: "commentary",
          },
        });
      } else {
        const text = fallbackCommentary(ball);
        await tx.commentary.create({
          data: {
            matchId,
            inningsId: innings.id,
            seq,
            text,
            source: "factual_fallback",
          },
        });
        pendingEvents.push({
          type: "commentary.ready",
          payload: {
            type: "commentary.ready",
            matchId,
            seq,
            text,
            source: "factual_fallback",
          },
        });
      }

      innings = await tx.innings.update({
        where: { id: innings.id },
        data: {
          runs: nextState.runs,
          wickets: nextState.wickets,
          legalBalls: nextState.legalBalls,
          extras: nextState.extras,
          deliveriesInOver: nextState.deliveriesInOver,
          nextBatterIndex: nextState.nextBatterIndex,
          strikerId: nextState.strikerId,
          nonStrikerId: nextState.nonStrikerId,
          currentBowlerId: nextState.bowlerId,
          isComplete: nextState.isComplete,
        },
      });
      await tx.match.update({
        where: { id: matchId },
        data: { latestSeq: seq },
      });
      await tx.matchCycle.update({
        where: { id: cycle.id },
        data: { lastSeq: seq },
      });

      if (state.deliveriesInOver === 0) {
        pendingEvents.push({
          type: "over_started",
          payload: {
            type: "over_started",
            matchId,
            cycleId: cycle.id,
            inningsId: innings.inningsId,
            innings: innings.number,
            over: overNumber,
            bowler: bowler.name,
            seq,
          },
        });
        pendingEvents.push({
          type: "prediction.window.locked",
          payload: {
            type: "prediction.window.locked",
            matchId,
            cycleId: cycle.id,
            cycleNumber: cycle.cycleNumber,
            inningsId: innings.inningsId,
            innings: innings.number,
            over: overNumber,
            seq,
          },
        });
      }
      pendingEvents.push({
        type: "ball",
        payload: {
          type: "ball",
          matchId,
          cycleId: cycle.id,
          cycleNumber: cycle.cycleNumber,
          inningsId: innings.inningsId,
          innings: innings.number,
          seq,
          over: overNumber,
          deliveryNumber,
          batsman: striker.name,
          bowler: bowler.name,
          battingRuns: ball.battingRuns,
          extraRuns: ball.extraRuns,
          runningRuns: ball.runningRuns,
          totalRuns: ball.totalRuns,
          extraType: ball.extraType,
          isLegal: ball.isLegal,
          wicket: ball.wicket,
          wicketKind: ball.wicketKind,
          wicketPlayer: ball.wicketPlayer,
          snapshot,
        },
      });
      if (scored.overComplete) {
        pendingEvents.push({
          type: "over_completed",
          payload: {
            type: "over_completed",
            matchId,
            cycleId: cycle.id,
            inningsId: innings.inningsId,
            innings: innings.number,
            over: overNumber,
            snapshot,
            seq,
          },
        });
      }

      let resultDetails = null;
      if (scored.inningsComplete) {
        await tx.aiJob.create({
          data: {
            matchId,
            seq,
            inningsId: innings.id,
            type: "innings_summary",
          },
        });
        const settledCount = await settlePredictionsForOver(tx, {
          matchId,
          cycleId: cycle.id,
          inningsId: innings.id,
          over: overNumber,
        });
        const cancelledCount = await cancelUnstartedPredictions(tx, {
          matchId,
          cycleId: cycle.id,
          inningsId: innings.id,
        });
        if (settledCount > 0) {
          const settlement = {
            type: "prediction.settled",
            matchId,
            cycleId: cycle.id,
            inningsId: innings.inningsId,
            innings: innings.number,
            over: overNumber,
            settledCount,
            seq,
          };
          pendingEvents.push(
            { type: "prediction.settled", payload: settlement },
            {
              type: "leaderboard.updated",
              payload: {
                type: "leaderboard.updated",
                matchId,
                cycleId: cycle.id,
                seq,
              },
            },
          );
        }
        if (cancelledCount > 0) {
          pendingEvents.push({
            type: "prediction.cancelled",
            payload: {
              type: "prediction.cancelled",
              matchId,
              cycleId: cycle.id,
              cycleNumber: cycle.cycleNumber,
              inningsId: innings.inningsId,
              innings: innings.number,
              cancelledCount,
              seq,
            },
          });
        }
        pendingEvents.push({
          type: "innings_completed",
          payload: {
            type: "innings_completed",
            matchId,
            cycleId: cycle.id,
            inningsId: innings.inningsId,
            innings: innings.number,
            battingTeam: innings.battingTeam,
            runs: innings.runs,
            wickets: innings.wickets,
            overs: formatOvers(innings.legalBalls),
            target: innings.target,
            seq,
          },
        });

        if (innings.number === 1) {
          const target = innings.runs + 1;
          await tx.matchCycle.update({
            where: { id: cycle.id },
            data: { target },
          });
          await createInnings(tx, {
            matchId,
            cycleId: cycle.id,
            cycleNumber: cycle.cycleNumber,
            number: 2,
            battingTeam: innings.bowlingTeam,
            bowlingTeam: innings.battingTeam,
            target,
          });
          pendingEvents.push({
            type: "prediction.window.open",
            payload: {
              type: "prediction.window.open",
              matchId,
              cycleId: cycle.id,
              cycleNumber: cycle.cycleNumber,
              innings: 2,
              over: 1,
              seq,
            },
          });
        } else {
          const firstInnings = await tx.innings.findFirst({
            where: { cycleId: cycle.id, number: 1 },
          });
          resultDetails = getResult(innings, firstInnings);
          await tx.matchCycle.update({
            where: { id: cycle.id },
            data: {
              status: "completed",
              winner: resultDetails.winner,
              result: resultDetails.result,
              completedAt: new Date(),
            },
          });
          await tx.match.update({
            where: { id: matchId },
            data: { status: "completed" },
          });
          pendingEvents.push({
            type: "match_completed",
            payload: {
              type: "match_completed",
              matchId,
              cycleId: cycle.id,
              cycleNumber: cycle.cycleNumber,
              winner: resultDetails.winner,
              result: resultDetails.result,
              seq,
            },
          });
        }
      } else if (scored.overComplete) {
        const settledCount = await settlePredictionsForOver(tx, {
          matchId,
          cycleId: cycle.id,
          inningsId: innings.id,
          over: overNumber,
        });
        if (settledCount > 0) {
          pendingEvents.push(
            {
              type: "prediction.settled",
              payload: {
                type: "prediction.settled",
                matchId,
                cycleId: cycle.id,
                cycleNumber: cycle.cycleNumber,
                inningsId: innings.inningsId,
                innings: innings.number,
                over: overNumber,
                settledCount,
                seq,
              },
            },
            {
              type: "leaderboard.updated",
              payload: {
                type: "leaderboard.updated",
                matchId,
                cycleId: cycle.id,
                seq,
              },
            },
          );
        }
        const nextOver = overNumber + 1;
        if (nextOver <= 20) {
          pendingEvents.push({
            type: "prediction.window.open",
            payload: {
              type: "prediction.window.open",
              matchId,
              cycleId: cycle.id,
              cycleNumber: cycle.cycleNumber,
              innings: innings.number,
              over: nextOver,
              seq,
            },
          });
        }
      }

      await tx.matchEventOutbox.createMany({
        data: pendingEvents.map((event, ordinal) => ({
          matchId,
          seq,
          ordinal,
          type: event.type,
          payload: event.payload,
        })),
      });

      const updatedMatch = await tx.match.findUnique({ where: { id: matchId } });
      return {
        ball,
        match: await getMatchSummary(tx, updatedMatch),
        result: resultDetails,
      };
    },
    { maxWait: 5000, timeout: 10000 },
  );

  await publishPendingMatchEvents(matchId, client);
  const ball = await client.ball.findUnique({
    where: { id: result.ball.id },
    include: {
      matchCycle: { select: { cycleNumber: true } },
      innings: { select: { inningsId: true, number: true } },
    },
  });
  return {
    ball: ballView(ball),
    match: result.match,
    result: result.result,
  };
}

module.exports = { simulateNextBall };
