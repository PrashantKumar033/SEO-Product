# Release-candidate REST API

Nest OpenAPI JSON through the BFF: `/api/docs-json`; Swagger UI on the private API listener: `http://127.0.0.1:4100/api/docs` in local development. Better Auth owns `/api/auth/...` and its generated auth schema. Application routes below have prefix `/api/v1`. Use the BFF and shared client helper; GET `/csrf` sets a signed HttpOnly cookie and returns the token required in `x-csrf-token` for mutations.

| Resource | Routes |
|---|---|
| Identity | GET `/session`, `/account/sessions`; DELETE `/account/sessions/:id` |
| Email confirmation | POST `/account/verify-email` with `{ "token": "..." }`; exact origin and CSRF required, no session required |
| Workspace | GET/POST `/workspaces`; PATCH `/workspaces/:id` |
| Team | GET `/workspaces/:id/members`; PATCH/DELETE `/workspaces/:id/members/:userId` |
| Invitations | POST `/workspaces/:id/invitations`, `/invitations/accept` |
| Projects | GET/POST `/projects`; GET/PATCH `/projects/:id` |
| Analysis | POST `/projects/:id/runs`, `/projects/:id/tracking`, `/projects/:id/schedule` |
| Reports | GET `/projects/:id/reports/:runId?product=audit&format=csv` or default JSON |
| Products | GET `/products`, `/providers`; POST owner-only `/workspaces/:id/entitlements` |
| Switching | POST `/switch/prepare`; exact-origin form POST `/switch/consume` |
| Admin | GET `/admin`; POST `/admin/workspaces/:id/plan` |
| Super admin | GET/POST `/admin/admins`; PATCH `/admin/admins/:id/status`; POST `/admin/admins/:id/password`, `/admin/admins/:id/verification` |
| Operations | GET `/health/live`, `/health/ready` |
| Public allowances | GET `/catalog/plans` uses current edited plan values |
| Paginated catalogs | GET `/catalog/projects`, `/catalog/workspaces`, `/admin/catalog/:resource`; query `page`, `limit` (1–100), `q`, optional run `status` |
| Full history and updates | GET `/projects/:id/history?product=audit`, `/workspaces/:id/notifications`; paginated `{items,total,page,limit}` |
| Scan cancellation | POST `/projects/:id/runs/:runId/cancel`; immediate waiting cancellation, or cooperative stop for a running website audit with observed partial results and actual credit settlement |
| Page/content/ranking tools | GET `/projects/:projectId/tools/setup`; GET/POST `/projects/:projectId/tools/runs`; GET `/.../runs/:runId`; POST `/.../cancel`, `/.../review`; GET `/.../export?format=json|html|md` |
| Search Console | GET `/projects/:id/search-console`; POST `/.../connect`, `/.../property`, `/.../analytics`, `/.../sitemaps`, `/.../inspect`, `/.../disconnect`; GET `/.../properties`, `/.../reports` |
| Google callback | GET `/integrations/google/callback`; exact same signed-in session, expiring one-use state and PKCE required |
| Service policies | GET `/admin/service-settings`; super-admin POST `/admin/plans/:code`, `/admin/access-templates`, `/admin/workspaces/:id/services`; PATCH `/admin/access-templates/:id` |
| Member service restrictions | Owner-only POST `/workspaces/:id/members/:userId/services` with `{blockedTools:[...]}` |
| Provider verification metadata | GET `/projects/:id/provider-status`; configuration and actual last attempt/success remain separate |

Authentication uses Better Auth's email signin/signout, verification, reset, password change, profile and session contracts. Public signup is disabled in the provider and rejected by the auth hook; `/register` redirects to customer sign in. Only a fresh, ready super admin can POST `/api/v1/admin/users` with name/email/temporaryPassword and optional workspaceName/planCode. User status, temporary-password reset and verification resend use `/api/v1/admin/users/{id}/status`, `/password` and `/verification`; listings use the paginated `admin/catalog/customers` endpoint. Inputs are strict and cannot set role, verified status, disabled status or bypass password setup. Admin endpoints remain separate. Ordinary mutations require exact origin and CSRF. Switching has its own constrained one-use protocol.

Platform roles are `user`, `admin`, `super_admin`, independent of workspace roles. Admins can read the operations overview and assign plans. Only super admins manage platform admins. Create accepts `{name,email,temporaryPassword}` and always creates an unverified admin requiring password setup; role overrides are rejected. Password reset accepts `{temporaryPassword}`; status accepts `{disabled}`. These mutations require a session created within the last hour. Responses contain account metadata and email delivery status, never passwords or hashes. Super admins cannot be disabled/reset/promoted through these routes.

