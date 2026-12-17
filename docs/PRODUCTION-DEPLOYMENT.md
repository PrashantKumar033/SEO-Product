# Production deployment runbook — approval required

Do not run the historical private-staging installer as a production migration. Do not change live Nginx, DNS, certificates or unrelated services until the release gates are accepted and deployment is approved.

## Preparation

Use a dedicated host with Node 24 containers, PostgreSQL 17, Redis 7.4 and adequate crawler/browser memory. Rotate secrets, verify domain ownership and set exact HTTPS AUDIT_ORIGIN/VISIBILITY_ORIGIN values. Configure authenticated SMTP with a verified sender and require STARTTLS or implicit TLS. Paid providers and grounding remain off until account/model/quota/billing are explicitly accepted.

Prepare a private production environment file outside Git and pass it through Compose's `--env-file` option. Required production additions include independent POSTGRES_PASSWORD, APP_DATABASE_PASSWORD and MIGRATION_DATABASE_PASSWORD. Use URL-safe random passwords or percent-encode them in URLs. BETTER_AUTH_SECRET and INTERNAL_PROXY_SECRET must be independent random secrets. Compose passes only declared variables to each service: the web process receives no provider/database credentials, and application processes receive no PostgreSQL administrator/migration password. Never transmit secrets in chat or command arguments.

`infrastructure/compose.production.yml` builds the application image, runs Prisma migrations/catalog seed as the migration role, then starts API, worker and web. It initializes non-superuser application/migration roles only on a NEW PostgreSQL volume. Existing volumes need a reviewed privilege migration; rerunning init scripts is not a substitute. Do not reuse an existing customer volume without backups and the documented cutover.

PostgreSQL/Redis/API have no public ports. Web binds loopback for host Nginx. Worker has an internal-only network; its fixed endpoints/crawler use the egress proxy. The proxy denies private/metadata/reserved destinations and unsafe ports. API has outbound access for SMTP. TRUST_PROXY is valid only when Nginx replaces forwarded IP headers and container listeners are private.

Ordinary production workers keep rendered analysis disabled. A reviewed browser worker/image must contain Chromium and libraries, receive the public-only proxy, exclude application secrets from browser subprocesses and have memory/CPU/network isolation. The browser smoke Dockerfile is a QA image, not an instruction to deploy development tools publicly.

## Acceptance and cutover

1. Run the complete build, regression, database, browser, egress, secret and backup/restore checks. Review actual verification results and any limits.
2. Back up SQLite and target PostgreSQL, rehearse migration on a snapshot, review counts and import atomically into the empty intended customer target. Do not overwrite SQLite.
3. Verify application readiness, worker heartbeat, verified login/reset, roles/tenant isolation, same-project switching, reports, notifications and schedule authorization.
4. Review `deployment/nginx.conf`. Supply certificates covering both target hosts, validate `nginx -t`, then install only with approved DNS/TLS/production access. Logs must omit queries, referrers and credentials. Keep requests bounded and forward Host exactly.
5. Verify real HTTPS Secure/HttpOnly/SameSite cookies, no parent Domain, exact allowed redirects/origins and both switching directions. Local host tests do not prove DNS/TLS acceptance.
6. Configure off-host encrypted backups and retention. `deployment/backup-postgres.sh`, `.service` and `.timer` are templates. Set private EnvironmentFile permissions, dedicated backup role/path, executable script permissions and install the timer only on the approved host. Rehearse restore into a NEW database.
7. Complete provider acceptance, SMTP deliverability, load/security review, commercial/legal/retention/deletion decisions and launch approval. Live payments remain unavailable until a real payment lifecycle is explicitly implemented and accepted.

## Rollback

Before new customer writes, stop the new services and return to the preserved SQLite edition privately. After accepting PostgreSQL writes, use a verified PostgreSQL backup plus reconciliation; never discard new data by silently reverting to SQLite. Keep snapshots, images and reports private. No DNS, TLS, server, Nginx or billing changes were performed by this local implementation.
