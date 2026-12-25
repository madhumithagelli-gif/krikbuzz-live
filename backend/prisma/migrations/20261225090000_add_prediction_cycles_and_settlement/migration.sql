ALTER TYPE "PredictionStatus" ADD VALUE IF NOT EXISTS 'settled';

ALTER TABLE "Prediction"
ADD COLUMN "cycleId" TEXT,
ADD COLUMN "actualRuns" INTEGER,
ADD COLUMN "actualBucket" "PredictionBucket",
ADD COLUMN "settledAt" TIMESTAMP(3);

UPDATE "Prediction" AS p
SET "cycleId" = i."cycleId"
FROM "Innings" AS i
WHERE i."id" = p."inningsId"
  AND p."cycleId" IS NULL;

DROP INDEX IF EXISTS "Prediction_userId_matchId_inningsId_over_key";

CREATE UNIQUE INDEX "Prediction_userId_matchId_cycleId_inningsId_over_key"
ON "Prediction"("userId", "matchId", "cycleId", "inningsId", "over");

CREATE INDEX "Prediction_matchId_cycleId_inningsId_over_status_idx"
ON "Prediction"("matchId", "cycleId", "inningsId", "over", "status");

CREATE INDEX "Prediction_matchId_status_settledAt_idx"
ON "Prediction"("matchId", "status", "settledAt");

ALTER TABLE "Prediction"
ADD CONSTRAINT "Prediction_cycleId_fkey"
FOREIGN KEY ("cycleId") REFERENCES "MatchCycle"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
