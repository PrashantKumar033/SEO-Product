# Phase 0 status — partial local foundation

| Area | Status |
|---|---|
| Two distinct responsive websites, pricing, FAQ, cross-product CTAs | Implemented |
| Public and dashboard product switching | Implemented; HTTP flow tested |
| Shared login, registration, verification, reset, logout | Implemented and HTTP tested; local email outbox only |
| Persistent workspaces, projects, role checks, invitation acceptance | Implemented and HTTP tested |
| Product entitlements | Implemented; local CLI for access changes |
| Super Admin | Local read-only tables and provisioning; no full admin CRUD/search/pagination |
| Local database | SQLite schema initialized on startup; not Prisma/PostgreSQL |
| Security foundation | Partial: scrypt, token hashes, CSRF and origin checks, sessions, role checks, local binding, input validation; not audited for production |
| NestJS / Next.js / Tailwind / TypeScript | Not implemented: dependency installation unavailable |
| Docker / Redis / BullMQ / Mailpit | Not implemented: runtime unavailable |
| Audit/visibility provider contracts and analysis engines | Planned, no real scans or calls |
| Production SSO, billing, deployment | Not implemented |
| Testing | 3 Node test groups pass; 20 offline rendered viewport checks pass; browser live navigation blocked by policy |

## Scope decisions

The two products share one server, account session and database. Development URLs use a single origin so product switching is a real navigation between pages with one session. Separate production subdomains remain proposals only. Both default local entitlements are enabled for testing; paid plans are not offered. The design is original CSS/HTML, blue/cyan and violet/indigo accents, with sample visualizations explicitly marked illustrative. No third-party API calls or actual site scanning take place. No existing iTSoftExpert code or website has been changed.

This is not the completion of the 37 acceptance cases in the original specification. Only the executed tests described in `TESTING.md` have been verified. The full target architecture, infrastructure, security review and production acceptance tests remain prerequisites for Phase 1.

**0.2.0 update:** This file documents the historical 0.1.0 foundation. See PHASE-TRACKER.md and TESTING.md for the new local-beta features and current limitations. Original target stack acceptance remains open.
