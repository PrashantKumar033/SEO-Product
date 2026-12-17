import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { isolatedDatabase, waitFor } from './helpers.js';
import { Platform } from '../../apps/api/src/platform.js';
import { Workflows } from '../../apps/api/src/workflows.js';
import { SearchConsole } from '../../apps/api/src/search-console.js';
import { connectionSettings } from '../../apps/api/src/connections.js';
import { encryptIntegration } from '../../apps/api/src/integration-crypto.js';
import { environment } from '../../packages/contracts/src/index.js';
import { seed } from '../../packages/database/src/index.js';
import { settleUsage } from '../../packages/database/src/usage.js';
import { releaseInterruptedSearchConsole } from '../../packages/database/src/search-console-usage.js';

async function fixture() {
  const isolated = await isolatedDatabase(), db = isolated.db;
  const env = environment.parse({ ...process.env, NODE_ENV: 'test', MAX_DAILY_SEARCH_CONSOLE_REQUESTS: 1000 });
  const platform = new Platform(db, env), user = await db.user.create({ data: { email: 'phase-one@example.com', name: 'Phase one', emailVerified: true } });
  const workspace = await platform.createWorkspace(user, { name: 'Phase one team' });
  const project = await platform.createProject(user, { workspaceId: workspace.id, domain: 'example.com', brand: 'Example' });
  return { ...isolated, env, platform, user, workspace, project };
}
async function configured(callback: () => Promise<void>) {
  const values = { GSC_CLIENT_ID: 'phase-one-client', GSC_CLIENT_SECRET: 'phase-one-oauth-secret', INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 13).toString('base64') };
  const original = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]])); Object.assign(process.env, values);
  try { await callback(); } finally { for (const [key, value] of Object.entries(original)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
}
const dates = () => ({ startDate: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10), endDate: new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10), dimension: 'query' });
async function connect(f: Awaited<ReturnType<typeof fixture>>) {
  await f.db.searchConsoleConnection.create({ data: { workspaceId: f.workspace.id, projectId: f.project.id, connectedById: f.user.id, property: 'sc-domain:example.com', tokenCiphertext: encryptIntegration('private-fixture-refresh-token', `gsc:${f.project.id}`) } });
}
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

test('scan admission serializes duplicate requests, replays after completion, and isolates actors/projects/payloads', async () => {
  const f = await fixture(); try {
    const input = { product: 'audit', pages: 1, consent: true, idempotencyKey: randomUUID() };
    const [first, duplicate] = await Promise.all([f.platform.queue(f.user, f.project.id, input), f.platform.queue(f.user, f.project.id, input)]);
    assert.equal(first.id, duplicate.id); assert.equal(await f.db.auditRun.count(), 1); assert.equal(await f.db.usageLedger.count(), 1); assert.equal(await f.db.jobExecution.count(), 1);
    await f.db.auditRun.update({ where: { id: first.id }, data: { status: 'completed' } }); await f.db.jobExecution.updateMany({ where: { runId: first.id }, data: { status: 'completed' } });
    await f.db.$transaction(tx => settleUsage(tx, first.id, 'charged', 'Fixture complete'));
    const replay = await f.platform.queue(f.user, f.project.id, input); assert.equal(replay.id, first.id); assert.equal(replay.status, 'completed');
    await assert.rejects(f.platform.queue(f.user, f.project.id, { ...input, pages: 2 }), /different settings/);
    const project = await f.platform.createProject(f.user, { workspaceId: f.workspace.id, domain: 'second.example.com', brand: 'Second' });
    await assert.rejects(f.platform.queue(f.user, project.id, input), /different settings/);
    const other = await f.db.user.create({ data: { email: 'other-phase-one@example.com', name: 'Other', emailVerified: true } });
    await assert.rejects(f.platform.queue(other, f.project.id, input), /access denied/);
    await f.db.workspaceMember.create({ data: { workspaceId: f.workspace.id, userId: other.id, role: 'analyst' } });
    assert.notEqual((await f.platform.queue(other, f.project.id, input)).id, first.id);
    await f.db.workspaceMember.update({ where: { workspaceId_userId: { workspaceId: f.workspace.id, userId: other.id } }, data: { role: 'viewer' } });
    await assert.rejects(f.platform.queue(other, f.project.id, input), /access denied/);
    assert.equal(await f.db.usageLedger.count(), 2);
  } finally { await f.close(); }
});

