const {
  MAX_LEGAL_BALLS,
  applyDelivery,
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  generateDelivery,
} = require("../../services/scoringEngine");

function state(overrides = {}) {
  return {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    deliveriesInOver: 0,
    nextBatterIndex: 2,
    strikerId: "batter-1",
    nonStrikerId: "batter-2",
    bowlerId: "bowler-1",
    target: null,
    isComplete: false,
    ...overrides,
  };
}

function delivery(overrides = {}) {
  return {
    battingRuns: 0,
    extraRuns: 0,
    runningRuns: 0,
    extraType: "none",
    isLegal: true,
    ...overrides,
  };
}

describe("cricket scoring engine", () => {
  it("formats overs as completed overs and remaining legal balls", () => {
    expect(formatOvers(27)).toBe("4.3");
    expect(formatOvers(120)).toBe("20.0");
  });

  it("calculates run rate and avoids division by zero", () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(38, 27)).toBeCloseTo(8.4444);
  });

  it("calculates required rate from balls remaining, not decimal overs", () => {
    expect(calculateRequiredRunRate(100, 40, 27)).toBeCloseTo((60 * 6) / 93);
    expect(calculateRequiredRunRate(100, 100, 120)).toBe(0);
    expect(calculateRequiredRunRate(100, 90, 120)).toBeNull();
  });

  it("supports deterministic weighted generation", () => {
    expect(generateDelivery(() => 0)).toEqual(delivery());
    expect(generateDelivery(() => 0.999).extraType).toBe("legbye");
    expect(() => generateDelivery(() => 1)).toThrow(RangeError);
  });

  it.each([
    ["dot ball", delivery(), 0],
    ["single", delivery({ battingRuns: 1 }), 1],
    ["double", delivery({ battingRuns: 2 }), 2],
    ["four", delivery({ battingRuns: 4 }), 4],
    ["six", delivery({ battingRuns: 6 }), 6],
  ])("scores a %s correctly", (label, ball, total) => {
    const result = applyDelivery(state(), ball);
    expect(result.state.runs).toBe(total);
    expect(result.delivery.totalRuns).toBe(total);
    expect(result.state.legalBalls).toBe(1);
  });

  it("rotates strike on odd completed runs and at the end of an over", () => {
    const single = applyDelivery(state(), delivery({ battingRuns: 1 }));
    expect(single.state.strikerId).toBe("batter-2");
    expect(single.state.nonStrikerId).toBe("batter-1");

    const overEnd = applyDelivery(state({ legalBalls: 5, deliveriesInOver: 5 }), delivery());
    expect(overEnd.overComplete).toBe(true);
    expect(overEnd.state.strikerId).toBe("batter-2");
    expect(overEnd.state.deliveriesInOver).toBe(0);
  });

  it.each([
    ["wide", delivery({ extraRuns: 1, extraType: "wide", isLegal: false })],
    ["no-ball", delivery({ extraRuns: 1, extraType: "noball", isLegal: false })],
  ])("scores a %s without counting a legal ball", (label, ball) => {
    const result = applyDelivery(state(), ball);
    expect(result.state.runs).toBe(1);
    expect(result.state.extras).toBe(1);
    expect(result.state.legalBalls).toBe(0);
  });

  it("counts six legal balls to complete an over even with an earlier wide", () => {
    let current = state();
    for (let index = 0; index < 5; index += 1) {
      current = applyDelivery(current, delivery()).state;
    }
    current = applyDelivery(
      current,
      delivery({ extraRuns: 1, extraType: "wide", isLegal: false }),
    ).state;
    const finalBall = applyDelivery(current, delivery());

    expect(finalBall.state.legalBalls).toBe(6);
    expect(finalBall.overComplete).toBe(true);
    expect(finalBall.state.deliveriesInOver).toBe(0);
  });

  it("records a wicket, brings in the next batter, and completes at ten wickets", () => {
    const firstWicket = applyDelivery(
      state(),
      delivery({ wicketKind: "bowled", wicketPlayerId: "batter-1" }),
      { nextBatterId: "batter-3" },
    );
    expect(firstWicket.state.wickets).toBe(1);
    expect(firstWicket.state.strikerId).toBe("batter-3");
    expect(firstWicket.delivery.wicket).toBe(true);

    const allOut = applyDelivery(
      state({ wickets: 9 }),
      delivery({ wicketKind: "caught", wicketPlayerId: "batter-1" }),
    );
    expect(allOut.state.wickets).toBe(10);
    expect(allOut.inningsComplete).toBe(true);
  });

  it("ends an innings after 20 overs and immediately on a successful chase", () => {
    const finalOverBall = applyDelivery(
      state({ legalBalls: MAX_LEGAL_BALLS - 1, deliveriesInOver: 5 }),
      delivery(),
    );
    expect(finalOverBall.inningsComplete).toBe(true);
    expect(finalOverBall.state.overs).toBe("20.0");

    const chase = applyDelivery(state({ target: 6 }), delivery({ battingRuns: 6 }));
    expect(chase.chaseComplete).toBe(true);
    expect(chase.state.isComplete).toBe(true);
  });

  it("rejects invalid dismissal combinations", () => {
    expect(() =>
      applyDelivery(
        state(),
        delivery({
          extraRuns: 1,
          extraType: "noball",
          isLegal: false,
          wicketKind: "bowled",
          wicketPlayerId: "batter-1",
        }),
      ),
    ).toThrow(/scoreless delivery/);
    expect(() =>
      applyDelivery(
        state(),
        delivery({ wicketKind: "stumped", wicketPlayerId: "batter-2" }),
      ),
    ).toThrow(/striker/);
  });

  it("does not generate invalid extra or dismissal combinations", () => {
    for (let index = 0; index < 980; index += 1) {
      const result = generateDelivery(() => index / 980);
      applyDelivery(
        state(),
        {
          ...result,
          ...(result.wicketKind ? { wicketPlayerId: "batter-1" } : {}),
        },
        { nextBatterId: result.wicketKind ? "batter-3" : undefined },
      );
    }
  });
});
