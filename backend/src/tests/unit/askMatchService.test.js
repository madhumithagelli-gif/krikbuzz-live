const {
  UNSUPPORTED_ANSWER,
  answerFromFacts,
  questionIntent,
  validateExplanation,
} = require("../../services/askMatchService");

describe("grounded Ask the Match helpers", () => {
  it.each([
    ["Who is the top scorer?", "top_scorer"],
    ["What is the current score?", "score"],
    ["How many wickets have fallen?", "wickets"],
    ["What is the run rate?", "run_rate"],
    ["What happened in the previous over?", "previous_over"],
    ["Tell me a joke", null],
  ])("classifies %s", (question, intent) => {
    expect(questionIntent(question)).toBe(intent);
  });

  it("returns the explicit unsupported response when no verified statistic is available", () => {
    expect(
      answerFromFacts("score", {
        scorecard: { innings: [], results: [] },
        balls: [],
      }),
    ).toBe(UNSUPPORTED_ANSWER);
  });

  it("rejects explanations that introduce numbers not in the verified fact", () => {
    expect(validateExplanation("India has 42 runs.", "India has 24 runs.", [])).toBe(false);
    expect(validateExplanation("India has 24 runs.", "India has 24 runs.", [])).toBe(true);
    expect(validateExplanation("Kohli scored 24 runs.", "India scored 24 runs.", [])).toBe(false);
  });
});