test('tool admission deduplicates queued and completed work without storing source text in the replay record', async () => {
  const f = await fixture(); try {
    const workflows = new Workflows(f.platform), input = { kind: 'content', url: 'https://example.com/service', html: '<h1>Private fixture source</h1>', consent: true, idempotencyKey: randomUUID() };
    const [first, second] = await Promise.all([workflows.create(f.user, f.project.id, input), workflows.create(f.user, f.project.id, input)]);
    assert.equal(first.id, second.id); assert.equal(await f.db.workflowRun.count(), 1);
    assert(!JSON.stringify(await f.db.admissionRequest.findMany()).includes('Private fixture source'));
    await f.db.workflowRun.update({ where: { id: first.id }, data: { status: 'completed' } }); await f.db.$transaction(tx => settleUsage(tx, first.id, 'charged', 'Fixture complete'));
    assert.equal((await workflows.create(f.user, f.project.id, input)).id, first.id);
    await assert.rejects(workflows.create(f.user, f.project.id, { ...input, html: '<h1>Changed</h1>' }), /different settings/);
    await assert.rejects(f.platform.queue(f.user, f.project.id, { product: 'audit', consent: true, idempotencyKey: input.idempotencyKey }), /different settings/);
    assert.equal(await f.db.usageLedger.count(), 1);
  } finally { await f.close(); }
});

test('Search Console charges one workspace credit per saved report, replays without Google calls, and releases failed checks', async () => configured(async () => {
  const f = await fixture(); try {
    await connect(f); await f.db.plan.update({ where: { code: 'free' }, data: { searchConsoleLimit: 1 } });
    let calls = 0, fail = false;
    const service = new SearchConsole(f.platform, (async (input: any) => {
      calls++; if (String(input).includes('oauth2')) return json({ access_token: 'fixture-access', scope: 'https://www.googleapis.com/auth/webmasters.readonly' });
      if (fail) return json({ error: 'PRIVATE-PROVIDER-DETAIL' }, 429);
      if (String(input).endsWith('/sites')) return json({ siteEntry: [{ siteUrl: 'sc-domain:example.com', permissionLevel: 'siteOwner' }] });
      return json({ rows: [{ keys: ['fixture'], clicks: 2, impressions: 20, ctr: .1, position: 3 }] });
    }) as typeof fetch);
    const input = { ...dates(), idempotencyKey: randomUUID() };
    const report = await service.analytics(f.user, f.project.id, input); assert.equal(calls, 4);
    assert.equal((await service.analytics(f.user, f.project.id, input)).id, report.id); assert.equal(calls, 4);
    await assert.rejects(service.analytics(f.user, f.project.id, { ...input, idempotencyKey: randomUUID() }), /Monthly Search Console allowance/); assert.equal(calls, 4);
    await service.properties(f.user, f.project.id); assert.equal((await service.credits(f.user, f.project.id)).charged, 1);
    await f.db.plan.update({ where: { code: 'free' }, data: { searchConsoleLimit: 2 } }); fail = true;
    await assert.rejects(service.analytics(f.user, f.project.id, { ...input, idempotencyKey: randomUUID() }), (error: any) => error.getStatus() === 429 && !String(error).includes('PRIVATE-PROVIDER-DETAIL'));
    const credits = await service.credits(f.user, f.project.id); assert.equal(credits.used, 1); assert.equal(credits.reserved, 0); assert.equal(credits.remaining, 1);
    assert.equal(await f.db.integrationReport.count(), 1); assert.equal(await f.db.usageLedger.count({ where: { service: 'search_console', state: 'released' } }), 1);
    assert.equal(await f.db.providerBudgetReservation.count({ where: { kind: 'searchconsole' } }), 4);
    const foreign = await f.db.user.create({ data: { email: 'foreign-gsc@example.com', name: 'Foreign', emailVerified: true } }); await assert.rejects(service.analytics(foreign, f.project.id, input), /access denied/);
    await seed(f.db); assert.equal((await f.db.plan.findUniqueOrThrow({ where: { code: 'free' } })).searchConsoleLimit, 2);
  } finally { await f.close(); }
}));

