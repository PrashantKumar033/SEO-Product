ALTER TABLE "Project" ADD COLUMN "toolDefaults" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "AuditRun" ADD COLUMN "progress" JSONB;
ALTER TABLE "JobExecution" ADD COLUMN "cancelRequestedAt" TIMESTAMP(3);
ALTER TABLE "WorkflowRun" ADD COLUMN "contentReview" JSONB;
ALTER TABLE "WorkflowRun" ADD COLUMN "reviewVersion" INTEGER NOT NULL DEFAULT 0;
