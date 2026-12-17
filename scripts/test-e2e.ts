import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { isolatedDatabase, waitFor } from '../tests/production/helpers.js';
const isolated = await isolatedDatabase();
const env = { ...process.env, DATABASE_URL: isolated.url, NODE_ENV: 'development', WEB_PORT: '3111', API_PORT: '4111', API_INTERNAL_URL: 'http://127.0.0.1:4111', AUDIT_ORIGIN: 'http://audit.expert.test:3111', VISIBILITY_ORIGIN: 'http://visibility.expert.test:3111', NEXT_DIST_DIR: '.next-e2e', QUEUE_PREFIX: `expert-e2e-${randomBytes(6).toString('hex')}`, E2E_BASE_URL: 'http://audit.expert.test:3111' };
const children: ChildProcess[] = [];
try {
  for (const args of [['--import', 'tsx', 'apps/api/src/main.ts'], ['--import', 'tsx', 'apps/worker/src/main.ts'], ['node_modules/next/dist/bin/next', 'dev', 'apps/web', '--hostname', '127.0.0.1', '--port', '3111']]) children.push(spawn(process.execPath, args, { env, stdio: 'inherit', windowsHide: true }));
  await waitFor(async () => { try { const response = await fetch('http://127.0.0.1:4111/api/v1/health/ready', { headers: { 'x-expert-origin': env.AUDIT_ORIGIN, 'x-expert-proxy-key': process.env.INTERNAL_PROXY_SECRET! } }); return response.ok; } catch { return false; } }, 60000);
  await waitFor(async () => { try { return (await fetch('http://127.0.0.1:3111/audit', { headers: { host: 'audit.expert.test:3111' } })).ok; } catch { return false; } }, 90000);
  const runner = spawn(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--config', 'tests/e2e/playwright.config.ts', ...process.argv.slice(2)], { env, stdio: 'inherit', windowsHide: true });
  process.exitCode = await new Promise<number>(resolve => runner.once('exit', code => resolve(code ?? 1)));
} finally {
  for (const child of children) {
    if (child.pid && process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); else child.kill('SIGTERM');
  }
  for (const child of children) if (child.exitCode === null) await new Promise<void>(resolve => { child.once('exit', () => resolve()); setTimeout(resolve, 5000); });
  await isolated.close();
}
