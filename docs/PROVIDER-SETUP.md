# Connect PageSpeed and Gemini

Use the ignored `.env.production.local` file for the new application. Save keys privately, then restart the web/API/worker processes. Never paste keys into chat or add them to source control.

## PageSpeed Insights

1. Open [Google's PageSpeed API setup guide](https://developers.google.com/speed/docs/insights/v5/get-started).
2. Select or create your Google Cloud project. In **APIs & Services → Library**, enable **PageSpeed Insights API**.
3. Open **APIs & Services → Credentials → Create credentials → API key**. Restrict the key to the PageSpeed Insights API.
4. Save it in `.env.production.local`:

```dotenv
PAGESPEED_API_KEY=PASTE_YOUR_KEY_PRIVATELY_HERE
ENABLE_PAGESPEED=true
ALLOW_KEYLESS_PAGESPEED=false
```

5. Restart the app. The speed-test checkbox becomes available when the key is configured. Run one authorized speed test to verify the key's API access and quota; configuration alone does not prove those.

The live anonymous request checked on 3 December 2026 returned HTTP 429 with a daily quota value of zero. The app therefore requires a key by default and avoids repeating requests against that shared quota. Google supports anonymous calls in general, but they are not reliable for this automated installation. Existing failed reports remain historical; a new run is needed after setup.

## Gemini explanation and AI visibility

The API key is configured privately. The app now pins `gemini-3.5-flash-lite` and allows up to 120 seconds per AI request. Repeated findings are compacted before generating explanations. Requests are not automatically retried or sent to other paid providers.

The user explicitly enabled Google Search grounding on 3 December 2026. OpenAI/Perplexity remain disabled. Grounding and generation may incur charges according to the Google project; the app's request reservations are not monetary spending limits.

Open [active Gemini rate limits in AI Studio](https://aistudio.google.com/rate-limit?timeRange=last-28-days) using the account/project that owns the configured key. Check the selected model's RPM/TPM/RPD limits and account/model eligibility. Google's limits apply per project, not per key; another key in the same project does not reset them. Review [Google's rate-limit guide](https://ai.google.dev/gemini-api/docs/rate-limits) and account verification/billing requirements if its limits are zero. Enable billing only if you choose that account change.

The one approved live grounded request reached Google and returned HTTP 429. Working live answers and explanations are still awaiting provider quota/access acceptance. The key was accepted for model metadata; that does not prove generation quota. Do not interpret this result as an invalid key or as a measured zero visibility score.

One editable discovery question is saved for the existing website. Review it under **Questions to track**, then run another scan only after resolving the provider limit. Failed answers are excluded from the visibility percentage and preserve their safe failure reason.

## Worker isolation

The old runtime QA containers have been removed: their dispatcher was reading the customer database even though Redis used another queue name. `.cache/runtime-qa.env` now targets the separate `expert_runtime_qa` database. Create and migrate a fresh QA database before using that profile again; never copy the customer database URL into it. The source worker rejects QA/test queue names against database names that are not explicitly QA/test databases.
# Google Search Console and keyword-position setup - 7 December 2026

The new integrations are implemented and fixture-tested. Configuration is separate from successful live acceptance. No new paid provider request was made for this comparison update.

For Search Console, enable Search Console API in a Google Cloud project, configure a Web OAuth client/consent screen and authorize only `https://www.googleapis.com/auth/webmasters.readonly`. Add the intended test users or complete Google's required consent/audience review. Register the exact redirect URI shown in the project's **Google Search Console → Administrator setup details**; locally it is `http://127.0.0.1:3100/api/v1/integrations/google/callback`. Production uses the configured exact HTTPS audit origin.

Privately set `GSC_CLIENT_ID` and `GSC_CLIENT_SECRET` in the API environment. `setup:local` generates a stable private 32-byte base64 `INTEGRATION_ENCRYPTION_KEY` when absent; preserve it in private recovery backups. Replacing or losing it requires reconnecting existing Google grants unless the old key is available for a reviewed migration. The key/client secret are not passed to the web container or included in source handovers. Restart API after configuration, connect read-only from the Audit product, then explicitly select an authorized property matching the project. URL-prefix and domain-property scope are displayed in every report. [Google's web-server OAuth flow](https://developers.google.com/identity/protocols/oauth2/web-server), [Search Analytics query](https://developers.google.com/webmaster-tools/v1/searchanalytics/query), [recorded URL inspection](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect).

Search Console uses `MAX_DAILY_SEARCH_CONSOLE_REQUESTS` (default 50). Performance refresh fetches an independent summary and a 25-row breakdown, consuming two resource requests. Reporting dates are Google Pacific-time dates; final data can lag. Empty rows remain unmeasured. Disconnect removes stored tokens and preserves reports; users can additionally revoke the app in Google account permissions.

Keyword positions are an optional separate service. Configure `SERPAPI_API_KEY`, set `ALLOW_PAID_SERP=true` only after accepting that provider's usage/cost policy, assign a plan allowance and service permission, then authorize requests from **Google keyword positions**. Default paid SERP opt-in is false. `MAX_DAILY_RANKING_REQUESTS` defaults to 10; each keyword uses one customer credit and one provider request. The app never treats absent/out-of-sample positions as zero or combines organic rank with AI visibility. It does not make a second billable request just to expand AI Overview data. [SERP provider contract](https://serpapi.com/search-api), [organic result positions](https://serpapi.com/organic-results).

Content Optimizer can work from source without AI. Optional rewriting uses the existing approved Gemini text configuration (or explicitly enabled OpenAI text service); it does not enable grounding or switch providers on failure. Source-derived starting copy is clearly labeled when AI is disabled or fails. All drafts require review before HTML/copy download and manual placement.

