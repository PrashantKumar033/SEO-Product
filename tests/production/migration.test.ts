import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { snapshotLegacy, importLegacy, inventory } from '../../scripts/migrate-legacy.js';
import { isolatedDatabase } from './helpers.js';
test('WAL-safe SQLite copy imports atomically, reconciles, preserves hashes/history and excludes sessions', async () => {
  const target = await isolatedDatabase(), dir = mkdtempSync(join(tmpdir(), 'expert-migration-'));
  try {
    const code = `import {run,db} from './src/db.mjs'; import './src/analysis-db.mjs'; import {passwordHash} from './src/security.mjs'; run("INSERT INTO users(id,email,name,password,verified) VALUES('u','migration@example.com','Migration',?,1)",passwordHash('long-password-123')); run("INSERT INTO workspaces(id,name) VALUES('w','Migration team')"); run("INSERT INTO members VALUES('w','u','owner')"); run("INSERT INTO projects(id,workspace_id,domain,brand) VALUES('p','w','example.com','Example')"); run("INSERT INTO entitlements VALUES('w','audit',1),('w','visibility',1)"); run("INSERT INTO sessions VALUES('development-session','u',?, 'csrf')",Date.now()+60000); run("INSERT INTO tokens VALUES('expired-token','u','verify',1)"); run("INSERT INTO runs(id,project_id,product,status,input,result) VALUES('a','p','audit','completed','{}',?)",JSON.stringify({pages:[{url:'https://example.com',title:'Example',status:200}],issues:[],score:100})); run("INSERT INTO runs(id,project_id,product,status,input) VALUES('pending','p','visibility','running','{}')"); run("INSERT INTO tracking VALUES('p','[]','[]','[]','India','English')"); run("INSERT INTO schedules VALUES('p','audit',7,?)",Date.now()+86400000); db.close();`;
    const fixture = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8', windowsHide: true }); assert.equal(fixture.status, 0, fixture.stderr);
    const source = join(dir, 'platform.sqlite'), original = readFileSync(source), snapshot = await snapshotLegacy(source, join(dir, 'copy.sqlite'));
    const dry = await importLegacy(snapshot, target.db); assert.equal(dry.mode, 'dry-run'); assert.equal(await target.db.user.count(), 0);
    const applied = await importLegacy(snapshot, target.db, true); assert.equal(applied.reconciled, true); assert.equal(applied.skipped.sessions, 1); assert.equal(await target.db.crawledPage.count(), 1);
    assert.equal((await target.db.account.findFirst())?.password?.startsWith('legacy-scrypt$'), true); assert.equal((await target.db.visibilityRun.findUniqueOrThrow({ where: { id: 'pending' } })).status, 'cancelled'); assert.equal((await target.db.monitoringSchedule.findFirst())?.enabled, false);
    assert.equal(await target.db.session.count(), 0); assert.equal(await target.db.verification.count(), 0); assert.equal((await importLegacy(snapshot, target.db, true)).mode, 'already-imported'); assert.deepEqual(readFileSync(source), original);
    await assert.rejects(snapshotLegacy(source, snapshot), /new file/);
    const copy = new DatabaseSync(snapshot); copy.exec("INSERT INTO users(id,email,name,password) VALUES('duplicate','MIGRATION@example.com','Duplicate','incompatible')"); copy.close(); assert.throws(() => inventory(snapshot), /Duplicate normalized/);
  } finally { await target.close(); rmSync(dir, { recursive: true, force: true }); }
});
