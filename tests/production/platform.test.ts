import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { isolatedDatabase, waitFor } from './helpers.js';
import { Platform } from '../../apps/api/src/platform.js';
import { environment } from '../../packages/contracts/src/index.js';
import { startWorker, processExecution, type Engines } from '../../apps/worker/src/worker.js';
import { runVisibility } from '../../packages/visibility-engine/src/index.js';
test('PostgreSQL tenant rules, concurrent quotas, real BullMQ dispatch and durable analysis results', async () => {
  const isolated = await isolatedDatabase(); const env = environment.parse({ ...process.env, NODE_ENV: 'test', QUEUE_PREFIX: `expert-test-${randomBytes(6).toString('hex')}` });
  const platform = new Platform(isolated.db, env);
  const user = await isolated.db.user.create({ data: { email: 'owner@example.com', name: 'Owner', emailVerified: true } });
  const foreign = await isolated.db.user.create({ data: { email: 'foreign@example.com', name: 'Foreign', emailVerified: true } });
  const workspace = await platform.createWorkspace(user, { name: 'Test workspace' }); const project = await platform.createProject(user, { workspaceId: workspace.id, brand: 'Example', domain: 'example.com' });
  const foreignW = await platform.createWorkspace(foreign, { name: 'Foreign team' });
  let runtime: Awaited<ReturnType<typeof startWorker>> | undefined;
  try {
    await assert.rejects(platform.project(foreign.id, project.id), /access denied/);
    await assert.rejects(isolated.db.auditRun.create({ data: { workspaceId: foreignW.id, projectId: project.id, input: {} } }), /Foreign key constraint/);
    const pair = await Promise.allSettled([platform.queue(user, project.id, { product: 'audit', consent: true }), platform.queue(user, project.id, { product: 'audit', consent: true })]); assert.equal(pair.filter(r => r.status === 'fulfilled').length, 1); assert.equal(await isolated.db.usageLedger.count(), 1);
    const fixture: Engines = { crawl: async () => ({ pages: [{ url: 'https://example.com/', title: '', description: '', headings: [['h1', 'Example']], missingAlt: 0, viewport: true, lang: 'en', schemaInvalid: 0, canonical: '', robots: '', links: [] }], errors: [], truncated: false }), performance: async () => ({ status: 'disabled' }), explain: async () => null, visibility: async () => { throw new Error('Not used'); } };
    runtime = await startWorker(env, isolated.db, fixture);
    await waitFor(() => isolated.db.auditRun.findFirst({ where: { projectId: project.id, status: 'completed' } }));
    assert.equal(await isolated.db.auditIssue.count({ where: { code: { in: ['title', 'description'] } } }), 2); assert.equal(await isolated.db.crawledPage.count(), 1); assert.equal(await isolated.db.notification.count(), 1);
    const completed = await isolated.db.jobExecution.findFirstOrThrow(); await runtime.queue.add('audit', { executionId: completed.id }, { jobId: `duplicate-${completed.id}` }); await new Promise(r => setTimeout(r, 200)); assert.equal(await isolated.db.crawledPage.count(), 1);
    await isolated.db.workspaceMember.create({ data: { workspaceId: workspace.id, userId: foreign.id, role: 'viewer' } }); await assert.rejects(platform.queue(foreign, project.id, { product: 'audit', consent: true }), /access denied/);
    await platform.queue(user, project.id, { product: 'audit', consent: true }); await isolated.db.project.update({ where: { id: project.id }, data: { archivedAt: new Date() } }); await waitFor(() => isolated.db.jobExecution.findFirst({ where: { status: 'cancelled' } }));
    const running = await isolated.db.auditRun.count({ where: { status: { in: ['queued', 'running'] } } }); assert.equal(running, 0);
    const failedProject = await platform.createProject(user, { workspaceId: workspace.id, brand: 'Failure fixture', domain: 'example.net' });
    fixture.crawl = async () => { throw new Error('Synthetic crawl failure'); };
    await platform.queue(user, failedProject.id, { product: 'audit', consent: true });
    const failed = await waitFor(() => isolated.db.jobExecution.findFirst({ where: { projectId: failedProject.id, status: 'failed' } }));
    await waitFor(async () => (await runtime!.queue.getJob(failed.id))?.getState().then(s => s === 'failed'));
    assert.equal(await isolated.db.crawledPage.count(), 1);
  } finally { if (runtime) { await runtime.queue.obliterate({ force: false }); await runtime.close(); } await isolated.close(); }
});
test('execution-time provider limits reject previously queued work before any crawler or API call', async () => {
  const isolated = await isolatedDatabase();
  const env = environment.parse({ ...process.env, NODE_ENV: 'test', MAX_DAILY_AI_REQUESTS: '0' });
  try {
    const user = await isolated.db.user.create({ data: { email: 'budget@example.com', name: 'Budget', emailVerified: true } });
    const platform = new Platform(isolated.db, env), workspace = await platform.createWorkspace(user, { name: 'Budget team' });
    const project = await platform.createProject(user, { workspaceId: workspace.id, domain: 'example.com', brand: 'Example' });
    const run = await isolated.db.auditRun.create({ data: { workspaceId: workspace.id, projectId: project.id, input: { pages: 1, domain: project.domain, brand: project.brand, ai: true, performance: false } } });
    const job = await isolated.db.jobExecution.create({ data: { workspaceId: workspace.id, projectId: project.id, product: 'audit', runId: run.id, auditRunId: run.id } });
    let calls = 0; const unused = async () => { calls++; throw new Error('External engines must not run'); };
    await assert.rejects(processExecution(isolated.db, job.id, { crawl: unused, explain: unused, performance: unused, visibility: unused }, env), /ANALYSIS_FAILED/);
    assert.equal(calls, 0); assert.equal((await isolated.db.auditRun.findUniqueOrThrow({ where: { id: run.id } })).status, 'failed');
  } finally { await isolated.close(); }
});

