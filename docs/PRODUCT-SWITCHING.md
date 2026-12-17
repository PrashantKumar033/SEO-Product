# Product switching

One local origin uses `/audit` and `/visibility`; both share PostgreSQL identity, workspace and project records. The server checks the selected context, navigates to the same authorized project and independently enforces destination entitlement. No website or project is duplicated.

With distinct origins, Better Auth's one-time-token plugin is paired with a hashed grant bound to the user, source session, exact source/destination origins, product, project/workspace and a 60-second expiry. The browser submits it in a POST body to the destination. No session/handoff token enters a query string. Consumption claims the grant atomically, checks source-session validity and audience, verifies the one-time token and creates a separate destination session/cookie. Replay and wrong-audience attempts are rejected.

Cookies have no parent Domain. Password reset revokes both sessions. Revoking a source session invalidates an unconsumed grant. Current membership/entitlements are checked on every dashboard request. Switching without a project retains the selected workspace.

Strict-origin-when-cross-origin preserves the legitimate form Origin. The receiver still requires the exact source origin. Real browser tests use resolver-mapped `audit.expert.test` and `visibility.expert.test`, without hosts-file changes.

This is first-party handoff between the two configured products, not a general OAuth/OIDC provider. Federated enterprise identity is a separate integration. Verify real production origins, TLS and domain ownership before launch.
