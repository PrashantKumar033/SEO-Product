# Production acceptance tracker — 0.4.0

The 15 original acceptance items are NOT all complete. The following distinguishes tested local behavior from live/production acceptance. No green production acceptance mark is given solely for a fixture test.

| # | Requirement | Evidence / outstanding gate |
|---|---|---|
| 1 | Production architecture | BLOCKED: application remains Node HTTP/SQLite/Python; PostgreSQL/Prisma schema draft and Compose infrastructure exist, but no Next/Nest migration or Redis/BullMQ integration. Registry DNS failure and Docker unavailable in build environment. |
| 2 | Premium website UI | Local two product sites retained. 30 offline viewport checks at 360/390/768/1024/1440px passed, including menu interactions. Human acceptance outstanding. |
| 3 | Authentication | Origin/CSRF regression patch consolidated. Local HTTP registration, verification, login, reset, RBAC pass. Browser registration, real SMTP and production auth pending. |
| 4 | Product switching | Same local session and project verified via HTTP. Cross-subdomain SSO not implemented. |
| 5 | ExpertAudit engine | HTML crawler and SEO rules, keyless PageSpeed adapter, Gemini explanations with rule-based fallback. Worker flow fixture tested. Live crawl/performance and rendered-browser analysis not verified. |
| 6 | ExpertVisibility engine | Grounded Gemini adapter, exact-phrase brand and direct-domain citation tracking, historical samples. Text-only answers excluded. Fixture tests pass; real grounded responses and citation-host resolution limits remain. |
| 7 | Free-first architecture | Implemented and fixture-tested: paid providers opt-in, Gemini text first, explicit grounding opt-in, PageSpeed key optional, daily reservations. No guarantee of free provider usage. Local Lighthouse fallback not implemented. |
| 8 | Automation | Local sequential worker, daily/weekly schedules, persistent scan/skipped-schedule notifications. Fixture tests pass. Distributed durable queue and external notifications pending. |
| 9 | Reporting | JSON, CSV and browser print-to-PDF. Tenant access and CSV escaping tests pass. Automatic branded PDF generation and commercial report acceptance pending. |
| 10 | Super Admin | Local accounts/workspaces/jobs/plans, reservations and audit logs. Production administrative UX/RBAC review pending. |
| 11 | Commercial features | Plan limits and Stripe TEST mode. No live charges, actual sandbox lifecycle not verified. |
| 12 | Security testing | Local origin/CSRF, role/tenant, crawler URL protection, subprocess secret exclusion, CSV tests pass. Production security review, external network isolation, load and abuse testing pending. |
| 13 | Complete browser testing | BLOCKED: Chromium reports ERR_BLOCKED_BY_ADMINISTRATOR for localhost navigation. Offline renders do not count as browser E2E. |
| 14 | Production deployment | Private systemd staging installer syntax checked, never executed on VPS. Public HTTPS deployment remains blocked by guard. No DNS or Nginx changes made. |
| 15 | Final acceptance | BLOCKED: real provider calls, real website audit, customer flow, production stack and launch gates not yet passed. |

## Executed verification
- `npm test`: 25 tests passed, 0 failed (includes actual local HTTP requests and injected worker fixtures).
- `npm run test:crawler`: 5 tests passed.
- `python tests/visual-check.py`: 30 offline Chromium renders passed, menu interaction and zero uncaught JS errors.
- `python tests/browser-check.py`: blocked at first navigation by administrator policy.
- `bash -n deployment/install-private-staging.sh`: passed syntax check only.
- `npm ping --fetch-retries=0 --fetch-timeout=5000`: failed EAI_AGAIN for registry.npmjs.org.
- No user credentials were used or packaged; no paid requests sent, no VPS changes made.

## Before public release
Run the original specification's remaining acceptance suite on an internet-enabled system. Configure freshly rotated credentials locally; run live crawl, PageSpeed and Gemini text smoke checks; verify grounded search separately only when billing/quota acceptable. Migrate to the required frameworks and data services, test the migration with isolated data, establish secure host-specific SSO, real transactional email, browser tests, operational security, resource tests, payment and legal decisions. Public production guard must remain until these are completed.
