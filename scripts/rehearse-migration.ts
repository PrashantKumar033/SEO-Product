import { randomBytes, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { snapshotLegacy, importLegacy } from './migrate-legacy.js';
import { isolatedDatabase } from '../tests/production/helpers.js';
const source = resolve(process.argv[2] ?? 'data/platform.sqlite');
const before = createHash('sha256').update(readFileSync(source)).digest('hex');
const snapshot = await snapshotLegacy(source, resolve(`data/backups/rehearsal-${randomBytes(8).toString('hex')}.sqlite`));
const target = await isolatedDatabase();
try {
  const dry = await importLegacy(snapshot, target.db);
  const result = await importLegacy(snapshot, target.db, true);
  const unchanged = before === createHash('sha256').update(readFileSync(source)).digest('hex');
  if (!unchanged) throw new Error('Source main database file changed during rehearsal');
  console.log(JSON.stringify({ mode: 'isolated-rehearsal', sourceUnchanged: unchanged, dryRun: dry.mode, import: result.mode, reconciled: result.reconciled, counts: result.counts, excluded: result.skipped, snapshotRetained: true }, null, 2));
} finally { await target.close(); }
