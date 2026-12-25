const buckets = ["0-5", "6-10", "11+"];
const points = {
  "0-5": { "0-5": 10, "6-10": 3, "11+": 0 },
  "6-10": { "0-5": 3, "6-10": 10, "11+": 3 },
  "11+": { "0-5": 0, "6-10": 3, "11+": 10 },
};

function bucketForRuns(runs) {
  if (!Number.isInteger(runs) || runs < 0) {
    throw new RangeError("Over runs must be a non-negative integer");
  }
  if (runs <= 5) return buckets[0];
  if (runs <= 10) return buckets[1];
  return buckets[2];
}

function pointsForPrediction(predictedBucket, actualBucket) {
  if (
    !points[predictedBucket] ||
    typeof points[predictedBucket][actualBucket] !== "number"
  ) {
    throw new RangeError("Prediction bucket is invalid");
  }
  return points[predictedBucket][actualBucket];
}

module.exports = { bucketForRuns, pointsForPrediction };
