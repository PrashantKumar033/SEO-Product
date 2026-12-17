# Database migration and rollback

The active schema is `packages/database/prisma/schema.prisma`. Version-controlled PostgreSQL migrations add tenant composite foreign keys, partial active-run indexes, correct product/project run references, positive usage checks and bounded monitoring intervals. `production-foundation/` is historical.

| SQLite | PostgreSQL / handling |
|---|---|
| users | User + credential Account; compatible scrypt hashes retained; incompatible hashes require reset |
| workspaces, members, projects | Workspace, WorkspaceMember, Project, ProjectDomain; IDs, membership and archive state preserved |
| entitlements | ProductEntitlement |
| plans, billing_subscriptions | Subscription with explicit legacy-local/legacy-stripe-test source; historical billing metadata retained privately |
| runs | AuditRun / VisibilityRun, original JSON and normalized pages/issues/performance/responses/mentions/citations |
| tracking | TrackingConfiguration, TrackedPrompt, Competitor |
| schedules | MonitoringSchedule, disabled until reauthorized |
| usage_events, provider_budget | UsageLedger and ProviderBudgetReservation |
| notifications, audit_logs | Workspace-owned Notification and AuditLog |
| jobs, execution budgets, event IDs, schema versions | LegacyRecord, without resuming work |
| active invitations | Hashed, expiring WorkspaceInvitation |
| sessions, tokens, expired invitations | Excluded; request fresh links and sign in again |
| checkout_attempts | Transient sandbox checkout attempts excluded; no payment activated |

Sandbox billing is not proof of a live payment. Legacy admin flags require secure CLI reprovisioning. Dates without a timezone are interpreted as UTC. In-flight scans become cancelled, avoiding duplicate provider charges.

## Cutover

1. Stop legacy writes for final cutover; online rehearsals use the WAL-safe backup API.
2. Back up SQLite, its WAL/SHM while stopped, environment configuration and PostgreSQL privately.
3. Deploy Prisma migrations and seed catalogs into a new customer target.
4. Run `scripts/migrate-legacy.ts --source ... --snapshot NEWFILE` without `--apply`. The snapshot must not exist. Inventory checks SQLite integrity, FKs, normalized duplicate emails/domains and JSON.
5. Rehearse with `scripts/rehearse-migration.ts`. It imports the actual snapshot into an exclusively named disposable database, verifies counts and checks the original main-file hash.
6. Review counts, then add `--apply` with a NEW snapshot filename against the empty intended target. Customer records, normalized children, reconciliation and import marker commit together or roll back together.
7. Repeating the same successful snapshot fingerprint is a safe no-op. A different snapshot against an occupied target is rejected. This is a one-time atomic cutover, not a silent merge.
8. Verify accounts, roles, projects, history and quota. Reauthorize schedules and provision administrators explicitly.

Failure output is safe JSON with a status/code, without SQL values or credentials. Private count reports belong under `data/backups`.

## Rollback

Before accepting new PostgreSQL writes, stop the new processes and restart `npm run start:legacy` against unchanged SQLite. After accepting new writes, reverting to SQLite would lose them: stop ingestion and reconcile/export those writes before a recovery decision. There is no destructive automatic down migration.

Restore PostgreSQL dumps into a NEW empty database, validate counts/FKs/application behavior, then change the private connection string during a controlled cutover. Never restore over an existing customer database. `scripts/rehearse-backup.ts` dumps the local database, restores to a disposable database, reconciles counts and retains the private archive.

## December 15 additive migrations

`202612150001_phase_one_reliability` adds plan Search Console allowances, scoped admission request hashes and Search Console operation reservations. The second migration, `202612150002_phase_two_workflows`, adds project tool defaults, audit progress, a cooperative job-stop timestamp, and versioned content review decisions. Existing reports/accounts remain intact. Content source and review decisions stay scoped to the existing workflow/project access rules. Admission records store fingerprints and run references, without duplicating pasted HTML.

The local installation has ten applied migrations after this update. Backups were restored into isolated databases and all 44 pre-phase tables, then all 46 Phase 1 tables, reconciled before the respective changes. There is no automatic destructive rollback.
