# Production gap analysis — 2 December 2026

**Completion update:** the new stack, migration, authentication/switching, worker, UI and local acceptance work below have been implemented and verified. See [PRODUCTION-VERIFICATION.md](PRODUCTION-VERIFICATION.md) for actual outcomes, cutover status and remaining external/commercial gates. The tables below retain the original audit and acceptance plan rather than replacing historical evidence with unqualified production-ready claims.

The supplied completion attachment ends during section 6 at `8. Return`. Requirements beyond that point were not supplied. The original Phase 0 specification remains a reference. No production acceptance is inferred from old logs.

## Baseline observed before changes

Node 24.18.0 and Python 3.14.6: **25 Node tests and 5 Python tests passed**. PowerShell blocks npm.ps1; use npm.cmd. Docker Desktop was installed but stopped; registry access requires sandbox network permission. There is no Git repository in this checkout, so a commit cannot be made. A dependency lockfile will be maintained.

Working: shared local accounts, verification/reset, workspaces/members/invitations, projects, entitlement checks, same-project switching, bounded SSRF-resistant Python crawl, deterministic SEO scoring, opt-in provider adapters, usage budgets, monitoring, notifications, JSON/CSV/print reports, Stripe sandbox fixtures and WAL-safe backups.

Missing at baseline: Next/React/strict TypeScript, Nest REST/OpenAPI, PostgreSQL/Prisma migrations/importer, Redis durable workers, actual browser acceptance, transactional email, production host-specific authentication, resource isolation, automated production backups and operational readiness.

Security/architecture: legacy has an intentional production guard, loopback listener, process-local rate limiting and worker; session cookies are development-only. Do not remove that guard. Draft Prisma schema lacks normalized analysis records and has not been executed. Legacy billing is test-only; it cannot be silently promoted to live billing. Customer reports/outbox/database and credentials must remain ignored.

## Implementation and acceptance

| Module | Implementation plan | Acceptance |
|---|---|---|
| Preservation | Keep original app/data paths; run baseline and regression | Original 25 Node and 5 crawler tests stay green; no source database writes by importer |
| Database | Complete relational Prisma schema, versioned SQL, isolated PostgreSQL | Validate/generate/deploy, foreign keys/tenant keys; rollback and restore documented |
| Migration | WAL-safe snapshot, read-only inventory, dry-run, atomic import/reconciliation | Import a copy, detect duplicates/orphans, repeat safely, exclude active sessions/tokens; original file unchanged |
| Identity | Better Auth + Prisma, verified email, password reset/revoke, exact origins, CSRF | Real browser register/verify/login/reset; forged origins, missing CSRF, public admin escalation rejected |
| Teams | Workspace membership/roles, invitation and member actions | Foreign workspace/project denied; viewer writes denied; last owner protected |
| Switching | Shared identity/project with host-specific cookies and one-use POST handoff | Both directions preserve account/workspace/project; ticket replay and wrong destination denied |
| API | Nest REST + Zod contracts + OpenAPI | Strict typecheck/build; authenticated and unauthorized HTTP tests |
| Jobs/engines | Transactional outbox and BullMQ worker, persisted results, budget gates | Process/retry/failure tests on actual Redis/PostgreSQL; no fabricated or paid default results |
| Web | Two Next themes, shared accessible components, reports/tables/charts | Browser flows and overflow checks at 360/390/768/1024/1440/1920; reduced motion |
| Operations | Compose, Nginx, Docker services, backups, health, logs | Isolated services healthy; backup/restore rehearsal; no existing services overwritten |

## External acceptance gates

Real provider account/model/grounding and quota acceptance, production SMTP/domain delivery, DNS/TLS, hosting capacity, approved payment configuration, independent security/load review and explicit production deployment approval. Paid providers stay disabled by default. Detailed executed outcomes and unresolved implementation limits are recorded in PRODUCTION-VERIFICATION.md; this plan alone does not mean completion.
