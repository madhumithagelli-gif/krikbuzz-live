-- CreateEnum
CREATE TYPE "MatchCycleStatus" AS ENUM ('live', 'completed');

-- AlterTable
ALTER TABLE "Ball" ADD COLUMN     "bowlerId" TEXT,
ADD COLUMN     "matchCycleId" TEXT,
ADD COLUMN     "nonStrikerId" TEXT,
ADD COLUMN     "runningRuns" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "strikerId" TEXT,
ADD COLUMN     "totalRuns" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "wicketPlayerId" TEXT;

-- AlterTable
ALTER TABLE "Innings" ADD COLUMN     "currentBowlerId" TEXT,
ADD COLUMN     "cycleId" TEXT,
ADD COLUMN     "deliveriesInOver" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "extras" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "legalBalls" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "nextBatterIndex" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "nonStrikerId" TEXT,
ADD COLUMN     "runs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "strikerId" TEXT,
ADD COLUMN     "target" INTEGER,
ADD COLUMN     "wickets" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Match" ADD COLUMN     "cycleNumber" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "latestSeq" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "battingOrder" INTEGER NOT NULL DEFAULT 0;

-- Preserve the global delivery cursor and materialize totals for pre-existing records.
UPDATE "Match" AS m
SET "latestSeq" = GREATEST(
    m."latestSeq",
    COALESCE((SELECT MAX(b."seq") FROM "Ball" AS b WHERE b."matchId" = m."id"), 0)
);

UPDATE "Ball"
SET "totalRuns" = "battingRuns" + "extraRuns";

UPDATE "Ball" AS b
SET "strikerId" = p."id"
FROM "Innings" AS i, "Player" AS p
WHERE b."inningsId" = i."id"
  AND p."team" = i."battingTeam"
  AND p."name" = b."batsman"
  AND b."strikerId" IS NULL;

UPDATE "Ball" AS b
SET "bowlerId" = p."id"
FROM "Innings" AS i, "Player" AS p
WHERE b."inningsId" = i."id"
  AND p."team" = i."bowlingTeam"
  AND p."name" = b."bowler"
  AND b."bowlerId" IS NULL;

UPDATE "Ball" AS b
SET "wicketPlayerId" = p."id"
FROM "Innings" AS i, "Player" AS p
WHERE b."inningsId" = i."id"
  AND p."team" = i."battingTeam"
  AND p."name" = b."wicketPlayer"
  AND b."wicketPlayer" IS NOT NULL
  AND b."wicketPlayerId" IS NULL;

UPDATE "Innings" AS i
SET "runs" = totals."runs",
    "wickets" = totals."wickets",
    "legalBalls" = totals."legalBalls",
    "extras" = totals."extras"
FROM (
    SELECT
        "inningsId",
        SUM("battingRuns" + "extraRuns")::INTEGER AS "runs",
        COUNT(*) FILTER (WHERE "wicket")::INTEGER AS "wickets",
        COUNT(*) FILTER (WHERE "isLegal")::INTEGER AS "legalBalls",
        SUM("extraRuns")::INTEGER AS "extras"
    FROM "Ball"
    GROUP BY "inningsId"
) AS totals
WHERE i."id" = totals."inningsId";

-- CreateTable
CREATE TABLE "MatchCycle" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "cycleNumber" INTEGER NOT NULL,
    "status" "MatchCycleStatus" NOT NULL DEFAULT 'live',
    "firstSeq" INTEGER NOT NULL,
    "lastSeq" INTEGER,
    "target" INTEGER,
    "winner" TEXT,
    "result" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "MatchCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchEventOutbox" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "MatchEventOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MatchCycle_matchId_status_cycleNumber_idx" ON "MatchCycle"("matchId", "status", "cycleNumber");

-- CreateIndex
CREATE UNIQUE INDEX "MatchCycle_matchId_cycleNumber_key" ON "MatchCycle"("matchId", "cycleNumber");

-- CreateIndex
CREATE INDEX "MatchEventOutbox_matchId_publishedAt_seq_ordinal_idx" ON "MatchEventOutbox"("matchId", "publishedAt", "seq", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "MatchEventOutbox_matchId_seq_ordinal_key" ON "MatchEventOutbox"("matchId", "seq", "ordinal");

-- CreateIndex
CREATE INDEX "Ball_matchId_matchCycleId_seq_idx" ON "Ball"("matchId", "matchCycleId", "seq");

-- CreateIndex
CREATE INDEX "Innings_matchId_isComplete_number_idx" ON "Innings"("matchId", "isComplete", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Innings_cycleId_number_key" ON "Innings"("cycleId", "number");

-- CreateIndex
CREATE INDEX "Player_team_battingOrder_idx" ON "Player"("team", "battingOrder");

-- AddForeignKey
ALTER TABLE "MatchCycle" ADD CONSTRAINT "MatchCycle_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Innings" ADD CONSTRAINT "Innings_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "MatchCycle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Innings" ADD CONSTRAINT "Innings_strikerId_fkey" FOREIGN KEY ("strikerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Innings" ADD CONSTRAINT "Innings_nonStrikerId_fkey" FOREIGN KEY ("nonStrikerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Innings" ADD CONSTRAINT "Innings_currentBowlerId_fkey" FOREIGN KEY ("currentBowlerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ball" ADD CONSTRAINT "Ball_matchCycleId_fkey" FOREIGN KEY ("matchCycleId") REFERENCES "MatchCycle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ball" ADD CONSTRAINT "Ball_strikerId_fkey" FOREIGN KEY ("strikerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ball" ADD CONSTRAINT "Ball_nonStrikerId_fkey" FOREIGN KEY ("nonStrikerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ball" ADD CONSTRAINT "Ball_bowlerId_fkey" FOREIGN KEY ("bowlerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ball" ADD CONSTRAINT "Ball_wicketPlayerId_fkey" FOREIGN KEY ("wicketPlayerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchEventOutbox" ADD CONSTRAINT "MatchEventOutbox_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;
