import { Client } from 'pg';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createDatabase, seed } from '../../packages/database/src/index.js';
export async function isolatedDatabase() {
  if (!process.env.DATABASE_URL) throw new Error('Load .env.production.local before integration tests');
  const admin = new Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
  const name = `expert_test_${randomBytes(10).toString('hex')}`;
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(process.env.DATABASE_URL); url.pathname = `/${name}`;
  const raw = new Client({ connectionString: url.href }); await raw.connect();
  const root = 'packages/database/prisma/migrations';
  for (const dir of readdirSync(root).filter(s => /^\d/.test(s)).sort()) await raw.query(readFileSync(join(root, dir, 'migration.sql'), 'utf8'));
  await raw.end();
  const db = createDatabase(url.href); await seed(db);
  return { db, url: url.href, async close() { await db.$disconnect(); if (!/^expert_test_[a-f0-9]{20}$/.test(name)) throw new Error('Unsafe test database name'); await admin.query(`DROP DATABASE "${name}"`); await admin.end(); } };
}
export async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, timeout = 10000): Promise<T> {
  const end = Date.now() + timeout; while (Date.now() < end) { const result = await fn(); if (result) return result; await new Promise(r => setTimeout(r, 50)); } throw new Error('Timed out waiting for test state');
}
