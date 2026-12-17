import { DatabaseSync, backup } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDatabase, seed, Prisma, type Database } from '../packages/database/src/index.js';
import { persistAuditDetails, persistVisibilityDetails } from '../packages/database/src/results.js';
import { domainSchema } from '../packages/contracts/src/index.js';
type Row = Record<string, any>;
const date = (value: string | number | null | undefined) => {
  if (value === undefined || value === null) throw new Error('Missing legacy timestamp');
  const parsed = new Date(typeof value === 'number' ? value : /Z$|[+-]\d\d:\d\d$/.test(value) ? value : value.replace(' ', 'T') + 'Z');
  if (!Number.isFinite(parsed.getTime())) throw new Error('Invalid legacy timestamp'); return parsed;
};
export async function snapshotLegacy(source: string, destination: string) {
  const src = resolve(source), dst = resolve(destination);
  if (src === dst || existsSync(dst)) throw new Error('Snapshot destination must be a new file');
  mkdirSync(dirname(dst), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(src, { readOnly: true });
  try { await backup(db, dst); } finally { db.close(); }
  return dst;
}
export function inventory(snapshot: string) {
  const db = new DatabaseSync(snapshot, { readOnly: true });
  try {
    if ((db.prepare('PRAGMA integrity_check').get() as Row).integrity_check !== 'ok') throw new Error('SQLite integrity validation failed');
    if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('SQLite contains orphaned foreign keys');
    const tables: Record<string, Row[]> = {};
    for (const row of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) {
      const name = String(row.name); if (!/^[a-z_]+$/.test(name)) throw new Error('Unexpected table name');
      tables[name] = db.prepare(`SELECT * FROM "${name}"`).all();
    }
    const users = tables.users ?? [], projects = tables.projects ?? [];
    if (new Set(users.map(u => String(u.email).trim().toLowerCase())).size !== users.length) throw new Error('Duplicate normalized user emails');
    const projectKeys = projects.map(p => `${p.workspace_id}:${domainSchema.parse(p.domain)}`);
    if (new Set(projectKeys).size !== projects.length) throw new Error('Duplicate normalized project domains');
    for (const t of tables.tracking ?? []) { JSON.parse(t.prompts); JSON.parse(t.competitors); JSON.parse(t.providers); }
    for (const r of tables.runs ?? []) { JSON.parse(r.input); if (r.result) JSON.parse(r.result); }
    return { tables, counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])), fingerprint: createHash('sha256').update(readFileSync(snapshot)).digest('hex') };
  } finally { db.close(); }
}
export async function importLegacy(snapshot: string, db: Database, apply = false) {
  const { tables: t, counts, fingerprint } = inventory(snapshot);
  const skipped = { sessions: counts.sessions ?? 0, tokens: counts.tokens ?? 0, invitations: (t.invitations ?? []).filter(i => i.expires <= Date.now()).length };
  const prior = await db.migrationImport.findUnique({ where: { fingerprint } });
  if (prior) return { mode: 'already-imported', fingerprint, counts, skipped, reconciled: true };
  if (await db.user.count() || await db.workspace.count()) throw new Error('Target must contain no customer records. Use a new database; never merge silently.');
  if (!apply) return { mode: 'dry-run', fingerprint, counts, skipped, reconciled: false };
  await seed(db);
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('expert-legacy-import'))::text AS lock`;
    if (await tx.user.count() || await tx.workspace.count()) throw new Error('Target changed since preflight');
    for (const u of t.users ?? []) {
      const password = /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(u.password) ? `legacy-scrypt$${u.password}` : null;
      await tx.user.create({ data: { id: u.id, email: String(u.email).trim().toLowerCase(), name: u.name, emailVerified: Boolean(u.verified), platformAdmin: false, createdAt: date(u.created) } });
      await tx.account.create({ data: { id: `legacy-${u.id}`, userId: u.id, accountId: u.id, providerId: 'credential', password } });
      if (u.admin) await tx.legacyRecord.create({ data: { id: `legacy-admin-${u.id}`, table: 'users.admin', payload: { userId: u.id, requiresSecureProvisioning: true } } });
    }
    for (const w of t.workspaces ?? []) await tx.workspace.create({ data: { id: w.id, name: w.name, createdAt: date(w.created) } });
    for (const m of t.members ?? []) await tx.workspaceMember.create({ data: { workspaceId: m.workspace_id, userId: m.user_id, role: m.role } });
    for (const p of t.projects ?? []) {
      const domain = domainSchema.parse(p.domain);
      await tx.project.create({ data: { id: p.id, workspaceId: p.workspace_id, domain, brand: p.brand, archivedAt: p.archived ? date(p.created) : null, createdAt: date(p.created) } });
      await tx.projectDomain.create({ data: { workspaceId: p.workspace_id, projectId: p.id, domain } });
    }
    for (const e of t.entitlements ?? []) await tx.productEntitlement.create({ data: { workspaceId: e.workspace_id, productCode: e.product, enabled: Boolean(e.enabled) } });
    for (const i of t.invitations ?? []) if (i.expires > Date.now()) await tx.workspaceInvitation.create({ data: { workspaceId: i.workspace_id, email: i.email, role: i.role, tokenHash: i.hash, expiresAt: date(i.expires) } });
    for (const w of t.workspaces ?? []) {
      const billing = (t.billing_subscriptions ?? []).find(s => s.workspace_id === w.id);
      const local = (t.workspace_plans ?? []).find(s => s.workspace_id === w.id);
      const active = billing && ['active', 'trialing'].includes(billing.status) && billing.period_end > Date.now();
      await tx.subscription.create({ data: { id: `legacy-${w.id}`, workspaceId: w.id, planCode: active ? billing.plan : billing ? 'free' : local?.plan ?? 'free', status: active ? billing.status : 'active', source: billing ? 'legacy-stripe-test' : 'legacy-local', ...(billing ? { providerSubscriptionId: billing.subscription_id, providerCustomerId: billing.customer_id, periodEnd: date(billing.period_end) } : {}) } });
      if (billing) await tx.legacyRecord.create({ data: { id: `billing-${w.id}`, workspaceId: w.id, table: 'billing_subscriptions', payload: billing } });
    }
    const projectWorkspace = (projectId: string) => {
      const p = (t.projects ?? []).find(p => p.id === projectId); if (!p) throw new Error('Unmapped project'); return String(p.workspace_id);
    };
    for (const r of t.runs ?? []) {
      const workspaceId = projectWorkspace(r.project_id);
      const interrupted = ['queued', 'running'].includes(r.status);
      const data = { id: r.id, workspaceId, projectId: r.project_id, status: interrupted ? 'cancelled' as const : r.status, input: JSON.parse(r.input), ...(r.result ? { result: JSON.parse(r.result) } : {}), error: interrupted ? 'Legacy scan not resumed during migration' : r.error, createdAt: date(r.created), finishedAt: r.finished ? date(r.finished) : interrupted ? new Date() : null };
      if (r.product === 'audit') { await tx.auditRun.create({ data }); if (r.result) await persistAuditDetails(tx, workspaceId, r.id, JSON.parse(r.result)); }
      else { await tx.visibilityRun.create({ data }); if (r.result) await persistVisibilityDetails(tx, workspaceId, r.id, JSON.parse(r.result)); }
    }
    for (const c of t.tracking ?? []) {
      const workspaceId = projectWorkspace(c.project_id), projectId = String(c.project_id);
      await tx.trackingConfiguration.create({ data: { workspaceId, projectId, providers: JSON.parse(c.providers), region: c.region, language: c.language } });
      for (const prompt of JSON.parse(c.prompts)) await tx.trackedPrompt.create({ data: { workspaceId, projectId, kind: prompt.kind, text: prompt.text } });
      for (const competitor of JSON.parse(c.competitors)) await tx.competitor.create({ data: { workspaceId, projectId, brand: competitor.brand, domain: competitor.domain } });
    }
    for (const s of t.schedules ?? []) {
      await tx.monitoringSchedule.create({ data: { projectId: s.project_id, workspaceId: projectWorkspace(s.project_id), product: s.product, intervalDays: s.interval_days, nextAt: date(s.next_at), enabled: false } });
    }
    for (const u of t.usage_events ?? []) await tx.usageLedger.create({ data: { id: u.id, workspaceId: u.workspace_id, product: u.product, units: u.units, reservationKey: `legacy-${u.id}`, createdAt: date(u.created) } });
    for (const n of t.scan_notifications ?? []) await tx.notification.create({ data: { id: `legacy-${n.id}`, workspaceId: projectWorkspace(n.project_id), kind: n.kind, payload: { projectId: n.project_id, product: n.product, message: n.message, runId: n.run_id }, createdAt: date(n.created) } });
    for (const l of t.audit_logs ?? []) await tx.auditLog.create({ data: { id: `legacy-${l.id}`, actorId: l.actor, action: l.action, subject: l.subject, createdAt: date(l.created) } });
    for (const b of t.provider_budget ?? []) await tx.providerBudgetReservation.create({ data: { id: b.id, kind: b.kind, units: b.units, createdAt: date(b.created) } });
    // Retain historical operational metadata without activating jobs, checkout URLs or schedules.
    for (const table of ['jobs', 'provider_execution_budget', 'stripe_events', 'schema_version', 'schedules']) for (const [index, row] of (t[table] ?? []).entries()) await tx.legacyRecord.create({ data: { id: `${table}-${index}`, workspaceId: row.workspace_id ?? (row.project_id ? projectWorkspace(row.project_id) : null), table, payload: row } });
    const reconciliation = { users: await tx.user.count(), workspaces: await tx.workspace.count(), members: await tx.workspaceMember.count(), projects: await tx.project.count(), entitlements: await tx.productEntitlement.count(), runs: await tx.auditRun.count() + await tx.visibilityRun.count(), tracking: await tx.trackingConfiguration.count(), schedules: await tx.monitoringSchedule.count(), usage_events: await tx.usageLedger.count(), audit_logs: await tx.auditLog.count(), scan_notifications: await tx.notification.count() };
    for (const [key, actual] of Object.entries(reconciliation)) if (actual !== (counts[key] ?? 0)) throw new Error(`Record-count reconciliation failed for ${key}`);
    if (await tx.session.count() || await tx.verification.count()) throw new Error('Development sessions/tokens must not migrate');
    await tx.migrationImport.create({ data: { fingerprint, counts: { source: counts, target: reconciliation, skipped } } });
    return { mode: 'applied', fingerprint, counts, target: reconciliation, skipped, reconciled: true };
  }, { timeout: 120000, maxWait: 15000 });
}
async function main() {
  const args = process.argv.slice(2), arg = (name: string) => args[args.indexOf(name) + 1];
  if (!args.includes('--source') || !args.includes('--snapshot')) throw new Error('Usage: --source <SQLite> --snapshot <NEW backup.sqlite> [--apply] [--report <private.json>]');
  const snapshot = await snapshotLegacy(arg('--source')!, arg('--snapshot')!);
  const db = createDatabase();
  try { const result = await importLegacy(snapshot, db, args.includes('--apply')); if (args.includes('--report')) writeFileSync(resolve(arg('--report')!), JSON.stringify(result, null, 2), { mode: 0o600, flag: 'wx' }); console.log(JSON.stringify(result, null, 2)); }
  finally { await db.$disconnect(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(JSON.stringify({ status: 'failed', message: error instanceof Error && /^(Usage|Snapshot|SQLite|Duplicate|Target|Invalid legacy|Missing legacy|Record-count|Development|Unmapped)/.test(error.message) ? error.message : 'Migration failed; transaction rolled back. Inspect private diagnostic context without publishing data.', code: (error as { code?: string }).code ?? 'MIGRATION_FAILED' })); process.exitCode = 1; });
