# iTSoftExpert Search Intelligence v0.4.0 — Free-first staging candidate

**NOT production ready.** This consolidated release replaces the earlier server patch, not the original architecture requirements. Read [Release 0.4.0](docs/RELEASE-0.4.0.md), [acceptance tracker](docs/ACCEPTANCE-0.4.0.md), and [private staging guide](docs/PRIVATE-STAGING.md) first. Older release information below is historical and superseded where it conflicts.

## Quick start (Windows PowerShell)

```powershell
node -v
python --version
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm start
```

Open http://127.0.0.1:3000/audit or http://127.0.0.1:3000/visibility. Register and run `npm run mail` in another terminal, then verify and log in. Use one hostname consistently. No default admin password. Node 22.13+ and Python 3.10+ required. `npm run admin -- YOUR_REGISTERED_EMAIL` after verification. API keys optional for basic HTML audit. Keep paid providers and grounding disabled by default.

---

# iTSoftExpert Search Intelligence Suite — Local Beta 0.3.0

**Two products, one account and one project.** This release extends the original Phase 0 local source with real bounded public HTML crawling, deterministic SEO checks, optional PageSpeed and AI API adapters, visibility sampling, competitors and citations, reporting, scheduled monitoring, quotas, local plan management, and Stripe test-mode billing code. It is not a production SaaS release. No external paid request, live payment or production deployment was performed during creation.

## 1. Start on Windows (PowerShell in VS Code)

Extract the ZIP into a new folder. Do not overwrite your previous project or database without a backup. Open the `search-intelligence-v2` folder in VS Code.

Requirements: Node.js 22.13+ (22.16.0 tested), Python 3.10+ (3.13.5 tested), internet/DNS access for live scans. No npm dependencies are required. The Python crawler uses only the standard library. Test accounts and local development data only.

```powershell
node -v
python --version
Copy-Item .env.example .env
npm start
```

If `.env` already exists, preserve it instead of copying over it. Linux/macOS: use `cp .env.example .env` and `python3 --version`. The worker uses `python` on Windows and `python3` elsewhere; set `PYTHON_BIN` to an executable if necessary. `npm start` reads `.env` if present. Keep `NODE_ENV` unset or development. Node may warn about experimental SQLite support.

Open these URLs (use the same hostname consistently):

- http://127.0.0.1:3000/audit — ExpertAudit AI
- http://127.0.0.1:3000/visibility — ExpertVisibility AI
- http://127.0.0.1:3000/demo/audit — illustrative demo
- http://127.0.0.1:3000/demo/visibility — illustrative demo
- http://127.0.0.1:3000/health — readiness

Change PORT in `.env` if 3000 is occupied. Run all commands in the project directory. The server binds only to loopback and refuses production mode.

## 2. Register once and add your first project

1. Open ExpertAudit, enter your authorized website domain, register a **test** account, and use a password of at least 12 characters.
2. Open a separate terminal and run `npm run mail`. Copy the verification URL into your browser. This is a private local outbox, not a real email service.
3. Log in, create a workspace, and confirm the website project and brand.
4. Switch to ExpertVisibility using the product menu. Your login, workspace and project are shared. The same project ID is used. Switch back at any time.
5. For a local admin, register and verify the test account, run `npm run admin -- your-test-email@example.com`, then visit http://127.0.0.1:3000/admin. The admin can set local test plans at `/admin/plans`.

## 3. ExpertAudit — run a real website check

In the project Overview or Website Audit page, choose a bounded page limit, check authorization, and select Start audit. Refresh the page to see queued/running/completed/partial/failed status. The free local plan allows five runs per UTC month, at most five URLs attempted per run. No AI key is required for HTML source checks. Crawl results depend on DNS, HTTPS, robots.txt, network conditions, and accessible public HTML. A failed or blocked crawl must not produce a fake score.

The crawler follows same-domain / www-alias public IPv4 HTTP(S) links, checks robots policy, pins DNS-resolved public addresses, verifies TLS, limits redirects and response size, and does not execute JavaScript or submit forms. The SEO engine checks titles, descriptions, headings, language, viewport, alt attributes, JSON-LD syntax, canonical URL validity, indexing directives, duplicate titles and observed sampled broken internal links. HTML score is a defined weighted rule score, not Google ranking or rendered performance.

Optional: set `PAGESPEED_API_KEY` for mobile/desktop PageSpeed checks. Set `OPENAI_API_KEY` and `OPENAI_MODEL` for an AI explanation of measured findings. Enable either option explicitly when queuing a scan. A model name must be supported by the API account; no model is assumed or hardcoded.

## 4. ExpertVisibility — configure API-backed tracking

