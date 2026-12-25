const {
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
} = require("./scoringEngine");

function getTeamViews(match) {
  return [
    { id: match.teamAId, name: match.teamA },
    { id: match.teamBId, name: match.teamB },
  ];
}

function playerView(player) {
  return player ? { id: player.id, name: player.name, team: player.team } : null;
}

async function getMatchSummary(client, match) {
  const cycle = match.cycleNumber
    ? await client.matchCycle.findUnique({
        where: {
          matchId_cycleNumber: { matchId: match.id, cycleNumber: match.cycleNumber },
        },
      })
    : null;
  const innings = cycle
    ? await client.innings.findFirst({
        where: { matchId: match.id, cycleId: cycle.id },
        orderBy: { number: "desc" },
        include: { striker: true, nonStriker: true, currentBowler: true },
      })
    : null;
  const lastCompletedCycle = await client.matchCycle.findFirst({
    where: { matchId: match.id, status: "completed" },
    orderBy: { cycleNumber: "desc" },
    select: { cycleNumber: true, winner: true, result: true },
  });

  const ballsRemaining = innings
    ? Math.max(0, 120 - innings.legalBalls)
    : 120;
  const currentInnings = innings
    ? {
        id: innings.inningsId,
        number: innings.number,
        battingTeam: innings.battingTeam,
        bowlingTeam: innings.bowlingTeam,
        runs: innings.runs,
        wickets: innings.wickets,
        legalBalls: innings.legalBalls,
        overs: formatOvers(innings.legalBalls),
        runRate: calculateRunRate(innings.runs, innings.legalBalls),
        target: innings.target,
        requiredRunRate:
          innings.target === null || innings.isComplete
            ? null
            : calculateRequiredRunRate(
                innings.target,
                innings.runs,
                innings.legalBalls,
              ),
        extras: innings.extras,
        isComplete: innings.isComplete,
        striker: playerView(innings.striker),
        nonStriker: playerView(innings.nonStriker),
        currentBowler: playerView(innings.currentBowler),
        ballsRemaining,
      }
    : null;

  return {
    id: match.id,
    title: match.title,
    venue: match.venue,
    format: match.format,
    status: match.status,
    teams: getTeamViews(match),
    cycleNumber: match.cycleNumber,
    cycleStatus: cycle ? cycle.status : null,
    currentCycleId: cycle ? cycle.id : null,
    latestSeq: match.latestSeq,
    currentInnings,
    runs: currentInnings ? currentInnings.runs : 0,
    wickets: currentInnings ? currentInnings.wickets : 0,
    overs: currentInnings ? currentInnings.overs : "0.0",
    runRate: currentInnings ? currentInnings.runRate : 0,
    target: currentInnings ? currentInnings.target : null,
    requiredRunRate: currentInnings ? currentInnings.requiredRunRate : null,
    winner: cycle && cycle.status === "completed"
      ? cycle.winner
      : match.status === "completed" && lastCompletedCycle
        ? lastCompletedCycle.winner
        : null,
    result: cycle && cycle.status === "completed"
      ? cycle.result
      : match.status === "completed" && lastCompletedCycle
        ? lastCompletedCycle.result
        : null,
    lastCompletedCycleNumber: lastCompletedCycle
      ? lastCompletedCycle.cycleNumber
      : null,
  };
}

function ballView(ball) {
  return {
    id: ball.id,
    matchId: ball.matchId,
    cycleId: ball.matchCycleId,
    cycleNumber: ball.matchCycle ? ball.matchCycle.cycleNumber : null,
    inningsId: ball.innings.inningsId,
    innings: ball.innings.number,
    seq: ball.seq,
    over: ball.overNumber,
    overNumber: ball.overNumber,
    deliveryNumber: ball.deliveryNumber,
    strikerId: ball.strikerId,
    nonStrikerId: ball.nonStrikerId,
    bowlerId: ball.bowlerId,
    batsman: ball.batsman,
    bowler: ball.bowler,
    battingRuns: ball.battingRuns,
    extraRuns: ball.extraRuns,
    runningRuns: ball.runningRuns,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isLegal: ball.isLegal,
    wicket: ball.wicket,
    wicketKind: ball.wicketKind,
    wicketPlayerId: ball.wicketPlayerId,
    wicketPlayer: ball.wicketPlayer,
    snapshot: ball.snapshot,
    timestamp: ball.timestamp,
  };
}

