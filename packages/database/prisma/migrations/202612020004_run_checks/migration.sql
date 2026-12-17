UPDATE "JobExecution" SET "auditRunId" = "runId" WHERE product = 'audit';
UPDATE "JobExecution" SET "visibilityRunId" = "runId" WHERE product = 'visibility';
UPDATE "Report" SET "auditRunId" = "runId" WHERE product = 'audit';
UPDATE "Report" SET "visibilityRunId" = "runId" WHERE product = 'visibility';
ALTER TABLE "JobExecution" ADD CONSTRAINT "JobExecution_run_matches_product" CHECK (
  (product = 'audit' AND "auditRunId" IS NOT NULL AND "visibilityRunId" IS NULL AND "runId" = "auditRunId") OR
  (product = 'visibility' AND "visibilityRunId" IS NOT NULL AND "auditRunId" IS NULL AND "runId" = "visibilityRunId")
);
ALTER TABLE "Report" ADD CONSTRAINT "Report_run_matches_product" CHECK (
  (product = 'audit' AND "auditRunId" IS NOT NULL AND "visibilityRunId" IS NULL AND "runId" = "auditRunId") OR
  (product = 'visibility' AND "visibilityRunId" IS NOT NULL AND "auditRunId" IS NULL AND "runId" = "visibilityRunId")
);
