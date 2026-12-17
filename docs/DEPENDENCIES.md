# Dependency decisions

The lockfile records resolved stable releases. Node 24 LTS is used without modifying the globally installed runtime. Next 16 and React 19, Nest 11, Prisma 7 with the PostgreSQL driver adapter, BullMQ 5 and Better Auth 1.7 were selected and checked through the registry, installed package docs and builds. Prisma 8 release candidates were deliberately excluded because the maintained auth adapter documents Prisma 7 support.

Primary references: [Next installation](https://nextjs.org/docs/app/getting-started/installation), [Nest version compatibility](https://docs.nestjs.com/faq/versions), [Prisma system requirements](https://docs.prisma.io/docs/orm/reference/system-requirements), [Better Auth Prisma integration](https://better-auth.com/docs/adapters/prisma), [one-time tokens](https://better-auth.com/docs/plugins/one-time-token), [transactional reset behavior](https://better-auth.com/docs/authentication/email-password), [BullMQ connections](https://docs.bullmq.io/guide/connections).

Next's installed App Router, route handler, proxy, CSP, logging and standalone documentation was read before adapting its current conventions. The generated apps/web/AGENTS.md is retained.

The initial dependency audit identified mailer and transitive build/config vulnerabilities. Nodemailer was updated, and compatible Effect/esbuild overrides were applied. The resulting audit reported zero known vulnerabilities. Re-run npm audit before release; this is a point-in-time check, not a security certification. Some maintained dependencies retain deprecated transitive packages; they are not used as alternative application frameworks.

Docker uses stable Node 24, PostgreSQL 17, Redis 7.4 and distribution-maintained Squid packages. Production image digests and OS vulnerability scanning still belong in the deployment review; local Docker builds are not a hosted supply-chain attestation.
