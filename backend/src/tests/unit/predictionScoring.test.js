const {
  bucketForRuns,
  pointsForPrediction,
} = require("../../services/predictionScoring");

describe("prediction scoring", () => {
  it.each([
    [0, "0-5"],
    [5, "0-5"],
    [6, "6-10"],
    [10, "6-10"],
    [11, "11+"],
  ])("classifies %i runs as %s", (runs, bucket) => {
    expect(bucketForRuns(runs)).toBe(bucket);
  });

  it.each([
    ["0-5", "0-5", 10],
    ["0-5", "6-10", 3],
    ["0-5", "11+", 0],
    ["6-10", "0-5", 3],
    ["6-10", "6-10", 10],
    ["6-10", "11+", 3],
    ["11+", "0-5", 0],
    ["11+", "6-10", 3],
    ["11+", "11+", 10],
  ])("%s prediction against %s actual scores %i points", (predicted, actual, points) => {
    expect(pointsForPrediction(predicted, actual)).toBe(points);
  });

  it("rejects unsupported scoring buckets", () => {
    expect(() => bucketForRuns(-1)).toThrow(RangeError);
    expect(() => pointsForPrediction("unknown", "0-5")).toThrow(RangeError);
  });
});
