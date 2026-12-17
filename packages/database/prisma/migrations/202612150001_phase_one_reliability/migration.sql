ALTER TABLE "Plan" ADD COLUMN "searchConsoleLimit" INTEGER NOT NULL DEFAULT 10;
UPDATE "Plan" SET "searchConsoleLimit" = CASE "code" WHEN 'starter' THEN 100 WHEN 'professional' THEN 500 WHEN 'agency' THEN 2000 ELSE 10 END;
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_searchConsoleLimit_check" CHECK ("searchConsoleLimit" >= 0 AND "searchConsoleLimit" <= 100000);

CREATE TABLE "AdmissionRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "runKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdmissionRequest_project_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "Project"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AdmissionRequest_workspaceId_actorId_key_key" ON "AdmissionRequest"("workspaceId", "actorId", "key");
CREATE INDEX "AdmissionRequest_runKey_idx" ON "AdmissionRequest"("runKey");

CREATE TABLE "SearchConsoleOperation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workspaceId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'running',
  "reportId" TEXT,
  "errorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "SearchConsoleOperation_project_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "Project"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SearchConsoleOperation_status_check" CHECK ("status" IN ('running', 'completed', 'failed'))
);
CREATE INDEX "SearchConsoleOperation_status_createdAt_idx" ON "SearchConsoleOperation"("status", "createdAt");
CREATE INDEX "SearchConsoleOperation_workspaceId_projectId_createdAt_idx" ON "SearchConsoleOperation"("workspaceId", "projectId", "createdAt");
