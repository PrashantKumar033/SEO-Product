# Current status — v1.0.0-rc.1

Next/React/strict TypeScript, Nest, PostgreSQL/Prisma migrations/importer, Redis/BullMQ, maintained authentication, two-host switching, premium product screens and operational templates are implemented. See PRODUCTION-VERIFICATION.md for executed checks and limitations. Public release is not approved. Historical tables below apply to the preserved v0.4 app only.

## Historical v0.4.0

See [15-item production acceptance tracker](ACCEPTANCE-0.4.0.md). Production release is blocked; historical phase status below is superseded where inconsistent.

# Phase tracker — 0.3.0

No phase is certified production complete. Local tests and actual live acceptance are different.

| Phase | Status | Remaining acceptance / work |
|---|---|---|
| 0A | Implemented locally, regression tested | Full live browser UAT and production identity migration |
| 0B | Partial; target infra/schema draft prepared | Install target dependencies; Next/Nest port, validated Prisma migration, Redis/BullMQ, SSO, production mail and browser acceptance |
| 1 | Implemented locally; crawler environment hardened | Live public crawl failed/blocked in this environment; JS rendering, isolation, scale testing |
| 2 | Local rule engine tested | Controlled live SEO benchmarks |
| 3 | Adapters hardened; verification CLI ready | PageSpeed and OpenAI actual responses; complete/incomplete handling fixtures passed |
| 4 | Audit local beta | Real crawl/performance end-to-end, full UAT |
| 5 | Verification CLI and existing adapters ready | Configured supported models and live provider responses |
| 6 | Analytics local tests passed | Actual mentions/citations benchmark; unresolved redirects and consumer/API distinction |
| 7 | Visibility local beta | Real provider scans and full user workflow acceptance |
| 8 | Sandbox implementation improved | Read-only price verification, real Stripe test lifecycle, commercial decisions, production billing |
| 9 | Not deployed; preflight and backup tooling tested | Approved staging/VPS, completed production port, email/DNS/TLS, observability, security/load/recovery tests and release approval |

Read RELEASE-0.3.0.md and INPUTS-REQUIRED.md. Do not remove the local deployment guard. See verification logs for actual results.
