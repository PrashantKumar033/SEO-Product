import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync, readdirSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPortsAvailable, runtimePorts, supervise } from '../scripts/runtime.mjs';

const runtimeUrl = new URL('../scripts/runtime.mjs', import.meta.url).href;
const fixture = fileURLToPath(new URL('./fixtures/runtime-service.mjs', import.meta.url));
const listen = server => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});
const close = server => new Promise(resolve => server.close(resolve));
const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { if (error.code === 'ESRCH') return false; throw error; } };

function temporary(t) {
  const directory = mkdtempSync(join(tmpdir(), 'expert-runtime-'));
  t.after(() => {
    for (const name of readdirSync(directory)) unlinkSync(join(directory, name));
    rmdirSync(directory);
  });
  return directory;
}

async function runSupervisor(services) {
  const source = `import {supervise} from ${JSON.stringify(runtimeUrl)}; process.exitCode=await supervise(${JSON.stringify(services)},{ports:[],shutdownTimeoutMs:1000});`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', source], { windowsHide: true, timeout: 15000 });
  let stdout = '', stderr = '';
  child.stdout.on('data', data => { stdout += data; });
  child.stderr.on('data', data => { stderr += data; });
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

test('startup port probes release free listeners and respect configured API/web ports', async () => {
  const original = createServer();
  const port = await listen(original);
  await close(original);
  await assertPortsAvailable([{ name: 'Website', host: '127.0.0.1', port }]);
  const replacement = createServer();
  await new Promise((resolve, reject) => {
    replacement.once('error', reject);
    replacement.listen(port, '127.0.0.1', resolve);
  });
  await close(replacement);
  assert.deepEqual(runtimePorts({ WEB_PORT: '3198', API_PORT: '4198', API_BIND: '0.0.0.0' }), [
    { name: 'Website', host: '127.0.0.1', port: 3198 }, { name: 'API', host: '0.0.0.0', port: 4198 }
  ]);
});

test('an occupied website or API port preserves the listener and starts no queue worker', async t => {
  const directory = temporary(t);
  for (const name of ['Website', 'API']) {
    const original = createServer();
    const port = await listen(original);
    const marker = join(directory, `${name}.txt`);
    try {
      await assert.rejects(supervise([{ name: 'Worker', args: ['-e', `require('node:fs').writeFileSync(${JSON.stringify(marker)},'started')`] }], {
        ports: [{ name, host: '127.0.0.1', port }]
      }), error => error.message.includes(`${name}: 127.0.0.1:${port} is already in use`) && error.message.includes('No services were started'));
      assert.equal(existsSync(marker), false);
      assert.equal(original.listening, true);
    } finally { await close(original); }
  }
});

test('an application-service exit stops its worker and worker descendants, including a clean unexpected exit', async t => {
  const directory = temporary(t);
  for (const code of [7, 0]) {
    const ready = join(directory, `ready-${code}`);
    const result = await runSupervisor([
      { name: 'API', args: [fixture, 'fail', ready, String(code)] },
      { name: 'Worker', args: [fixture, 'worker', ready] }
    ]);
    assert.equal(result.code, code || 1, result.stderr);
    assert.match(result.stderr, /API stopped/);
    const pids = [...result.stdout.matchAll(/FIXTURE_PID=(\d+)/g)].map(match => Number(match[1]));
    assert.equal(pids.length, 2, result.stdout);
    for (let attempt = 0; attempt < 50 && pids.some(alive); attempt++) await new Promise(resolve => setTimeout(resolve, 20));
    assert(pids.every(pid => !alive(pid)), 'No fixture worker or descendant may survive its supervisor');
  }
});

test('an executable spawn failure exits with a failure and cleans up siblings', async t => {
  const directory = temporary(t);
  const result = await runSupervisor([
    { name: 'Worker', args: [fixture, 'worker', join(directory, 'ready')] },
    { name: 'Missing API', command: join(directory, 'nonexistent-executable'), args: [] }
  ]);
  assert.equal(result.code, 1, result.stderr);
  assert.match(result.stderr, /Missing API could not start \(ENOENT\)/);
  for (const match of result.stdout.matchAll(/FIXTURE_PID=(\d+)/g)) assert.equal(alive(Number(match[1])), false);
});
