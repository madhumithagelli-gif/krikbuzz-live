CREATE TYPE "AiJobType" AS ENUM ('commentary', 'innings_summary');

CREATE TYPE "AiJobStatus" AS ENUM ('pending', 'processing', 'completed', 'failed');

ALTER TABLE "Commentary"
ADD COLUMN "source" TEXT NOT NULL DEFAULT 'factual_fallback';

ALTER TABLE "InningsSummary"
ADD COLUMN "highlights" JSONB;

CREATE TABLE "AiJob" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "inningsId" TEXT,
    "type" "AiJobType" NOT NULL,
    "status" "AiJobStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiJob_matchId_seq_type_key" ON "AiJob"("matchId", "seq", "type");

CREATE INDEX "AiJob_status_availableAt_idx" ON "AiJob"("status", "availableAt");

ALTER TABLE "AiJob"
ADD CONSTRAINT "AiJob_matchId_fkey"
FOREIGN KEY ("matchId") REFERENCES "Match"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