New admins verify their email, sign in at `/admin/login`, and change their temporary password through maintained `/api/auth/change-password`. All application operations except GET `/session` are blocked until setup completes. Successful setup revokes all sessions and requires a new sign in. Disabling an admin blocks login and invalidates existing sessions. Resetting a temporary password also invalidates existing password reset links. GET `/session` includes `platformRole` and `mustChangePassword`.

GET/HEAD `/api/auth/verify-email` redirects to the `/verify` confirmation page without consuming the token. Newly sent emails point directly to that page. Explicit confirmation delegates to Better Auth through the protected POST endpoint; expired, superseded or replayed tokens return 400. Provider/storage outages return 503.

Collections are bounded; dashboard history returns the latest 20 runs. Report authorization checks workspace/project/product/run together. JSON/CSV exports and browser print/save-PDF are available; automated commercial PDF generation is not claimed. Safe errors use `{error: message}` with 400/401/403/404/409/429/503 as applicable; credentials and raw database/provider errors are omitted.

Schedules persist page limit, start URL, maximum link depth (0–5), speed, AI and isolated homepage-browser options, plus the authorizing member. Visibility schedules snapshot the approved tracking set. Execution rechecks active membership, service/product access, exact saved options, plan allowances and provider budgets. Unavailable settings are skipped with a stored reason; they are not replaced with defaults. Updating tracking disables its schedule until reviewed again.

Credits are reserved at admission. Pre-processing cancellation/access loss and failures without a usable result or optional-provider request release the reservation. Completed/partial work and attempted optional-provider requests are charged. Interrupted processing stays charged for review. Provider request budgets remain separate conservative limits, and a trace is not a provider invoice. Historical completed charges are retained; unstarted waiting scans migrate to reservations.

Page tools accept a public same-project `url`, optional `html` (at most 200,000 characters and the bounded 256 KiB request body), up to ten distinct keywords, editing instructions and explicit consent. Content AI and speed are optional. Pasted scripts are not executed. Content HTML/Markdown export requires an explicit human-review action; generated HTML escapes text and includes a restrictive CSP. Original HTML is evidence, not executable preview content. No website publication endpoint is provided.

Search Console connection management requires owner/admin access; analysts can refresh records and viewers read saved measurements when granted this service. OAuth tokens are encrypted at rest and never returned to clients. Scope is read-only; URL inspection returns Google's recorded indexed-version state. API calls do not submit sitemaps or request indexing. Google row pagination does not claim complete/anonymized query coverage. Keyword-position snapshots use a separately configured, explicitly enabled SERP provider and retain country/language/device, timestamps and nullable positions; Google AI Overview evidence remains separate.

## Historical v0.4.0 API

The following applies only to `npm run start:legacy`:

- GET `/health` or `/api/v1/health/ready`: local database and process readiness, no external provider status.
- GET `/api/v1/session`: authenticated user summary; 401 otherwise.
- GET `/api/v1/projects`: authorized non-archived projects; 401 otherwise.
- HTML form routes implement registration, verification, reset, login, logout, workspaces, projects, onboarding, invitations and account updates. Mutations require same-origin requests and CSRF validation. This is not the full versioned REST API or OpenAPI contract from the original spec.


## December 15 improvement phases

- Scan/page-tool/Search Console measurement POST bodies accept an optional UUID `idempotencyKey`. New clients send one automatically. Repeated keys must match actor, workspace, project, purpose and normalized settings. Successful replays return the original run/report. Changed settings return 409. A pending Search Console request returns `REQUEST_IN_PROGRESS` with `Retry-After`; definitive failed measurements return `GSC_CHECK_FAILED` and release workspace credits. Legacy clients without a key retain their previous admission behavior.
- GET `/admin/connections` requires a ready super admin. It returns configuration booleans, setting names, safe attempt/success metadata, local health and daily safety counters. It does not test a provider or expose credential values.
- GET/POST `/projects/:id/tool-defaults` reads/saves page URL, keywords, country, language and device. Writers only; URLs must match the project hostname. No job or credit is created.
- Content review accepts `reviewed:true`, current `version`, title/description `apply|skip`, and one `{id,state:apply|skip}` per source section. Stale versions return 409. Saved decisions govern reviewed HTML/Markdown exports. GET `/projects/:projectId/tools/runs/:runId/preview` returns reviewed inert HTML as JSON for a sandboxed frame. Legacy reviewed-only requests retain original source for source-aware reports; older reports keep their manual-copy export behavior.
- Search Console status includes workspace credits (used/reserved/charged/remaining/limit/reset/policy); plans include `searchConsoleLimit`. Google request reservations remain a separate shared daily safety budget. Performance dimensions also accept `country`, `device` and `searchAppearance`.

See [the scope and limits](PHASE-1-2-IMPROVEMENTS.md).
