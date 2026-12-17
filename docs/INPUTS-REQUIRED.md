# Information needed from iTSoftExpert

Do not paste API keys, private SSH keys, passwords, real customer records, .env files, or database dumps into chat. Configure secrets locally in `.env` for test, then use an approved secret manager on staging/production. Share only sanitized verification output. No access to the existing live website is needed for a basic public website crawl.

## Required first — local/staging validation

| Input | What to prepare | Purpose |
|---|---|---|
| Internet-enabled development environment | Node 22.13+, Python 3.10+, Docker Desktop/Compose, npm registry connectivity | Complete target stack and run browser/integration tests |
| Google Cloud PageSpeed | Enable PageSpeed Insights API; restricted key in `PAGESPEED_API_KEY` | Measure mobile and desktop performance. A key is recommended for automation. |
| OpenAI developer project | Dedicated test project with supported web-search-capable model, billing enabled and restricted project key; set `OPENAI_API_KEY`, `OPENAI_MODEL` | AI recommendations and first live visibility provider |
| Gemini developer project | Optional second provider for comparison, API key and grounding-capable model | Gemini grounded search |
| Perplexity developer account | Optional third provider, API key and supported Sonar model | Additional search answers |
| Authorized test websites | iTSoftExpert.com plus optionally a controlled test site with seeded errors, redirects, robots rules and JS content | Live crawl verification and SEO benchmarks |
| Usage budget | Daily/monthly acceptable request count and monetary budget; provider-side alerts/limits as available | Plan capacity; app counts are not monetary caps |

One provider is enough for first AI acceptance; all three are required before advertising three-provider support. Configure only the providers selected for testing. Check models in the account's official documentation, because availability changes. The API accounts are separate from ChatGPT/Gemini consumer subscriptions.

## Commercial validation

- Stripe test account with three distinct active fixed monthly test prices, `STRIPE_SECRET_KEY` (sk_test_ only), `STRIPE_WEBHOOK_SECRET` for the test endpoint, `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_PROFESSIONAL`, `STRIPE_PRICE_AGENCY`. Run test price verification, then execute actual test checkout, payment failure, renewal, cancellation, plan change, refund policy, webhook replay and out-of-order tests. No real payment or live secret in this beta.
- Business decisions: billing currency, plan prices, included audits/pages/prompts/providers, tax/GST and invoicing requirements, trial, cancellation/refund policies, data retention and privacy/terms. Stripe is the current test adapter; Razorpay would be a separate integration if selected. Do not assume gateway availability for the business until confirmed.
- Transactional email service for production verification/reset/invite emails; sender address and DNS verification, SMTP or API credentials stored securely. Mailpit is for local tests only.

## Website and deployment information (no credentials needed now)

- Confirm proposed `audit.itsoftexpert.com`, `visibility.itsoftexpert.com`, `account.itsoftexpert.com`, or alternative hostnames. Confirm whether shared account app stays on a central host.
- Hosting provider, target OS, RAM/vCPU/storage, existing services/ports, whether a new dedicated server or isolated staging environment is available. Do not modify an existing company VPS or DNS without approval. Share sanitized `node -v`, `docker compose version`, `free -h`, `df -h`, `lscpu` output as relevant; no SSH credentials in chat.
- DNS management provider, domain ownership/authorized administrator, TLS policy. DNS records will be made only after target address and deployment plan are approved.
- iTSoftExpert SVG/PNG logo, brand colors, legal company name, support/sales email, CTA preferences; country/market and 3–5 competitor websites for visibility UAT. No client private data required.
- Main website source code is required only if you want product navigation/CTA or embedded audit form added there; provide a sanitized copy of relevant frontend files or repo access through an approved workflow. Never supply .env or credentials. The two products can work independently without editing the existing website.
- Optional future Google Search Console and Analytics OAuth access for verified properties, not needed for initial crawl and sampled AI tracking.

## First verification to run on your laptop

From the extracted root, copy `.env.example` to `.env` only if missing. Fill in keys privately. Run `npm test`, `npm run test:crawler`, `npm run preflight -- --dns`, and `npm start`. In another terminal, with authorization, run:

```powershell
npm run verify:live -- crawl --domain itsoftexpert.com --approve-one-check
npm run verify:live -- pagespeed --domain itsoftexpert.com --approve-one-check
npm run verify:live -- openai --approve-one-check
npm run verify:live -- recommendations --approve-one-check
```

Only run paid checks after approval and provider usage limits. When the second/third provider is configured, use `gemini` / `perplexity` as the mode. Use `stripe-prices` to verify test prices (not checkout or webhooks). See `INTEGRATIONS.md` for full sandbox test flow. Share only the sanitized JSON/status output, not `.env` or mail links. A passing smoke check is evidence of one request, not final acceptance.
