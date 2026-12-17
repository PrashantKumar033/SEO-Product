import { loadEnvFile } from 'node:process';
import { existsSync } from 'node:fs';
import { supervise } from './runtime.mjs';
if (existsSync('.env.production.local')) loadEnvFile('.env.production.local');
try {
  process.exitCode = await supervise([
    { name: 'API', args: ['--import', 'tsx', 'apps/api/src/main.ts'] },
    { name: 'Worker', args: ['--import', 'tsx', 'apps/worker/src/main.ts'] },
    { name: 'Website', args: ['node_modules/next/dist/bin/next', 'dev', 'apps/web', '--hostname', '127.0.0.1', '--port', process.env.WEB_PORT ?? '3100'] }
  ]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