test('audit workers preserve HTML results on optional provider failures and persist accurate component/source status', async () => {
  const isolated = await isolatedDatabase(), env = environment.parse({ ...process.env, NODE_ENV: 'test' });
  try {
    const platform = new Platform(isolated.db, env), user = await isolated.db.user.create({ data: { email: 'components@example.com', name: 'Component fixture', emailVerified: true } });
    const workspace = await platform.createWorkspace(user, { name: 'Component team' }), project = await platform.createProject(user, { workspaceId: workspace.id, domain: 'example.com', brand: 'Example' });
    const page = { url: 'https://example.com/', title: '', description: 'A summary', headings: [['h1','Example']], missingAlt: 0, viewport: true, lang: 'en', schemaInvalid: 0, canonical: 'https://example.com/', robots: '', links: [] };
    const scores = { performance: 80, accessibility: 90, seo: 90, 'best-practices': 90 };
    for (const mode of ['provider-errors', 'empty-ai', 'empty-crawl', 'sample-complete', 'local-fallback']) {
      const input = { pages: 1, domain: project.domain, brand: project.brand, ai: ['provider-errors','empty-ai','empty-crawl'].includes(mode), performance: ['provider-errors','empty-crawl','local-fallback'].includes(mode) };
      const run = await isolated.db.auditRun.create({ data: { workspaceId: workspace.id, projectId: project.id, input } });
      const job = await isolated.db.jobExecution.create({ data: { workspaceId: workspace.id, projectId: project.id, product: 'audit', runId: run.id, auditRunId: run.id } });
      let optionalCalls = 0;
      const engines: Engines = {
        crawl: async () => ({ pages: mode === 'empty-crawl' ? [] : [page], errors: [], truncated: true, coverage: { requestedPages: 1, collectedPages: mode === 'empty-crawl' ? 0 : 1, attemptedUrls: 1, remainingUrls: 10, stopReason: 'page_limit' } }),
        explain: async () => { optionalCalls++; if (mode === 'provider-errors') throw Object.assign(new Error('private error must not leak'), { httpStatus: 503 }); return null; },
        performance: async () => { optionalCalls++; if (mode === 'provider-errors') throw Object.assign(new Error('private error must not leak'), { httpStatus: 429 }); return { status: 'attempted', mobile: { source: 'lighthouse', scores }, desktop: { source: 'pagespeed', scores } }; },
        visibility: async () => { throw new Error('Unexpected visibility call'); }
      };
      await processExecution(isolated.db, job.id, engines, env);
      const saved = await isolated.db.auditRun.findUniqueOrThrow({ where: { id: run.id } }), result = saved.result as any;
      assert.equal(saved.status, mode === 'empty-crawl' ? 'failed' : ['provider-errors','empty-ai'].includes(mode) ? 'partial' : 'completed');
      if (mode === 'empty-crawl') assert.equal(optionalCalls, 0);
      else { assert.equal(result.pages.length, 1); assert(await isolated.db.auditIssue.count({ where: { auditRunId: run.id, code: 'title' } })); }
      if (mode === 'provider-errors') { assert.equal(result.modules.ai.status, 'failed'); assert.equal(result.aiFailure.httpStatus, 503); assert.equal(result.performance.mobile.httpStatus, 429); assert(!JSON.stringify(result).includes('private error')); }
      if (mode === 'empty-ai') assert.equal(result.modules.ai.status, 'failed');
      if (mode === 'local-fallback') assert.equal((await isolated.db.performanceResult.findUniqueOrThrow({ where: { auditRunId_strategy: { auditRunId: run.id, strategy: 'mobile' } } })).source, 'lighthouse');
    }
  } finally { await isolated.close(); }
});

