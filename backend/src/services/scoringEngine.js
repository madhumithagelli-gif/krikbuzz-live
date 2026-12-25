const MAX_OVERS = 20;
const BALLS_PER_OVER = 6;
const MAX_LEGAL_BALLS = MAX_OVERS * BALLS_PER_OVER;
const MAX_WICKETS = 10;
const WICKET_KINDS = new Set(["bowled", "caught", "lbw", "run_out", "stumped"]);
const EXTRA_TYPES = new Set(["none", "wide", "noball", "bye", "legbye"]);

function assertNonNegativeInteger(value, field) {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${field} must be a non-negative integer`);
  }
}

function validateLegalBalls(legalBalls) {
  assertNonNegativeInteger(legalBalls, "legalBalls");
}

function formatOvers(legalBalls) {
  validateLegalBalls(legalBalls);
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

function calculateRunRate(runs, legalBalls) {
  assertNonNegativeInteger(runs, "runs");
  validateLegalBalls(legalBalls);
  return legalBalls > 0 ? (runs * BALLS_PER_OVER) / legalBalls : 0;
}

function calculateRequiredRunRate(target, runs, legalBalls, maxLegalBalls = MAX_LEGAL_BALLS) {
  assertNonNegativeInteger(target, "target");
  assertNonNegativeInteger(runs, "runs");
  validateLegalBalls(legalBalls);
  validateLegalBalls(maxLegalBalls);
  const ballsRemaining = Math.max(0, maxLegalBalls - legalBalls);
  if (target <= runs) return 0;
  return ballsRemaining > 0 ? ((target - runs) * BALLS_PER_OVER) / ballsRemaining : null;
}

function validateDelivery(delivery) {
  assertNonNegativeInteger(delivery.battingRuns, "battingRuns");
  assertNonNegativeInteger(delivery.extraRuns, "extraRuns");
  assertNonNegativeInteger(delivery.runningRuns, "runningRuns");

  if (!EXTRA_TYPES.has(delivery.extraType) || delivery.extraType === "none" && delivery.extraRuns !== 0) {
    throw new RangeError("Invalid extra type or extra runs");
  }

  const expectedLegal = !["wide", "noball"].includes(delivery.extraType);
  if (delivery.isLegal !== expectedLegal) {
    throw new RangeError("Legal delivery status does not match the extra type");
  }

  if (delivery.extraType === "wide" || delivery.extraType === "noball") {
    if (delivery.extraRuns < 1 || delivery.runningRuns !== delivery.extraRuns - 1) {
      throw new RangeError("Wides and no-balls must include a penalty run and consistent running runs");
    }
    if (delivery.extraType === "wide" && delivery.battingRuns !== 0) {
      throw new RangeError("A wide cannot score batting runs");
    }
  } else if (delivery.extraType === "bye" || delivery.extraType === "legbye") {
    if (
      delivery.battingRuns !== 0 ||
      delivery.extraRuns < 1 ||
      delivery.runningRuns !== delivery.extraRuns
    ) {
      throw new RangeError("Byes and leg-byes must be legal running extras");
    }
  } else if (delivery.runningRuns !== 0) {
    throw new RangeError("Running extras require a wide, no-ball, bye, or leg-bye");
  }

  if (delivery.wicketKind && !WICKET_KINDS.has(delivery.wicketKind)) {
    throw new RangeError("Unsupported wicket kind");
  }

  if (delivery.wicketKind) {
    if (
      !delivery.isLegal ||
      delivery.extraType !== "none" ||
      delivery.battingRuns !== 0 ||
      delivery.extraRuns !== 0
    ) {
      throw new RangeError("This simulator only permits a wicket on a legal, scoreless delivery");
    }
    if (!delivery.wicketPlayerId) {
      throw new RangeError("A dismissal must identify the dismissed batter");
    }
  }
}

function applyDelivery(state, delivery, options = {}) {
  validateDelivery(delivery);
  validateLegalBalls(state.legalBalls);
  assertNonNegativeInteger(state.runs, "state.runs");
  assertNonNegativeInteger(state.wickets, "state.wickets");
  assertNonNegativeInteger(state.extras, "state.extras");
  assertNonNegativeInteger(state.deliveriesInOver, "state.deliveriesInOver");

  if (state.isComplete || state.legalBalls >= MAX_LEGAL_BALLS || state.wickets >= MAX_WICKETS) {
    throw new RangeError("Cannot add a delivery to a completed innings");
  }
  if (!state.strikerId || !state.nonStrikerId || !state.bowlerId) {
    throw new RangeError("An active innings requires a striker, non-striker, and bowler");
  }
  if (delivery.wicketKind && delivery.wicketPlayerId !== state.strikerId) {
    throw new RangeError("The supported dismissal must be of the striker");
  }

  const totalDeliveryRuns = delivery.battingRuns + delivery.extraRuns;
  const wickets = state.wickets + (delivery.wicketKind ? 1 : 0);
  const legalBalls = state.legalBalls + (delivery.isLegal ? 1 : 0);
  const overComplete = delivery.isLegal && legalBalls % BALLS_PER_OVER === 0;
  const nextBatterIndex = state.nextBatterIndex ?? 2;
  let strikerId = state.strikerId;
  let nonStrikerId = state.nonStrikerId;
  let nextBatterCursor = nextBatterIndex;

  if (delivery.wicketKind) {
    if (wickets < MAX_WICKETS) {
      if (!options.nextBatterId) {
        throw new RangeError("The next batter is required for this wicket");
      }
      strikerId = options.nextBatterId;
      nextBatterCursor += 1;
    } else {
      strikerId = null;
    }
  }

  const completedRuns = delivery.battingRuns + delivery.runningRuns;
  if (completedRuns % 2 === 1) {
    [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
  }
  if (overComplete) {
    [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
  }

  const runs = state.runs + totalDeliveryRuns;
  const isChaseComplete = Number.isInteger(state.target) && runs >= state.target;
  const isComplete = wickets >= MAX_WICKETS || legalBalls >= MAX_LEGAL_BALLS || isChaseComplete;

  const nextState = {
    ...state,
    runs,
    wickets,
    legalBalls,
    extras: state.extras + delivery.extraRuns,
    deliveriesInOver: overComplete ? 0 : state.deliveriesInOver + 1,
    nextBatterIndex: nextBatterCursor,
    strikerId,
    nonStrikerId,
    isComplete,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    requiredRunRate:
      Number.isInteger(state.target) && !isComplete
        ? calculateRequiredRunRate(state.target, runs, legalBalls)
        : null,
  };

  return {
    state: nextState,
    delivery: {
      ...delivery,
      totalRuns: totalDeliveryRuns,
      wicket: Boolean(delivery.wicketKind),
    },
    overComplete,
    inningsComplete: isComplete,
    chaseComplete: isChaseComplete,
  };
}

const weightedOutcomes = [
  { weight: 320, delivery: { battingRuns: 0, extraRuns: 0, runningRuns: 0, extraType: "none", isLegal: true } },
  { weight: 20, delivery: { battingRuns: 0, extraRuns: 0, runningRuns: 0, extraType: "none", isLegal: true, wicketKind: "bowled" } },
  { weight: 20, delivery: { battingRuns: 0, extraRuns: 0, runningRuns: 0, extraType: "none", isLegal: true, wicketKind: "caught" } },
  { weight: 8, delivery: { battingRuns: 0, extraRuns: 0, runningRuns: 0, extraType: "none", isLegal: true, wicketKind: "lbw" } },
  { weight: 5, delivery: { battingRuns: 0, extraRuns: 0, runningRuns: 0, extraType: "none", isLegal: true, wicketKind: "run_out" } },
  { weight: 260, delivery: { battingRuns: 1, extraRuns: 0, runningRuns: 0, extraType: "none", isLegal: true } },
  { weight: 80, delivery: { battingRuns: 2, extraRuns: 0, runningRuns: 0, extraType: "none", isLegal: true } },
  { weight: 8, delivery: { battingRuns: 3, extraRuns: 0, runningRuns: 0, extraType: "none", isLegal: true } },
  { weight: 110, delivery: { battingRuns: 4, extraRuns: 0, runningRuns: 0, extraType: "none", isLegal: true } },
  { weight: 70, delivery: { battingRuns: 6, extraRuns: 0, runningRuns: 0, extraType: "none", isLegal: true } },
  { weight: 35, delivery: { battingRuns: 0, extraRuns: 1, runningRuns: 0, extraType: "wide", isLegal: false } },
  { weight: 20, delivery: { battingRuns: 0, extraRuns: 1, runningRuns: 0, extraType: "noball", isLegal: false } },
  { weight: 12, delivery: { battingRuns: 0, extraRuns: 1, runningRuns: 1, extraType: "bye", isLegal: true } },
  { weight: 12, delivery: { battingRuns: 0, extraRuns: 1, runningRuns: 1, extraType: "legbye", isLegal: true } },
];

const totalWeight = weightedOutcomes.reduce((total, outcome) => total + outcome.weight, 0);

function generateDelivery(random = Math.random) {
  const sample = random();
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new RangeError("Random source must return a number in [0, 1)");
  }
  let threshold = sample * totalWeight;
  for (const outcome of weightedOutcomes) {
    threshold -= outcome.weight;
    if (threshold < 0) {
      return { ...outcome.delivery };
    }
  }
  return { ...weightedOutcomes[0].delivery };
}

module.exports = {
  BALLS_PER_OVER,
  MAX_LEGAL_BALLS,
  MAX_OVERS,
  MAX_WICKETS,
  applyDelivery,
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  generateDelivery,
};
