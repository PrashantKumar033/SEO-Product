import { spawn } from 'node:child_process';
import { Client } from 'pg';
import { createWriteStream, createReadStream, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
const container = process.env.POSTGRES_CONTAINER ?? 'expert-search-rc-postgres-1';
if (!/^[a-zA-Z0-9_-]+$/.test(container)) throw new Error('Invalid container name');
const sourceUrl = new URL(process.env.DATABASE_URL!);
const admin = new Client({ connectionString: sourceUrl.href }); await admin.connect();
const database = `expert_restore_${randomBytes(10).toString('hex')}`;
mkdirSync('data/backups', { recursive: true, mode: 0o700 });
const file = `data/backups/postgres-rehearsal-${randomBytes(8).toString('hex')}.dump`;
function command(args: string[]) { const child = spawn('docker', ['exec', '-i', container, ...args], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); const complete = new Promise<void>((resolve, reject) => { child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error('PostgreSQL backup/restore command failed'))); }); return { child, complete }; }
try {
  const dump = command(['pg_dump', '-U', sourceUrl.username, '-d', sourceUrl.pathname.slice(1), '-Fc', '--no-owner', '--no-acl']); dump.child.stdin.end(); await Promise.all([pipeline(dump.child.stdout, createWriteStream(file, { flags: 'wx', mode: 0o600 })), dump.complete]);
  await admin.query(`CREATE DATABASE "${database}"`);
  const restore = command(['pg_restore', '-U', sourceUrl.username, '-d', database, '--no-owner', '--no-acl', '--exit-on-error']); restore.child.stdout.resume(); await Promise.all([pipeline(createReadStream(file), restore.child.stdin), restore.complete]);
  const restoredUrl = new URL(sourceUrl); restoredUrl.pathname = `/${database}`; const restored = new Client({ connectionString: restoredUrl.href }); await restored.connect();
  try {
    const tables = await admin.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
    for (const { tablename } of tables.rows) { const escaped = tablename.replaceAll('"', '""'); const a = await admin.query(`SELECT count(*)::int AS n FROM "${escaped}"`), b = await restored.query(`SELECT count(*)::int AS n FROM "${escaped}"`); if (a.rows[0].n !== b.rows[0].n) throw new Error('Backup restore count mismatch'); }
    console.log(JSON.stringify({ status: 'passed', restoredIntoIsolatedDatabase: true, tablesReconciled: tables.rows.length, sourceDatabaseUnmodified: true, privateArchiveRetained: true }));
  } finally { await restored.end(); }
} finally {
  if (!/^expert_restore_[a-f0-9]{20}$/.test(database)) throw new Error('Unsafe restore target');
  await admin.query(`DROP DATABASE IF EXISTS "${database}"`); await admin.end();
}
