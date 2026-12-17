# iTSoftExpert Search Intelligence — v1.0.0-rc.1

ExpertAudit AI and ExpertVisibility AI now run on Next.js, React, strict TypeScript, NestJS, PostgreSQL/Prisma and Redis/BullMQ. Both share accounts, workspaces and projects. This is a release candidate; public launch still requires the external acceptance gates in [verification](docs/PRODUCTION-VERIFICATION.md).

The original application, `.env` and SQLite database are preserved. Its [historical README](legacy/README-0.4.0.md) remains available. `npm run start:legacy` starts the old loopback-only server with its production guard.

## Local setup — Windows PowerShell

Use the installed Node 24 LTS, Python 3.10+ and Docker Desktop. No global Node change is needed. Use `npm.cmd` if PowerShell blocks `npm.ps1`.

```powershell
npm.cmd ci
npm.cmd run setup:local
npm.cmd run infra:up
npm.cmd run db:generate
node --env-file=.env.production.local node_modules/prisma/build/index.js migrate deploy --config packages/database/prisma.config.ts
node --env-file=.env.production.local --import tsx packages/database/src/seed.ts
npm.cmd run dev
```

Setup generates private random credentials in ignored `.env.production.local`, preserves existing values and privately copies configured provider key/model pairs from the legacy `.env`. Paid providers and Gemini grounding remain disabled by default. It never rewrites `.env` or SQLite. Seeding creates product/plan catalogs without invented results.

- ExpertAudit: http://127.0.0.1:3100/audit
- ExpertVisibility: http://127.0.0.1:3100/visibility
- Local verification/reset/invitation inbox: http://127.0.0.1:58025
- OpenAPI JSON: http://127.0.0.1:3100/api/docs-json
- Readiness: http://127.0.0.1:3100/api/v1/health/ready

Public signup is closed. The super admin creates user profiles from **User accounts** and shares their temporary credentials privately. Users verify through Mailpit, sign in, choose their own password, then open their assigned workspace or create one and add a website. Switch Product retains the authorized account, workspace and project. Measurements appear only after a scan runs. Provider availability and limits are explicit.

On a fresh installation with no accounts, create the first super admin locally after database setup:

```powershell
npm.cmd run superadmin:credentials -- your-email@example.com --create "Your full name"
```

The command prints a private credential-file path; it never prints the password. Verify the email in Mailpit, sign in at `/admin/login`, and choose your own password. On the existing installation, recover the existing verified super admin with `npm.cmd run superadmin:credentials -- existing-super-admin@example.com` (without `--create`). This rotates its password, revokes previous sessions/reset links and requires password setup. Windows credential files are restricted to the current Windows account and excluded from source packages. Delete the temporary file after setup.

Open the verification link from Mailpit's **Text** tab in your browser, then click **Verify email**. Link previews and GET/HEAD checks do not activate an account. If a link expired or was already used, enter your email on the sign-in page and select **Resend verification email**. Mailpit's Docker-side Link Check cannot reach the Windows app using its own `127.0.0.1`; its connection error does not mean the browser link is broken.

Audit reports show sample coverage and separate HTML, PageSpeed and AI availability. The page limit counts unique collected pages; redirects and failed URLs have their own bounded attempt budget. The `html-v2` score covers observed HTML and basic response headers, while advisory reviews have no score penalty. Compare history only within the same rule version. Provider failures preserve collected HTML and produce a partial run with a safe reason; unavailable scores stay unmeasured.

Start on **Overview**: choose a website, run a check, then open **Issues & fixes**. Similar findings across pages are grouped into one task; expand it for “What to do” and affected pages. Optional speed/AI checks live under the scan options, and technical details/history are expandable. **Questions to track** uses normal fields for customer questions and competitor websites. The interface keeps padding and margins at or below 30px, with labeled report cards on small screens.

## Build and verify

```powershell
npm.cmd run build
npm.cmd run typecheck
npm.cmd test
npm.cmd run test:crawler
npm.cmd run test:production
npm.cmd run test:e2e
node scripts/check-client-secrets.mjs
npm.cmd start
```

Integration/browser suites create disposable PostgreSQL databases. Browser tests use resolver-mapped local product hosts without a hosts-file change. Screenshots/traces are ignored. Stop dev before starting the compiled runtime on the same ports.

Run only one local app instance. Both `npm.cmd start` and `npm.cmd run dev` check the website/API ports before starting any service. If a port is already in use, open the existing app or stop its terminal with Ctrl+C before restarting. If an application service fails, its supervisor stops the other services, including the worker; it does not stop unrelated processes or Docker infrastructure.