test('concurrent Search Console retry remains reserved once; stale interrupted operations release credits', async () => configured(async () => {
  const f = await fixture(); let finish: (() => void) | undefined; let first: Promise<unknown> | undefined;
  try {
    await connect(f); await f.db.plan.update({ where: { code: 'free' }, data: { searchConsoleLimit: 1 } });
    let held = false, apiCalls = 0;
    const service = new SearchConsole(f.platform, (async (input: any) => {
      if (String(input).includes('oauth2')) return json({ access_token: 'fixture-access' });
      apiCalls++; if (!held) { held = true; await new Promise<void>(resolve => { finish = resolve; }); }
      return json({ rows: [] });
    }) as typeof fetch);
    const input = { ...dates(), idempotencyKey: randomUUID() }; first = service.analytics(f.user, f.project.id, input);
    await waitFor(async () => finish ? true : false);
    assert.equal((await service.credits(f.user, f.project.id)).reserved, 1);
    await assert.rejects(service.analytics(f.user, f.project.id, input), (error: any) => error.getResponse().code === 'REQUEST_IN_PROGRESS'); assert.equal(apiCalls, 1);
    finish!(); await first; first = undefined;
    await f.db.plan.update({ where: { code: 'free' }, data: { searchConsoleLimit: 2 } });
    const stale = await f.db.searchConsoleOperation.create({ data: { workspaceId: f.workspace.id, projectId: f.project.id, actorId: f.user.id, kind: 'inspection', createdAt: new Date(Date.now() - 1200000) } });
    await f.db.usageLedger.create({ data: { workspaceId: f.workspace.id, product: 'audit', service: 'search_console', units: 1, state: 'reserved', reservationKey: stale.id } });
    await Promise.all([releaseInterruptedSearchConsole(f.db), releaseInterruptedSearchConsole(f.db)]);
    assert.equal((await f.db.searchConsoleOperation.findUniqueOrThrow({ where: { id: stale.id } })).status, 'failed');
    assert.equal((await service.credits(f.user, f.project.id)).reserved, 0);
    assert.equal(await f.db.auditLog.count({ where: { subject: stale.id, action: 'scan_credit_released' } }), 1);
  } finally { finish?.(); if (first) await first.catch(() => {}); await f.close(); }
}));

test('connection setup is super-admin-only and distinguishes missing setup, latest failure and historical success without secrets', async () => configured(async () => {
  const f = await fixture(), originalKey = process.env.GEMINI_API_KEY, originalModel = process.env.GEMINI_MODEL;
  try {
    await assert.rejects(connectionSettings(f.platform, f.user, { database: 'ok', redis: 'ok', worker: 'ok' }), /Super admin/);
    process.env.GEMINI_API_KEY = 'PRIVATE-GEMINI-FIXTURE-KEY'; process.env.GEMINI_MODEL = 'gemini-fixture';
    const root = await f.db.user.update({ where: { id: f.user.id }, data: { platformRole: 'super_admin', platformAdmin: true } });
    await f.db.providerAttempt.create({ data: { workspaceId: f.workspace.id, projectId: f.project.id, runKey: 'older-success', provider: 'gemini', operation: 'content', status: 'completed', startedAt: new Date(Date.now() - 120000), finishedAt: new Date(Date.now() - 100000) } });
    await f.db.providerAttempt.create({ data: { workspaceId: f.workspace.id, projectId: f.project.id, runKey: 'latest-failure', provider: 'gemini', operation: 'content', status: 'failed', code: 'HTTP_429', startedAt: new Date(Date.now() - 30000), finishedAt: new Date(Date.now() - 20000) } });
    const result = await connectionSettings(f.platform, root, { database: 'ok', redis: 'ok', worker: 'unavailable' });
    const gemini = result.services.find(service => service.id === 'gemini-text')!; assert.equal(gemini.configured, true); assert.equal(gemini.lastAttempt?.status, 'failed'); assert.equal(gemini.lastSuccess?.status, 'completed');
    const text = JSON.stringify(result); for (const secret of ['PRIVATE-GEMINI-FIXTURE-KEY', 'phase-one-oauth-secret', process.env.INTEGRATION_ENCRYPTION_KEY!]) assert(!text.includes(secret));
    assert.equal(result.health.worker, 'unavailable'); assert(result.scope.includes('does not contact external providers'));
  } finally { if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey; if (originalModel === undefined) delete process.env.GEMINI_MODEL; else process.env.GEMINI_MODEL = originalModel; await f.close(); }
}));
