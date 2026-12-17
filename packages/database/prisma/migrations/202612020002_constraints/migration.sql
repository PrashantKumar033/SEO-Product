-- Tenant FKs are in the generated initial migration. These checks are PostgreSQL-specific.
CREATE UNIQUE INDEX "AuditRun_one_active_per_project" ON "AuditRun" ("projectId") WHERE "status" IN ('queued', 'running');
CREATE UNIQUE INDEX "VisibilityRun_one_active_per_project" ON "VisibilityRun" ("projectId") WHERE "status" IN ('queued', 'running');
ALTER TABLE "UsageLedger" ADD CONSTRAINT "UsageLedger_positive_units" CHECK (units > 0);
ALTER TABLE "ProviderBudgetReservation" ADD CONSTRAINT "ProviderBudgetReservation_positive_units" CHECK (units > 0);
ALTER TABLE "MonitoringSchedule" ADD CONSTRAINT "MonitoringSchedule_valid_interval" CHECK ("intervalDays" IN (1, 7));
ALTER TABLE "WorkspaceInvitation" ADD CONSTRAINT "WorkspaceInvitation_no_owner" CHECK (role <> 'owner');
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_nonnegative_limits" CHECK ("auditLimit" >= 0 AND "visibilityLimit" >= 0 AND "pageLimit" > 0);
