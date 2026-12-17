# Release 0.3.0 — production-readiness preparation

This is an updated local beta, not a production-ready release. Based on v0.2.0, preserving both sites, same-account/project switching and existing data model. No DNS changes, real customer data imports, paid API requests or public deployment were performed.

## Implemented and tested in this release

- Bounded streaming reads for AI/Stripe JSON, and validation of all four Lighthouse category scores before accepting a PageSpeed measurement. Incomplete or runtime-error results remain errors.
- Crawler subprocess receives an allowlist of environment variables rather than application secrets.
- Stripe test-only reconciliation permits a change to an explicitly configured, unique monthly price only for an already reconciled subscription and matching customer. Initial checkout must still match its original price. Single-process reconciliation is serialized; distributed locking and actual Stripe lifecycle acceptance remain outstanding.
- Explicit opt-in smoke checks (`npm run verify:live`) for the crawler, PageSpeed, OpenAI/Gemini/Perplexity grounded answers, recommendation generation, and read-only Stripe test price lookup. These checks run separately from workspace quotas and must never be exposed as public routes or scheduled; they may incur costs. Each invocation performs only the selected check: up to three HTML pages plus robots/sitemap, two PageSpeed strategies, one AI request, or three read-only price requests. No secret values or raw external error bodies are printed.
- Preflight checks Node/Python, Docker, presence of configuration, request limits and optional DNS resolution. CONFIGURED means present, not validated credentials. It deliberately exits nonzero while the production gate is blocked.
- Consistent SQLite backup using the backup API (including WAL writes), integrity and foreign-key validation; read-only backup inventory for migration preparation. Backup files contain private data; keep offline and never upload them to public repos. Restoration drill must use a new local data directory.
- Target infrastructure starter: local-only PostgreSQL/Redis/Mailpit Compose and Prisma 7 schema draft. YAML was parsed and loopback bindings inspected; Docker and Prisma execution were not possible. This is not a finished framework port.

## Observed test evidence

`npm test`: 16/16 passed (includes existing auth, report authorization, shared projects, fixtures and new regression tests). `npm run test:crawler`: 5/5 passed. No full live browser UAT or new responsive visual test run this release; existing v0.2.0 screenshots retained. `scripts/preflight.mjs --dns`: Docker and registry/provider DNS failed; all external credentials absent. `scripts/verify-live.mjs crawl --domain itsoftexpert.com --approve-one-check`: no measured pages, failed/blocked. No actual payment checkout or provider request attempted. See verification logs.

## Release gate

The server intentionally binds to 127.0.0.1 and refuses NODE_ENV=production. Do not remove these controls to force a launch. The full requested Next.js/NestJS/PostgreSQL/Prisma/Redis/BullMQ port, production identity/SSO and mail, isolated browser-capable crawler, distributed jobs and quotas, provider acceptance, billing lifecycle, independent security/load tests, backup restore exercise, monitoring, DNS/TLS and authorized deployment remain open.
