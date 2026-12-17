# Current production deployment plan

The target framework/database/queue migration is now implemented in `apps/` and `packages/`. Follow [the current deployment runbook](PRODUCTION-DEPLOYMENT.md), [migration/rollback](DATABASE.md), and [actual verification](PRODUCTION-VERIFICATION.md). Public deployment still requires external configuration and approval. The plan below is historical v0.4 context, not a statement that the new stack is absent.

## Historical target architecture and next steps

This is a migration plan, not a deployable production configuration.

1. On a development computer with npm registry access and Docker, initialize the requested npm-workspace monorepo with `apps/web` (Next.js/TypeScript), `apps/api` (NestJS), `apps/worker` (BullMQ), and shared database, contract and UI packages.
2. Port the original public website layouts, CSS tokens, assets and switch flow. Keep product-specific pages, common UI, and same-project navigation.
3. Convert SQLite records into a Prisma/PostgreSQL schema with migrations. Complete the requested product, plan, subscription, usage ledger, provider configuration, job, audit run, visibility run and notification models. Implement transactional data migration if retaining local test data.
4. Replace the local authentication layer and outbox with a maintained production authentication solution, secure cookies, revocation, email delivery and verified identity flows. Implement secure central OIDC-based SSO with host-specific sessions for proposed audit, visibility and account subdomains. Never share tokens in URL query strings. Configure exact redirect allowlists and production HTTPS, CSRF and CORS.
5. Add Redis/BullMQ worker with a development test job, retries, persistence and graceful shutdown. Build full versioned REST API and OpenAPI documentation. Complete admin management, pagination, filtering, entitlement and plan workflows, notifications and usage limits.
6. Implement private IP / DNS / redirect validation, DNS rebinding protection and network-level egress rules before any crawler execution. Implement provider contracts and cost limits before any live AI calls. Conduct independent security testing, accessibility checks and browser UAT. Complete the original 37 acceptance criteria and review Phase 0 before starting Phase 1.
7. Only after production readiness review: configure environment-specific URLs, DNS/TLS and reverse proxy for `audit.itsoftexpert.com`, `visibility.itsoftexpert.com` and optionally `account.itsoftexpert.com`. No DNS changes or live deployment have been made.

## 0.2.0 addendum — public deployment remains blocked

The local release adds crawler and analysis engines, in-process SQLite queue, scheduler and test-mode billing code. Do not deploy this app publicly. The required target stack remains unchanged: Next.js frontend, NestJS API, PostgreSQL/Prisma, Redis/BullMQ worker, production auth/email and deployment infrastructure. Migrate account/project/entitlement/run/tracking/schedule/usage/billing records with integrity checks and preserve tenant keys. Isolate crawler in a restricted egress network and prohibit private/link-local/metadata IPs at the network layer. Add queue concurrency, locks, retry/idempotency semantics, resource quotas and budget reconciliation. Validate all external integrations, webhook lifecycle and deployment with approved test credentials and domain ownership. Build CI, TLS, secrets management, observability, database backups, restore exercises, deletion/retention policies and independent security review. Until then the local server's loopback/production guard must remain enabled. See PHASE-TRACKER.md.

## 0.3.0 additions

`production-foundation/` contains a draft Prisma 7 target schema and local-only PostgreSQL/Redis/Mailpit Compose configuration, not a deployable application. Docker and Prisma validation blocked. `npm run preflight -- --dns` diagnoses local readiness without printing secrets. `npm run backup` and `npm run backup:inspect` provide migration/recovery preparation. `npm run verify:live` runs explicitly approved selected smoke checks. Public release gate unchanged.
