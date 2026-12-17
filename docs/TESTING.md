# Current verification

Admin console refresh (17 December 2026): `admin-design.spec.ts` checks all seven admin sections at 360, 390, 768, 1024, 1440 and 1920px. It verifies the 30px spacing limit, readable heading sizes, document overflow, mobile navigation/Escape/focus, connection filters and service setup dialogs. It also verifies that local status refresh creates no provider attempts or provider-budget reservations. Five selected browser regressions cover this design, staff/customer credentials, first-password setup, permissions and plan/template controls. Private visual captures are saved under `screenshots/admin-redesign`.

```powershell
npm.cmd run test:e2e -- admin-design.spec.ts admin.spec.ts managed-accounts.spec.ts improvements.spec.ts phases.spec.ts --grep 'admin design|super admin alone|closed signup|super-admin plan|super-admin connections'
```

The [December 15 Phase 1/2 verification](verification/2026-12-15-phases/README.md) records 41 Node, 15 crawler, 41 integration tests and all 11 distinct browser flows, including targeted rechecks.

Read [PRODUCTION-VERIFICATION.md](PRODUCTION-VERIFICATION.md) for the current release candidate. Commands are `npm test`, `npm run test:crawler`, `npm run test:production`, `npm run test:e2e`, `npm run typecheck`, `npm run build` and `node scripts/check-client-secrets.mjs`. PostgreSQL/Redis/Mailpit must be running. Windows can use npm.cmd. Integration/browser tests create disposable databases and resolver-map the product hosts inside Chromium only.

The following reports are historical evidence for the preserved legacy application.

## Verification report — 0.2.0

## Executed checks

- Node.js 22.16.0, Python 3.13.5.
- `npm test`: 10 test groups passed (no failures). Includes auth/onboarding/roles, shared project switching, report endpoints, tracking input validation, scheduling, quota/queue, deterministic SEO and visibility math, provider response fixtures and fixed-endpoint request construction, Stripe signature and test subscription reconciliation fixtures.
- `npm run test:crawler`: 5 passed. Standard-library HTML parser, robots policy, sitemap/link discovery, private/mixed DNS rejection, redirect precheck and blocked policy failure handling. No public network needed.
- `python tests/visual-check.py`: 30 offline-rendered viewport checks passed (360, 390, 768, 1024, 1440 px × home/dashboard/report × 2 products); zero horizontal overflow and zero uncaught JS errors. Menus tested. Report previews contain explicitly labeled synthetic QA fixtures, not live scan results.
- `python tests/browser-check.py`: BLOCKED on first live navigation (`net::ERR_BLOCKED_BY_ADMINISTRATOR` at localhost). HTTP integration tests passed; browser end-to-end acceptance is not complete.
- npm registry and public DNS lookup unavailable; Docker/PostgreSQL/Redis absent. No real external crawl, provider calls, Stripe sandbox transaction or deployment was verified. Production build on requested stack was not executed.

No test result here constitutes a production security certification. Original 0.1.0 evidence remains historical in `docs/verification/node-tests.txt`.

## 0.3.0 regression

Ran `npm test` (16/16), `npm run test:crawler` (5/5). New tests cover bounded JSON, complete PageSpeed category validation, secret-free crawler environment, WAL-safe verified backups, explicit live verification opt-in and Stripe plan-change authorization. Existing integration tests cover both routes, shared login/workspace/projects, switching and access controls. No new browser/visual tests executed. Preflight DNS failed for npm and providers; Docker unavailable, no configured credentials. Bounded iTSoftExpert live crawl returned no measured pages. Logs in `verification/` reflect actual outcomes; no paid API or real Stripe transaction ran.
