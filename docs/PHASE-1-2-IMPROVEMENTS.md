# VK comparison follow-up — 15 December 2026

This tracks the two improvement phases agreed after reviewing the separate `SEO TOOLs-by-VK` application. Its original source remains unchanged. These phase names are independent of the historical project phase numbers.

## Phase 1

- Client requests have bounded deadlines and cancellation, actionable rate-limit messages, and protected-session expiry handling. Scan, page-tool and Search Console admission uses request IDs. Retrying an ambiguous response with the same settings recovers the existing operation; a new acknowledged submission gets a new ID. Only hashes and IDs are retained in browser session storage, for up to 24 hours; page source and credentials are excluded. The server checks actor, workspace, project, purpose and normalized input before replaying an admission. There is no automatic paid POST retry.
- Search Console workspace credits are separate from shared provider safety limits. A saved performance report (including a request for the next rows), sitemap refresh or inspection uses one credit. A performance report can make multiple Google requests. Failed operations release workspace reservations; stale interrupted operations are released by worker cleanup. Connection/property setup does not use measurement credits. Shared provider reservations are conservative and are not refunded.
- The super admin has `/admin/connections` for configuration presence, explicit server opt-ins, local service health, last recorded attempt, last recorded success and daily limits. Refresh reads local state and saved history; it never makes a provider request or reveals private values. Historical success does not establish current provider quota.

## Phase 2

- Content drafts retain the captured source snapshot and stable IDs for up to six simple text sections. Each section has original/suggested text and a saved apply/skip decision. Title and quoted meta-description content can also be reviewed. Unmatched/complex sections remain unchanged. Reviewed edits use validated source offsets; concurrent edits require the current review version. Unknown IDs, changed snapshots and overlapping edits are rejected. Existing drafts retain their earlier manual-copy export flow.
- HTML export is a **reviewed, inert snapshot**, suitable for manual review and placement. Passive layout and inline styles remain. Scripts, forms, embeds, links and external resource loads are disabled. It is not a deployable reproduction of a live website. Preview uses a sandboxed frame with desktop/tablet/mobile widths. Saved decisions govern HTML and Markdown exports; downloading publishes nothing.
- Audit reports add per-page/category evidence with passed checks, findings and not-checked states. `html-v2` scoring and advisory weights are unchanged. Syntax checks do not certify indexing, rich-result eligibility or unvisited links. Ranking snapshots show exact-page and best same-host domain positions separately, plus safe clickable AI Overview citations. Other subdomains remain separate. Missing positions remain unmeasured; AI-answer visibility is a distinct product measurement.
- Shared project defaults persist the page URL, up to ten keywords, country, language and device. Saving defaults starts no job and uses no credits. Defaults fill new tool forms; existing checks keep their saved inputs. Viewers can read but cannot edit defaults.
- Administration has separate overview, customer profiles, admin accounts, workspaces/plans, limits/services, jobs/audit trail and connections sections. Super-admin-only actions remain protected by API authorization. Public signup remains closed.
- Running website audits publish observed page counts and stage updates. A stop request is cooperative: an in-flight bounded crawl/provider request may finish, then subsequent optional work is skipped. Collected evidence is retained. Stops without usable evidence or provider attempts release scan credits; retained useful results or attempted provider work are charged once. Waiting scans retain their immediate-cancel behavior. Running AI-visibility and page-tool jobs retain their existing behavior; this feature covers website crawl audits.
- Search Console also supports country, device and search-appearance breakdowns, following the [official Search Analytics query contract](https://developers.google.com/webmaster-tools/v1/searchanalytics/query). These require an authorized Google connection and consume the same measurement credits.

## Local operation

After pulling/installing this source, stop the previous application instance, start Docker Desktop, then run:

```powershell
npm.cmd run infra:up
npm.cmd run db:migrate
npm.cmd run build
npm.cmd start
```

Open `http://127.0.0.1:3100/admin` for administration and `http://127.0.0.1:3100/app/audit` for the workspace. Use the existing credentials. These changes do not reset passwords or promote accounts. Do not start a second instance on ports 3100/4100.

PageSpeed/GSC/SERP integrations still need their private provider configuration and relevant opt-ins. Read `/admin/connections` for setup steps and official links. These changes do not create provider credentials, increase provider quota, or authorize external paid requests. Direct Google browser scraping, CAPTCHA workflows and expanded crawl bounds are outside these phases.

## Verification

The additive migrations were rehearsed against isolated databases and applied locally after verified backup/restore reconciliation. No existing credentials were changed. See [the final verification entry](verification/2026-12-15-phases/README.md) for test totals and remaining live-provider acceptance.
