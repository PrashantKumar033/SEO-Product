# v0.4.0 update

See [Release 0.4.0](RELEASE-0.4.0.md). Gemini text is preferred; paid providers and grounding are explicit opt-in; PageSpeed key optional. Old instructions below are historical. Never enable billing to test free-tier behavior.

# Integration setup (local test environment only)

Use `.env.example`, keep secrets in a private `.env`, restart after changes. Use restricted provider keys where available and configure provider-side spend limits. The default server limits reserve 30 AI requests and 30 PageSpeed requests per UTC day. Requests reserved in a prior day can execute later, so these are admission limits, not precise provider-side spend limits. Monthly usage counts are UTC-based and include failed/queued work. No keys are included in this ZIP.

## External services

- OpenAI: `OPENAI_API_KEY` + `OPENAI_MODEL`, use a currently supported model with Responses API web search. AI recommendations call Responses without the search tool. Reference: https://developers.openai.com/api/docs/guides/tools-web-search
- Gemini: `GEMINI_API_KEY` + `GEMINI_MODEL`, choose an API model with Google Search grounding. Reference: https://ai.google.dev/gemini-api/docs/google-search
- Perplexity: `PERPLEXITY_API_KEY` + `PERPLEXITY_MODEL`, use a supported search-capable model. Reference: https://docs.perplexity.ai/
- PageSpeed: `PAGESPEED_API_KEY`. Reference: https://developers.google.com/speed/docs/insights/v5/get-started

Model names are configuration inputs because availability depends on the account and changes over time. Sampled API responses do not reproduce consumer AI search surfaces or rankings. Geography/language are prompt parameters, not guaranteed actual location settings. Direct citation host counts do not resolve tracking redirects.

## Stripe test-mode setup

1. Set only `sk_test_...` secret, test monthly price IDs (`price_...`), and `whsec_...` webhook signing secret. Use Stripe test mode and the test customer portal. Live keys/objects are rejected.
2. With the app running and Stripe CLI installed, use `stripe listen --forward-to http://127.0.0.1:3000/stripe/webhook --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted`. Copy the CLI signing secret to `.env`, restart app. Do not expose loopback or disable signature verification.
3. On a workspace owner's project, Billing > Stripe sandbox > choose configured test plan. Use Stripe's documented test payment methods only. Do not use real card details. Checkout attempts use a stable idempotency key. Plan activation comes from server-side signed events plus subscription retrieval, never the success redirect.
4. Verify the plan and usage after successful test events; check cancellation and expiry, and duplicate/tampered events. The test customer portal needs configuration in Stripe. The local adapter is not certified for every lifecycle edge case (including portal-driven plan changes, delayed or out-of-order events, retries after an expired idempotency window). Do not enable real payments.

References: https://docs.stripe.com/api/checkout/sessions/create ; https://docs.stripe.com/webhooks/signature ; https://docs.stripe.com/api/subscriptions/retrieve
