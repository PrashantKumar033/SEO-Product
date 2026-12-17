import { loadEnvFile } from 'node:process';
import { existsSync } from 'node:fs';
import { supervise } from './runtime.mjs';
if (existsSync('.env.production.local')) loadEnvFile('.env.production.local');
try {
  for (const path of ['dist/api/src/main.js', 'dist/worker/src/main.js', 'apps/web/.next/BUILD_ID', 'apps/web/.next/standalone/apps/web/server.js']) {
    if (!existsSync(path)) throw new Error('Run npm.cmd run build first.');
  }
  process.exitCode = await supervise([
    { name: 'API', args: ['dist/api/src/main.js'] },
    { name: 'Worker', args: ['dist/worker/src/main.js'] },
    { name: 'Website', args: ['apps/web/.next/standalone/apps/web/server.js'], env: { NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: process.env.WEB_PORT ?? '3100' } }
  ]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
