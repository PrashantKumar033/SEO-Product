# Release-candidate architecture

The active application uses Next.js App Router web/BFF, NestJS REST API and a separate BullMQ worker. PostgreSQL/Prisma stores shared identity, tenants, projects, analysis, quota, schedules and reports. Redis stores queue state, authentication rate counters and worker heartbeat. These three processes form a modular monorepo rather than separate product databases or many microservices.

The browser uses same-origin APIs. The BFF checks Host and adds a private proxy key. Nest checks exact origin, signed CSRF, Better Auth sessions, strict Zod input, tenant membership, roles and entitlement. Transactional scan admission persists usage, run and JobExecution together; the worker dispatches this outbox with stable IDs and atomically stores results/notifications. Completed deliveries are idempotent. Interrupted provider work fails for review to prevent duplicate charges.

Shared packages contain contracts, UI, database, crawler, SEO, performance, visibility, scoring, AI and reporting. Pure preserved engines remain the tested reference behind adapters. Cheerio, guarded Playwright/Lighthouse, normalized analysis records and the durable queue extend them. AI explains measured evidence; it does not invent findings or scores.

Two brands share accessible controls while retaining blue/cyan and violet/indigo identities. Charts require saved measurements. Switching uses the same project and host-specific first-party session handoff when origins differ.

Local/production Compose, internal networks, public-only egress proxy, resource limits, non-superuser database roles, Nginx and backup templates are included. Public deployment remains gated by the external checks in PRODUCTION-VERIFICATION.md.

## Preserved v0.4.0 architecture

The following describes only `npm run start:legacy`:

`src/server.mjs` handles HTTP, sessions, authorization and persistent operations. `src/views.mjs` implements two product-specific public pages and dashboard templates, one design system, and same-project switch links. `src/db.mjs` initializes SQLite with foreign keys and a schema version. `src/security.mjs` handles validation and password/token helpers; `src/mail.mjs` writes local development emails. `public/` contains the shared CSS and client-side interactions. `scripts/` contains local operator tools. `tests/` contains integration and visual test scripts.

Product routes `/app/audit/projects/:id/overview` and `/app/visibility/projects/:id/overview` use the exact same project ID, independently enforce membership and entitlement checks, and share the single local session cookie. An unauthorized workspace/project lookup is rejected. Product switching is navigation, not copying data.