1. For local testing, the admin assigns Starter, Professional or Agency through `/admin/plans` (or `npm run plan -- WORKSPACE_ID starter`). Copy the workspace ID from the admin page. No payment is taken for this local plan.
2. Set one or more provider key/model pairs in `.env`, then restart `npm start`. Keep keys server-side. OpenAI needs a model supporting the Responses API and hosted web search; Gemini needs Google Search grounding; Perplexity needs a supported search-capable chat-completions model. Credentials configured is not the same as verified connectivity.
3. Open ExpertVisibility > Prompt Tracker. Add one discovery question per line, optional branded questions, competitor entries as `Brand | domain`, market and language. Up to ten total prompts and five competitors. Do not include your brand in discovery questions.
4. Select the configured providers, save, return to Overview, explicitly approve requests and start the visibility run. Each prompt × selected provider is a separate API request. Provider charges may apply. Review status, exact saved responses, citation URLs, competitor comparison and sampled GEO opportunities. Failed requests and branded prompts are excluded from the discovery denominator.
5. Use Monitoring for daily/weekly runs while the local server is operating. Changing tracking configuration disables its previous schedule. Disable recurring scans when done. Reports can be downloaded as JSON or opened in a print-friendly page (browser Print → Save PDF).

## 5. Local billing / Stripe sandbox

Local administrator plan assignment works without Stripe. The optional Stripe adapter rejects live keys and live objects. Create monthly test-mode prices, configure `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and relevant `STRIPE_PRICE_*` values. Use Stripe CLI in test mode to forward supported checkout/subscription events to `http://127.0.0.1:3000/stripe/webhook`. Configure the Stripe test customer portal in your test account. See `docs/INTEGRATIONS.md` for event types and verification steps. Owner-only checkout, raw-body signature verification, event deduplication and server-side subscription reconciliation are implemented. The return page does not activate a plan. The Stripe adapter has fixture tests only; real test-mode connectivity, payment lifecycle and webhook delivery must still be verified. Never enter live keys/card details or publicly expose this server.

## 6. Tests

```powershell
npm test
npm run test:crawler
```

`npm test` uses temporary databases and synthetic provider fixtures; it does not make paid provider calls. Optional `python tests/visual-check.py` requires Python Playwright and Chromium. On a normal local machine, `python tests/browser-check.py` runs the full browser onboarding/switching smoke test. See `docs/TESTING.md` for exact observed outcomes. No real scan result is preloaded.

## 7. Upgrade from 0.1.0

Stop both versions. Back up your previous `data/` directory (including SQLite WAL/SHM files if present) with the server fully stopped. For test data only, copy the entire directory into the new project or set DATA_DIR to a backed-up test database. On startup, the additive schema creates new tables without resetting existing users, workspaces and projects. Keep the original backup. Do not run both server versions against one database simultaneously.

## 8. Limitations and production gate

Original target stack (Next.js/NestJS/PostgreSQL/Prisma/Redis/BullMQ/Docker) remains unimplemented. npm registry DNS is unavailable, and Docker/PostgreSQL/Redis were not installed in the creation environment. This beta retains Node/SQLite, HTML/CSS/JS and a local Python crawler plus in-process worker. The original stack is not silently substituted as a production-ready solution.

Live DNS/HTTP crawling, PageSpeed, OpenAI, Gemini, Perplexity, and Stripe test API calls were not verified in the creation environment. HTML-only crawler coverage is limited; no browser-rendered crawling, large-scale discovery, guaranteed indexing checks, keyword rankings, backlinks or search-console integration. Robots parser is a conservative bounded implementation, not a fully certified RFC 9309 implementation. No actual AI product UI/AI Overviews monitoring; measurements are API samples. No live payments, production email, production SSO across subdomains, public infrastructure or load/security audit. The worker is single-process, not a durable multi-worker production queue. Local outbox contains private verification tokens. Server request reservations are not dollar-cost limits; failed and queued requests consume quota conservatively.

Read `docs/PHASE-TRACKER.md`, `docs/INTEGRATIONS.md` and `docs/DEPLOYMENT-PLAN.md`. **Do not deploy publicly or store real customer data until the original production architecture, security review and live integrations are accepted.**

## 0.3.0 update — readiness tools

This release extends 0.2.0 without changing the local product routes or breaking the common account/project model. See [release notes](docs/RELEASE-0.3.0.md), [required inputs and verification commands](docs/INPUTS-REQUIRED.md), and [target infrastructure starter](production-foundation/README.md).

```powershell
npm test
npm run test:crawler
npm run preflight -- --dns
# Only when you explicitly approve usage and the website is authorized:
npm run verify:live -- crawl --domain itsoftexpert.com --approve-one-check
# With the local server/database initialized:
npm run backup -- data/backups/suite-test-backup.sqlite
npm run backup:inspect -- data/backups/suite-test-backup.sqlite
```

The preflight intentionally reports production as blocked. A backup contains private data and must not be shared. To rehearse restore, stop the local server, copy a verified snapshot to a new empty directory as `platform.sqlite`, set `DATA_DIR` to that directory, start local server and verify accounts/projects with test credentials; do not overwrite an existing database. Old outbox is not part of the backup; request fresh links for verification/reset. The draft infrastructure/Prisma schema has not been executed. Public deployment remains disabled. New observed tests: 16 Node + 5 Python passed; no paid/live provider or checkout verified.
