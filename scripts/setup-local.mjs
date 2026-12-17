import { randomBytes } from 'node:crypto';
import { writeFileSync, existsSync, readFileSync, appendFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
const file = '.env.production.local';
function preserveProviders() {
  if (!existsSync('.env')) return;
  const legacy = parseEnv(readFileSync('.env', 'utf8')), current = parseEnv(readFileSync(file, 'utf8'));
  for (const key of ['GEMINI_API_KEY', 'GEMINI_MODEL', 'OPENAI_API_KEY', 'OPENAI_MODEL', 'PERPLEXITY_API_KEY', 'PERPLEXITY_MODEL', 'PAGESPEED_API_KEY']) if (legacy[key] && !current[key]) appendFileSync(file, `${key}=${JSON.stringify(legacy[key])}\n`);
}
if (existsSync(file)) {
  if (!readFileSync(file, 'utf8').includes('INTERNAL_PROXY_SECRET=')) appendFileSync(file, `INTERNAL_PROXY_SECRET=${randomBytes(32).toString('hex')}\n`);
  if (!readFileSync(file, 'utf8').includes('INTEGRATION_ENCRYPTION_KEY=')) appendFileSync(file, `INTEGRATION_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}\n`);
  preserveProviders();
  console.log(`${file} already exists; existing values preserved.`); process.exit(0);
}
const password = randomBytes(24).toString('hex');
writeFileSync(file, `NODE_ENV=development\nPOSTGRES_PASSWORD=${password}\nDATABASE_URL=postgresql://expert:${password}@127.0.0.1:55432/expert\nREDIS_URL=redis://127.0.0.1:56379\nBETTER_AUTH_SECRET=${randomBytes(48).toString('base64url')}\nINTERNAL_PROXY_SECRET=${randomBytes(32).toString('hex')}\nAUDIT_ORIGIN=http://127.0.0.1:3100\nVISIBILITY_ORIGIN=http://127.0.0.1:3100\nAPI_PORT=4100\nAPI_INTERNAL_URL=http://127.0.0.1:4100\nSMTP_HOST=127.0.0.1\nSMTP_PORT=51025\nMAIL_FROM=Search Intelligence <no-reply@localhost>\nALLOW_PAID_AI=false\nENABLE_GEMINI_GROUNDING=false\nENABLE_PAGESPEED=true\nMAX_DAILY_AI_REQUESTS=10\nMAX_DAILY_PAGESPEED_REQUESTS=10\n`, { mode: 0o600, flag: 'wx' });
console.log(`Created private ${file}. Existing .env and SQLite database were preserved.`);
preserveProviders();
if (!readFileSync(file, 'utf8').includes('INTEGRATION_ENCRYPTION_KEY=')) appendFileSync(file, `INTEGRATION_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}\n`);
