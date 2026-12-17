import { parseEnv } from 'node:util';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
const local = parseEnv(readFileSync('.env.production.local', 'utf8'));
const database = new URL(local.DATABASE_URL); database.hostname = 'postgres'; database.port = '5432';
const values = { NODE_ENV: 'development', DATABASE_URL: database.href, REDIS_URL: 'redis://redis:6379', BETTER_AUTH_SECRET: randomBytes(40).toString('hex'), INTERNAL_PROXY_SECRET: randomBytes(32).toString('hex'), AUDIT_ORIGIN: 'http://127.0.0.1:3102', VISIBILITY_ORIGIN: 'http://127.0.0.1:3102', API_PORT: '4100', API_BIND: '0.0.0.0', API_INTERNAL_URL: 'http://api:4100', SMTP_HOST: 'mailpit', SMTP_PORT: '1025', MAIL_FROM: 'QA <qa@localhost>', ALLOW_PAID_AI: 'false', ENABLE_GEMINI_GROUNDING: 'false', QUEUE_PREFIX: 'expert-runtime-qa' };
mkdirSync('.cache', { recursive: true });
writeFileSync('.cache/runtime-qa.env', Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n'), { mode: 0o600 });
console.log('Private local runtime QA environment prepared; no provider credentials copied.');