async function getBallsSince(client, matchId, since) {
  const balls = await client.ball.findMany({
    where: { matchId, seq: { gt: since } },
    orderBy: { seq: "asc" },
    include: {
      matchCycle: { select: { cycleNumber: true } },
      innings: { select: { inningsId: true, number: true } },
    },
  });
  return balls.map(ballView);
}

function battingStats(player, balls, activeBatterIds) {
  const faced = balls.filter(
    (ball) =>
      ball.strikerId === player.id && ball.extraType !== "wide",
  );
  const dismissed = balls.find(
    (ball) => ball.wicket && ball.wicketPlayerId === player.id,
  );
  const runs = faced.reduce((total, ball) => total + ball.battingRuns, 0);
  const fours = faced.filter((ball) => ball.battingRuns === 4).length;
  const sixes = faced.filter((ball) => ball.battingRuns === 6).length;
  const atCrease = activeBatterIds.includes(player.id);

  return {
    player: playerView(player),
    runs,
    balls: faced.length,
    fours,
    sixes,
    strikeRate: faced.length ? (runs * 100) / faced.length : 0,
    dismissal: dismissed
      ? (dismissed.wicketKind || "dismissal").replaceAll("_", " ")
      : atCrease
        ? "not out"
        : faced.length
          ? "not out"
          : "did not bat",
    out: Boolean(dismissed),
  };
}

function bowlingStats(player, balls) {
  const bowled = balls.filter((ball) => ball.bowlerId === player.id);
  const legalBalls = bowled.filter((ball) => ball.isLegal).length;
  const chargedRuns = (ball) => {
    const chargedExtras = ["wide", "noball"].includes(ball.extraType)
      ? ball.extraRuns
      : 0;
    return ball.battingRuns + chargedExtras;
  };
  const runsConceded = bowled.reduce((total, ball) => total + chargedRuns(ball), 0);
  const wickets = bowled.filter(
    (ball) => ball.wicket && ball.wicketKind !== "run_out",
  ).length;
  const ballsByOver = new Map();
  for (const ball of bowled) {
    const overBalls = ballsByOver.get(ball.overNumber) || [];
    overBalls.push(ball);
    ballsByOver.set(ball.overNumber, overBalls);
  }
  const maidens = [...ballsByOver.values()].filter(
    (overBalls) =>
      overBalls.filter((ball) => ball.isLegal).length === 6 &&
      overBalls.reduce((total, ball) => total + chargedRuns(ball), 0) === 0,
  ).length;

  return {
    player: playerView(player),
    overs: formatOvers(legalBalls),
    legalBalls,
    maidens,
    runs: runsConceded,
    wickets,
    economy: calculateRunRate(runsConceded, legalBalls),
  };
}

function summarizeExtras(balls) {
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0 };
  for (const ball of balls) {
    extras.total += ball.extraRuns;
    if (ball.extraType === "wide") extras.wides += ball.extraRuns;
    if (ball.extraType === "noball") extras.noBalls += ball.extraRuns;
    if (ball.extraType === "bye") extras.byes += ball.extraRuns;
    if (ball.extraType === "legbye") extras.legByes += ball.extraRuns;
    if (ball.extraType === "penalty") extras.penalty += ball.extraRuns;
  }
  return extras;
}

