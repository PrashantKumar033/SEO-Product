# v0.4.0 — Free-first staging candidate (not a production release)

This version consolidates v0.3.0 and the registration origin patch. Both SSR websites and SQLite data remain compatible; schema migration 3 adds notification and execution-budget tables. Do not overwrite your existing database, environment, or older release. Backup before migration. Use a separate folder and restore a copy of a verified backup only if desired.

## Implemented changes
- Same-origin form validation with independent CSRF checks; cross-origin attempts rejected. Actual browser navigation must still be verified on the user's computer.
- Gemini-first SEO explanations, with text-only requests; rules remain visible when API is unavailable. No automatic fallback to OpenAI on Gemini errors. OpenAI and Perplexity disabled unless `ALLOW_PAID_AI=true`.
- Grounded Gemini visibility requires explicit `ENABLE_GEMINI_GROUNDING=true` and configured credentials. Plain responses cannot count as grounded samples. The free plan receives five Gemini-only sample requests per month if enabled. Never assume that grounding is free for a model alias; verify model-specific terms and project billing first.
- PageSpeed requests can be sent without an API key; quota and network limitations still apply. No local Lighthouse/browser crawler fallback has been implemented.
- Both queue-time and execution-time UTC-day request reservations. No refunds of failed reservations; not a monetary cap. Explicit diagnostic CLI requests are separate, not covered by worker budgets.
- Persistent, project-scoped scan completion/partial/failure and skipped-schedule notifications; CSV report downloads with formula-injection protection, plus original JSON and browser print/PDF.
- Admin shows reservation counters. New isolated systemd private-staging installer with resource caps and unique directory/port. Not run on a VPS here.

## Required local steps (Windows)
Extract to a new folder. Open it in VS Code. Use Node 22.13+ and Python 3.10+. `npm start` does not need dependencies. Copy `.env.example` to `.env` only when absent. Configure a freshly rotated Gemini key locally; never upload a real .env file. Keep `ENABLE_GEMINI_GROUNDING=false` and `ALLOW_PAID_AI=false` until explicitly approved. Run `npm test` and `npm run test:crawler`.

With the server running, open http://127.0.0.1:3000/audit. Register a test account; `npm run mail` shows local verification URL. Verify, log in and add website. Switch to Visibility and back; same project ID should remain. For a free trial of grounded visibility, first check the actual model and account quota/billing and enable grounding only if acceptable. Provider APIs may fail; the software must not invent results.

For one approved external check at a time:
```
npm run verify:live -- crawl --domain itsoftexpert.com --approve-one-check
npm run verify:live -- pagespeed --domain itsoftexpert.com --approve-one-check
npm run verify:live -- gemini-text --approve-one-check
# only after explicit grounding access and cost verification:
npm run verify:live -- gemini --approve-one-check
```

Official pricing and API docs: https://ai.google.dev/gemini-api/docs/pricing and https://developers.google.com/speed/docs/insights/v5/get-started . As of the release check, some Gemini 3+ models do not offer free-tier API grounding. Text generation and grounded search are different services. Keep Google billing disabled if no charges are acceptable. Request limits alone cannot ensure zero cost.

## Private VPS staging
The installer is optional and not a public deployment script. It requires a Linux root operator and an existing compatible Node binary. It uses a new dedicated system user, directory, systemd service and loopback-only port 4387, checks port/memory, refuses existing paths, and does not modify Nginx, DNS, global Node, existing PM2 services, Redis/PostgreSQL or existing project databases. On the shared 2-core VPS, resource caps reduce but do not eliminate resource contention. Test locally first. Never use real customer data. See `docs/PRIVATE-STAGING.md`.

## What is NOT completed
Next.js/NestJS/PostgreSQL/Prisma/Redis/BullMQ migration; cross-subdomain secure SSO; actual SMTP delivery; distributed workers; local Lighthouse isolation; public deployment, SSL and production security/load testing; live Gemini/PageSpeed/crawler acceptance; live payments. Do not remove the production guard. No deployment or API credential changes were performed on the user's systems.
