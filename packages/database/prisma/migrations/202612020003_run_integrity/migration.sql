-- AlterTable
ALTER TABLE "JobExecution" ADD COLUMN     "auditRunId" TEXT,
ADD COLUMN     "visibilityRunId" TEXT;

-- AlterTable
ALTER TABLE "Report" ADD COLUMN     "auditRunId" TEXT,
ADD COLUMN     "visibilityRunId" TEXT;

-- AlterTable
ALTER TABLE "SwitchGrant" ADD COLUMN     "workspaceId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "AuditRun_workspaceId_projectId_id_key" ON "AuditRun"("workspaceId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "VisibilityRun_workspaceId_projectId_id_key" ON "VisibilityRun"("workspaceId", "projectId", "id");

-- AddForeignKey
ALTER TABLE "JobExecution" ADD CONSTRAINT "JobExecution_workspaceId_projectId_auditRunId_fkey" FOREIGN KEY ("workspaceId", "projectId", "auditRunId") REFERENCES "AuditRun"("workspaceId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobExecution" ADD CONSTRAINT "JobExecution_workspaceId_projectId_visibilityRunId_fkey" FOREIGN KEY ("workspaceId", "projectId", "visibilityRunId") REFERENCES "VisibilityRun"("workspaceId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_workspaceId_projectId_auditRunId_fkey" FOREIGN KEY ("workspaceId", "projectId", "auditRunId") REFERENCES "AuditRun"("workspaceId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_workspaceId_projectId_visibilityRunId_fkey" FOREIGN KEY ("workspaceId", "projectId", "visibilityRunId") REFERENCES "VisibilityRun"("workspaceId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwitchGrant" ADD CONSTRAINT "SwitchGrant_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwitchGrant" ADD CONSTRAINT "SwitchGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwitchGrant" ADD CONSTRAINT "SwitchGrant_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SwitchGrant" ADD CONSTRAINT "SwitchGrant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