async function getScorecard(client, match) {
  const summary = await getMatchSummary(client, match);
  if (!summary.currentCycleId) {
    return { match: summary, innings: [], results: [] };
  }

  const [cycle, inningsRows, cycles] = await Promise.all([
    client.matchCycle.findUnique({ where: { id: summary.currentCycleId } }),
    client.innings.findMany({
      where: { matchId: match.id, cycleId: summary.currentCycleId },
      orderBy: { number: "asc" },
    }),
    client.matchCycle.findMany({
      where: { matchId: match.id, status: "completed" },
      orderBy: { cycleNumber: "desc" },
      select: { cycleNumber: true, winner: true, result: true, completedAt: true },
    }),
  ]);
  const allBalls = await client.ball.findMany({
    where: { matchId: match.id, matchCycleId: summary.currentCycleId },
    orderBy: { seq: "asc" },
    include: {
      matchCycle: { select: { cycleNumber: true } },
      innings: { select: { inningsId: true, number: true } },
    },
  });
  const teams = getTeamViews(match);
  const scorecardInnings = [];

  for (const innings of inningsRows) {
    const balls = allBalls.filter((ball) => ball.inningsId === innings.id);
    const battingPlayers = await client.player.findMany({
      where: { team: innings.battingTeam },
      orderBy: [{ battingOrder: "asc" }, { name: "asc" }],
    });
    const bowlingPlayers = await client.player.findMany({
      where: { team: innings.bowlingTeam },
      orderBy: [{ battingOrder: "asc" }, { name: "asc" }],
    });
    const activeBatterIds = [innings.strikerId, innings.nonStrikerId].filter(Boolean);
    const extras = summarizeExtras(balls);
    const fallOfWickets = [];
    let cumulativeRuns = 0;
    let cumulativeWickets = 0;

    for (const ball of balls) {
      cumulativeRuns += ball.totalRuns;
      if (ball.wicket) {
        cumulativeWickets += 1;
        const legalBall = ball.snapshot.legalBalls;
        fallOfWickets.push({
          wicket: cumulativeWickets,
          score: `${cumulativeRuns}/${cumulativeWickets}`,
          over: `${Math.floor((legalBall - 1) / 6)}.${((legalBall - 1) % 6) + 1}`,
          batter: ball.wicketPlayer,
          kind: ball.wicketKind,
          seq: ball.seq,
        });
      }
    }

    const batsmen = battingPlayers.map((player) =>
      battingStats(player, balls, activeBatterIds),
    );
    const bowlers = bowlingPlayers.map((player) => bowlingStats(player, balls));
    const currentBatsmen = batsmen.filter((batter) =>
      activeBatterIds.includes(batter.player.id),
    );
    const currentBowler = bowlers.find(
      (bowler) => bowler.player.id === innings.currentBowlerId,
    );

    scorecardInnings.push({
      id: innings.inningsId,
      number: innings.number,
      battingTeam: innings.battingTeam,
      bowlingTeam: innings.bowlingTeam,
      runs: innings.runs,
      wickets: innings.wickets,
      legalBalls: innings.legalBalls,
      overs: formatOvers(innings.legalBalls),
      runRate: calculateRunRate(innings.runs, innings.legalBalls),
      target: innings.target,
      requiredRunRate:
        innings.target === null || innings.isComplete
          ? null
          : calculateRequiredRunRate(
              innings.target,
              innings.runs,
              innings.legalBalls,
            ),
      extras,
      batsmen,
      bowlers,
      currentBatsmen,
      currentBowler: currentBowler || null,
      fallOfWickets,
      recentBalls: balls.slice(-12).map(ballView),
      isComplete: innings.isComplete,
    });
  }

  return {
    match: summary,
    cycle: {
      id: cycle.id,
      number: cycle.cycleNumber,
      status: cycle.status,
      target: cycle.target,
      winner: cycle.winner,
      result: cycle.result,
      teams,
    },
    innings: scorecardInnings,
    results: cycles,
  };
}

module.exports = {
  ballView,
  getBallsSince,
  getMatchSummary,
  getScorecard,
};
