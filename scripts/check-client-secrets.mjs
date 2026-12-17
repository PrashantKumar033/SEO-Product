import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
const secrets = new Map();
for (const file of ['.env', '.env.production.local']) if (existsSync(file)) for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) if (/(?:API_KEY|ENCRYPTION_KEY|SECRET|PASSWORD|DATABASE_URL|REDIS_URL)$/.test(key) && value.length >= 12) secrets.set(key, value);
const root = 'apps/web/.next/static';
if (!existsSync(root)) throw new Error('Build the frontend before checking client bundles');
let files = 0; const found = new Set();
function scan(dir) { for (const entry of readdirSync(dir, { withFileTypes: true })) { const path = join(dir, entry.name); if (entry.isDirectory()) scan(path); else if (/\.(js|json|html|css)$/.test(entry.name)) { const text = readFileSync(path, 'utf8'); files++; for (const [key, value] of secrets) if (text.includes(value)) found.add(key); } } }
scan(root);
if (found.size) { console.error(`Client bundle contains private configuration values for: ${[...found].join(', ')}`); process.exitCode = 1; }
else console.log(`PASS: ${files} client artifacts checked against ${secrets.size} configured private values. No matching credentials found.`);