## Preserve existing data

Read [migration and rollback](docs/DATABASE.md). The importer requires a new snapshot filename, defaults to dry-run, rejects occupied customer targets, checks duplicates/foreign keys/counts and commits customer records atomically. Development sessions/tokens are excluded, pending scans cancelled, and schedules disabled until reauthorized. Compatible hashes remain usable; incompatible hashes require reset. Legacy administrators need secure reprovisioning.

```powershell
node --env-file=.env.production.local --import tsx scripts/rehearse-migration.ts
node --env-file=.env.production.local --import tsx scripts/migrate-legacy.ts --source data/platform.sqlite --snapshot data/backups/NEW-pre-import.sqlite --report data/backups/NEW-pre-import.json
# Review the dry-run, then use --apply against an empty customer target with NEW backup filenames.
npm.cmd run superadmin:bootstrap -- your-verified-email@example.com
```

Bootstrap configures only the first existing, verified super admin, revokes sessions and writes an audit entry. Sign in with the existing password at `/admin/login`. In **User accounts** and **Admin accounts**, the super admin creates profiles, resends verification, disables/enables access and resets temporary passwords. User creation can also prepare an owner workspace and assign its plan. New users and admins must verify their email and choose their own password at first login. Admins can review operations and assign plans; only the super admin manages user/admin account credentials. Workspace/team roles remain separate. Invitations require an existing enabled account and never create a profile. Public signup is rejected server-side; profile input cannot set platform privileges. Existing customer accounts and reports are preserved.

## Architecture and operations

The application processes live in `apps/`; shared contracts, UI, database and analysis engines live in `packages/`. The preserved pure engines remain the tested reference behind adapters. The new application does not use SQLite for identity, queues or reports.

Read [architecture](docs/ARCHITECTURE.md), [API](docs/API.md), [security](docs/SECURITY.md), [switching](docs/PRODUCT-SWITCHING.md), [local setup](docs/LOCAL-SETUP.md) and [deployment](docs/DEPLOYMENT-PLAN.md). Production templates include dedicated services, non-superuser database roles, private networking, public-only egress, Nginx, resource limits and backups. They have not been installed on a live host.

For PageSpeed keys, Gemini quota and AI visibility setup, follow [provider setup](docs/PROVIDER-SETUP.md). Automated PageSpeed checks require a server-side API key by default. A configured AI key still needs working model/project quota. Keep runtime QA on a separate database; changing the Redis queue prefix alone does not isolate its jobs.

The comparison improvements add **Check one page**, **Content optimizer**, **Google Search Console**, and separately gated **Google keyword positions** inside ExpertAudit. Page tools accept a specific URL or pasted source, save keyword/image evidence, and support reviewed safe content export. Search Console requires a privately configured Google Web OAuth client; keyword positions require separate SERP credentials and explicit paid opt-in. Their fixture tests do not claim live provider acceptance.

Monitoring now saves its complete approved settings and authorizing member. Waiting cancellation releases reserved scan credits; completed/partial work and attempted optional-provider requests follow the visible settlement policy. Speed reports retain lab timings, diagnostics/resources and separate field data. Findings have category/severity/page filters and scope-compatible comparisons. Admins can browse paginated records; super admins edit plan limits, active website slots and reusable service templates. Owners can add member service restrictions. Current public plan cards read the edited catalog values.

Create a clean source handover with `npm.cmd run source:package`. It includes `apps/web`, `apps/api`, `apps/worker`, shared packages, the lockfile and `.env.example`, and excludes private configuration/data, dependencies and generated builds. Each archive contains a SHA-256 source manifest. Transfer needed private settings/backups separately. Keep `npm run dev` / `npm start` as the active runtime; historical SQLite commands remain legacy-only.

Production SMTP, DNS/TLS/hosting, paid billing, live provider/model acceptance, legal/retention decisions and launch approval remain external gates. Paid AI is opt-in; Gemini text can fall back to rules. API samples are not universal consumer rankings. Rendered analysis requires an explicitly enabled isolated browser worker and stays disabled on ordinary workers.

Current administration: `/admin/users` (customer profiles), `/admin/admins` (admin credentials), `/admin/workspaces` (plans/access), `/admin/services` (limits/templates), `/admin/activity` (jobs/audit trail), `/admin/connections` (super-admin setup). See [Phase 1 and 2 improvements](docs/PHASE-1-2-IMPROVEMENTS.md) for source review, defaults, credits and cooperative crawl stops.