test('visibility jobs preserve provider quota failures and real normalized answers without replaying requests', async () => {
  const isolated=await isolatedDatabase(), env=environment.parse({...process.env,NODE_ENV:'test'}), before=process.env.ENABLE_GEMINI_GROUNDING;
  process.env.ENABLE_GEMINI_GROUNDING='true';
  try {
    const platform=new Platform(isolated.db,env), user=await isolated.db.user.create({data:{email:'visibility@example.com',name:'Visibility fixture',emailVerified:true}}), workspace=await platform.createWorkspace(user,{name:'Visibility team'}), project=await platform.createProject(user,{workspaceId:workspace.id,domain:'example.com',brand:'Example'});
    await platform.saveTracking(user,project.id,{providers:['gemini'],prompts:[{kind:'discovery',text:'Which agencies help improve websites?'}],competitors:[],region:'India',language:'English'});
    let requests=0;
    for(const failure of [true,false]) {
      const queued=await platform.queue(user,project.id,{product:'visibility',consent:true}), job=await isolated.db.jobExecution.findUniqueOrThrow({where:{runId:queued.id}});
      const forbidden=async()=>{throw new Error('Unexpected engine');};
      const engines:Engines={crawl:forbidden,performance:forbidden,explain:forbidden,visibility:(brand,input)=>runVisibility(brand,input,async()=>{requests++;if(failure)throw Object.assign(new Error('private provider detail'),{httpStatus:429});return {provider:'gemini',model:'fixture',text:'Example helps businesses.',citations:['https://example.com/'],usage:null};})};
      await processExecution(isolated.db,job.id,engines,env);
      const saved=await isolated.db.visibilityRun.findUniqueOrThrow({where:{id:queued.id}}), result=saved.result as any;
      assert.equal(saved.status,failure?'failed':'completed'); assert(result);
      if(failure){assert.equal(result.responses[0].code,'HTTP_429');assert(!JSON.stringify(result).includes('private provider detail'));}
      else assert.equal(result.brands[0].visibility,100);
      assert.equal(await isolated.db.providerResponse.count({where:{visibilityRunId:queued.id}}),1);
      await processExecution(isolated.db,job.id,engines,env);
    }
    assert.equal(requests,2);
  } finally {if(before===undefined)delete process.env.ENABLE_GEMINI_GROUNDING;else process.env.ENABLE_GEMINI_GROUNDING=before;await isolated.close();}
});

test('QA workers cannot start against a customer database even with a separate Redis queue', async () => {
  const env=environment.parse({...process.env,NODE_ENV:'test',QUEUE_PREFIX:'expert-runtime-qa'});
  const customer={ $queryRaw:async()=>[{name:'customer_database'}] };
  await assert.rejects(startWorker(env,customer as any),/separate QA\/test database/);
});
