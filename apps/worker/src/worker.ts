import { auditEvidence } from '../../../packages/seo-engine/src/audit-evidence.js';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { createDatabase, Prisma, type Database, type Transaction } from '../../../packages/database/src/index.js';
import { persistAuditDetails, persistVisibilityDetails } from '../../../packages/database/src/results.js';
import { crawlDomain } from '../../../packages/crawler-engine/src/index.js';
import { analyze } from '../../../packages/seo-engine/src/index.js';
import { performanceWithFallback as pageSpeed } from '../../../packages/performance-engine/src/index.js';
import { explainIssues, available, providerFailure,executePrompt } from '../../../packages/ai-providers/src/index.js';
import { summarizeAudit } from '../../../src/audit-result.mjs';
import { runVisibility, type Tracking } from '../../../packages/visibility-engine/src/index.js';
import { Platform } from '../../api/src/platform.js';
import { releaseInterruptedSearchConsole } from '../../../packages/database/src/search-console-usage.js';
import { environment, type Environment } from '../../../packages/contracts/src/index.js';
import { runInput, trackingInput } from '../../../packages/contracts/src/index.js';
import { settleUsage } from '../../../packages/database/src/usage.js';
import { requireTools } from '../../api/src/tool-access.js';
import { recommendationsConfigured, performanceEnabled } from '../../../src/providers.mjs';
import { processWorkflow } from './workflows.js';
const logger = pino();
export const queueName = 'expert-analysis-v1';
type RunPayload = { pages: number; maxDepth?:number;startUrl?:string;actorId?:string;performance: boolean; ai: boolean; rendered?: boolean; domain: string; brand: string } & Tracking;
export type Engines = { crawl: typeof crawlDomain; performance: typeof pageSpeed; explain: typeof explainIssues; visibility: typeof runVisibility;execute?:typeof executePrompt };
function updateRun(tx: Transaction, product: string, id: string, data: Pick<Prisma.AuditRunUpdateInput, 'status' | 'result' | 'error' | 'finishedAt'>) {
  return product === 'audit' ? tx.auditRun.update({ where: { id }, data }) : tx.visibilityRun.update({ where: { id }, data });
}
export async function processExecution(db: Database, id: string, engines: Engines = { crawl: crawlDomain, performance: pageSpeed, explain: explainIssues, visibility: runVisibility }, env = environment.parse(process.env)) {
  const execution = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "JobExecution" WHERE id=${id} FOR UPDATE`;
    const row = await tx.jobExecution.findUniqueOrThrow({ where: { id } });
    if (!['queued', 'running'].includes(row.status)) return null;
    // A lost worker may have already sent paid requests. Never replay those requests automatically.
    if (row.status === 'running') {
      await tx.jobExecution.update({ where: { id }, data: { status: 'failed', errorCode: 'INTERRUPTED_REVIEW_REQUIRED' } });
      await updateRun(tx, row.product, row.runId, { status: 'failed', error: 'Worker interrupted; review provider usage before submitting again', finishedAt: new Date() });
      await settleUsage(tx,row.runId,'charged','Interrupted processing; provider usage requires review');
      return null;
    }
    const p = await tx.project.findUniqueOrThrow({ where: { id: row.projectId } });
    const entitlement = await tx.productEntitlement.findUnique({ where: { workspaceId_productCode: { workspaceId: row.workspaceId, productCode: row.product } } });
    if (p.archivedAt || !entitlement?.enabled) {
      await tx.jobExecution.update({ where: { id }, data: { status: 'cancelled', errorCode: 'ACCESS_REVOKED' } });
      await updateRun(tx, row.product, row.runId, { status: 'cancelled', error: 'Project or product access revoked before execution', finishedAt: new Date() }); await settleUsage(tx,row.runId,'released','Access revoked before processing');return null;
    }
    const pending=row.product==='audit'?await tx.auditRun.findUniqueOrThrow({where:{id:row.runId}}):await tx.visibilityRun.findUniqueOrThrow({where:{id:row.runId}});
    const input=pending.input as unknown as RunPayload;
    try {
      const quota=await new Platform(db,env).quota(tx,p.workspaceId,row.product);
      if(quota.used>quota.limit)throw new Error('Monthly allowance reduced before processing');
      if(row.product==='audit'&&input.pages>quota.pages)throw new Error('Saved page count exceeds the current plan');
      if(input.actorId){const actor=await tx.user.findUnique({where:{id:input.actorId}});const member=await tx.workspaceMember.findUnique({where:{workspaceId_userId:{workspaceId:p.workspaceId,userId:input.actorId}}});if(!actor?.emailVerified||actor.accountDisabled||actor.mustChangePassword||!member||member.role==='viewer')throw new Error('Scan authorizer no longer has permission');await requireTools(tx,actor.id,p.workspaceId,row.product==='visibility'?['visibility']:['crawl',...(input.performance?['speed']:[]),...(input.ai?['explanation']:[])]);}
    } catch {
      await tx.jobExecution.update({where:{id},data:{status:'cancelled',errorCode:'SAVED_OPTIONS_UNAVAILABLE'}});
      await updateRun(tx,row.product,row.runId,{status:'cancelled',error:'Saved scan options or permissions are no longer available. Review the plan and service access.',finishedAt:new Date()});
      await settleUsage(tx,row.runId,'released','Saved options or access unavailable before processing');return null;
    }
    await tx.jobExecution.update({ where: { id }, data: { status: 'running', attempts: { increment: 1 } } });
    const run = await updateRun(tx, row.product, row.runId, { status: 'running' });
    return { ...row, project: p, input: run.input as unknown as RunPayload };
  });
  if (!execution) return;
  const controller=new AbortController();let observed:Record<string,any>|undefined;
  const isCancelled=async()=>{const job=await db.jobExecution.findUniqueOrThrow({where:{id:execution.id},select:{cancelRequestedAt:true}});if(job.cancelRequestedAt)controller.abort();return controller.signal.aborted;};
  let checking=false;
  const cancelTimer=execution.product==='audit'?setInterval(()=>{if(checking)return;checking=true;void isCancelled().catch(()=>{}).finally(()=>{checking=false;});},500):null;
  const stage=async(name:string)=>{if(execution.product==='audit')await db.auditRun.updateMany({where:{id:execution.runId,status:'running'},data:{progress:{stage:name,note:controller.signal.aborted?'Stop requested; retaining observed results.':'Measured results update as each page is collected.'}}});};
  try {
    const { input, product } = execution;
    const budgets = new Platform(db, env);
    await db.$transaction(async tx => {
      await budgets.reserve(tx, 'execution:ai', product === 'visibility' ? input.prompts.length * input.providers.length : input.ai ? 1 : 0);
      await budgets.reserve(tx, 'execution:pagespeed', product === 'audit' && input.performance ? 2 : 0);
    });
    let result: Record<string, any>, status: 'completed' | 'partial' | 'failed' | 'cancelled';
    if (product === 'audit') {
      await stage('crawl');
      const progress=async(snapshot:Record<string,any>)=>{const saved=analyze(snapshot);saved.pageEvidence=auditEvidence(saved);observed=saved;await db.auditRun.updateMany({where:{id:execution.runId,status:'running'},data:{result:observed as Prisma.InputJsonValue,progress:{stage:controller.signal.aborted?'stopping':'crawl',collectedPages:snapshot.pages.length,requestedPages:input.pages,attemptedUrls:snapshot.attempted??0}}});};
      const crawl = await isCancelled()?{pages:[],errors:[],coverage:{stopReason:'cancelled'}}:await engines.crawl(input.domain, input.pages,{startUrl:input.startUrl,maxDepth:input.maxDepth,signal:controller.signal,onProgress:progress});
      result = analyze(crawl);result.pageEvidence=auditEvidence(result);
      if (result.pages.length && input.rendered && !await isCancelled()) { const { renderedEvidence } = await import('../../../packages/performance-engine/src/browser.js'); try { result.rendered = await renderedEvidence(input.domain); } catch { result.rendered = { status: 'failed', error: 'Rendered evidence unavailable; source HTML remains available.' }; } }
      if (result.pages.length && input.performance && !await isCancelled()) {await stage('speed');
        if(engines.performance===pageSpeed&&!performanceEnabled()){const failure={status:'failed',source:'pagespeed',code:'PROVIDER_UNAVAILABLE',error:'The saved speed service is currently unavailable; no replacement options were used.'};result.performance={status:'configuration_required',mobile:failure,desktop:failure};}
        else {const attempts=await db.providerAttempt.createManyAndReturn({data:['mobile','desktop'].map(strategy=>({workspaceId:execution.workspaceId,projectId:execution.projectId,runKey:execution.runId,provider:'pagespeed',operation:`speed-${strategy}`}))});try { result.performance = await engines.performance(input.startUrl??input.domain,{shouldStop:isCancelled}); } catch (error) { const failure = providerFailure(error, 'PageSpeed'); result.performance = { status: 'attempted', mobile: failure, desktop: failure }; }
        for(const attempt of attempts){const value=result.performance[attempt.operation.replace('speed-','')];if(value?.code==='CANCELLED_BEFORE_REQUEST'&&value.status==='skipped'){await db.providerAttempt.delete({where:{id:attempt.id}});continue;}await db.providerAttempt.update({where:{id:attempt.id},data:{provider:value?.source==='lighthouse'?'lighthouse':'pagespeed',status:value?.scores?'completed':'failed',code:value?.code??null,finishedAt:new Date()}});}}
      }
      if (result.pages.length && input.ai && result.issues.length && !await isCancelled()) {await stage('explanation');
        if(engines.explain===explainIssues&&!recommendationsConfigured()){result.aiFailure={code:'PROVIDER_UNAVAILABLE',error:'Saved AI service is currently unavailable; no replacement options were used.'};result.aiExplanation=null;result.aiNote=result.aiFailure.error;}
        else {const attempt=await db.providerAttempt.create({data:{workspaceId:execution.workspaceId,projectId:execution.projectId,runKey:execution.runId,provider:process.env.GEMINI_API_KEY?'gemini':'openai',model:process.env.GEMINI_MODEL??process.env.OPENAI_MODEL,operation:'explanation'}});try { result.aiExplanation = await engines.explain(result.issues); } catch (error) { result.aiExplanation = null; result.aiFailure = providerFailure(error); result.aiNote = `${result.aiFailure.error} Rule-based recommendations remain available.`; }await db.providerAttempt.update({where:{id:attempt.id},data:{status:result.aiExplanation?'completed':'failed',code:result.aiFailure?.code??null,finishedAt:new Date()}});}
      }
      observed=result;status = await isCancelled()?'cancelled':summarizeAudit(result, input).status;
      if (result.rendered?.status === 'failed' && status === 'completed') status = 'partial';
    } else {
      if (!input.providers.every(p => available().includes(p))) throw new Error('PROVIDER_DISABLED');
      if(engines.visibility===runVisibility){result=await engines.visibility(execution.project,input,async(provider,prompt)=>{const attempt=await db.providerAttempt.create({data:{workspaceId:execution.workspaceId,projectId:execution.projectId,runKey:execution.runId,provider,operation:'visibility'}});try{const answer=await (engines.execute??executePrompt)(provider,prompt);await db.providerAttempt.update({where:{id:attempt.id},data:{status:'completed',model:answer.model,finishedAt:new Date()}});return answer;}catch(error){await db.providerAttempt.update({where:{id:attempt.id},data:{status:'failed',code:providerFailure(error).code,finishedAt:new Date()}});throw error;}});}
      else {const attempt=await db.providerAttempt.create({data:{workspaceId:execution.workspaceId,projectId:execution.projectId,runKey:execution.runId,provider:input.providers.join(','),operation:'visibility'}});result = await engines.visibility(execution.project, input);await db.providerAttempt.update({where:{id:attempt.id},data:{status:result.successful?'completed':'failed',code:result.successful?null:result.responses?.[0]?.code??'NO_USABLE_ANSWER',finishedAt:new Date()}});}
      status = result.successful === 0 ? 'failed' : result.failed ? 'partial' : 'completed';
    }
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "JobExecution" WHERE id=${execution.id} FOR UPDATE`;
      const finalJob=await tx.jobExecution.findUniqueOrThrow({where:{id:execution.id}});
      if(product==='audit'&&finalJob.cancelRequestedAt)status='cancelled';
      const hasEvidence=!!result.pages?.length||!!result.successful;
      await updateRun(tx, product, execution.runId, { status, result: result as Prisma.InputJsonValue, finishedAt: new Date(), error: status==='cancelled'?'Stopped at your request. Only observed results are included.':status === 'failed' ? 'No usable measurements collected' : null });
      if (product === 'audit') await persistAuditDetails(tx, execution.workspaceId, execution.runId, result);
      else await persistVisibilityDetails(tx, execution.workspaceId, execution.runId, result);
      await tx.jobExecution.update({ where: { id }, data: { status } });
      if(product==='audit')await tx.auditRun.update({where:{id:execution.runId},data:{progress:{stage:status,collectedPages:result.pages?.length??0,requestedPages:input.pages}}});
      const providerRequests=await tx.providerAttempt.count({where:{runKey:execution.runId}});
      await settleUsage(tx,execution.runId,!hasEvidence&&!providerRequests?'released':'charged',!hasEvidence&&!providerRequests?'No usable results and no optional provider requests':providerRequests?'Work completed or optional provider requests attempted':'Usable HTML findings collected');
      await tx.notification.create({ data: { workspaceId: execution.workspaceId, kind: `scan_${status}`, payload: { projectId: execution.projectId, product, runId: execution.runId, message: `Your ${product} scan is ${status}.` } } });
    }, { timeout: 30000 });
  } catch (error) {
    if(execution.product==='audit'&&await isCancelled()){
      const result=observed??{pages:[],errors:[],scope:'Stopped before usable page evidence was collected.'};
      await db.$transaction(async tx=>{
        await updateRun(tx,'audit',execution.runId,{status:'cancelled',result:result as Prisma.InputJsonValue,finishedAt:new Date(),error:'Stopped at your request. Only observed results are included.'});
        await persistAuditDetails(tx,execution.workspaceId,execution.runId,result);
        await tx.jobExecution.update({where:{id:execution.id},data:{status:'cancelled'}});
        const attempts=await tx.providerAttempt.count({where:{runKey:execution.runId}});
        await settleUsage(tx,execution.runId,result.pages?.length||attempts?'charged':'released',result.pages?.length?'Observed partial HTML results retained':attempts?'Provider request already attempted':'Stopped before usable evidence or provider requests');
      });return;
    }
    const errorCode = error instanceof Error && ['PROVIDER_DISABLED', 'Daily provider budget exhausted'].includes(error.message) ? error.message === 'PROVIDER_DISABLED' ? 'PROVIDER_DISABLED' : 'PROVIDER_BUDGET_EXHAUSTED' : 'ANALYSIS_FAILED';
    logger.error({ event: 'analysis_failed', executionId: execution.id, product: execution.product, errorCode, errorType: error instanceof Error ? error.name : 'unknown' });
    await db.$transaction(async tx => {
      await updateRun(tx, execution.product, execution.runId, { status: 'failed', error: 'Analysis failed. Check provider configuration and website accessibility.', finishedAt: new Date() });
      await tx.jobExecution.update({ where: { id }, data: { status: 'failed', errorCode } });
      await tx.providerAttempt.updateMany({where:{runKey:execution.runId,status:'running'},data:{status:'failed',code:errorCode,finishedAt:new Date()}});
      const attempted=await tx.providerAttempt.count({where:{runKey:execution.runId}});
      await settleUsage(tx,execution.runId,attempted?'charged':'released',attempted?'External provider requests attempted before failure':'Failed before optional provider requests; no usable saved result');
      await tx.notification.create({ data: { workspaceId: execution.workspaceId, kind: 'scan_failed', payload: { projectId: execution.projectId, runId: execution.runId, product: execution.product, message: 'Scan failed; no results were invented.' } } });
    });
    throw new Error('ANALYSIS_FAILED');
  }finally{if(cancelTimer)clearInterval(cancelTimer);}
}
export async function executeSchedule(platform:Platform,s:{workspaceId:string;projectId:string;product:'audit'|'visibility';options:Prisma.JsonValue;authorizedById:string|null}) {
  let message='Scheduled run skipped: review saved settings, permissions, provider configuration, active scans and allowance.';
  try {
    const user=s.authorizedById?await platform.db.user.findUnique({where:{id:s.authorizedById}}):null;
    if(!user)throw new Error('The person who authorized this schedule is unavailable. Save the schedule again.');
    const saved=s.options&&typeof s.options==='object'&&!Array.isArray(s.options)?s.options:{};
    const {tracking,...options}=saved as Record<string,unknown>;
    await platform.queue(user,s.projectId,runInput.parse({...options,product:s.product,consent:true}),tracking?trackingInput.parse(tracking):undefined);
    await platform.db.monitoringSchedule.update({where:{projectId_product:{projectId:s.projectId,product:s.product}},data:{lastStatus:'queued',lastMessage:'Queued using the saved scan options.',lastAt:new Date()}});
    return {status:'queued'};
  } catch(error) {
    if(error instanceof Error&&('getStatus' in error||error.message.startsWith('The person who authorized')))message=error.message.slice(0,300);
    await platform.db.$transaction(async tx=>{await tx.monitoringSchedule.updateMany({where:{projectId:s.projectId,product:s.product},data:{lastStatus:'skipped',lastMessage:message,lastAt:new Date()}});await tx.notification.create({data:{workspaceId:s.workspaceId,kind:'schedule_skipped',payload:{projectId:s.projectId,product:s.product,message}}});});
    return {status:'skipped'};
  }
}
export async function startWorker(env: Environment, database?: Database, engines?: Engines) {
  const db = database ?? createDatabase(env.DATABASE_URL);
  if (/(?:^|-)(?:qa|test|e2e)(?:-|$)/i.test(env.QUEUE_PREFIX)) {
    const [target] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    if (!target || !/(?:^|_)(?:qa|test|e2e)(?:_|$)/i.test(target.name)) {
      if (!database) await db.$disconnect();
      throw new Error('QA/test workers require a separate QA/test database; customer databases are not allowed.');
    }
  }
  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  connection.on('error', () => logger.warn({ event: 'redis_unavailable' }));
  const queue = new Queue(env.QUEUE_PREFIX, { connection });
  const platform = new Platform(db, env);
  const worker = new Worker(env.QUEUE_PREFIX, async (job: Job<{ executionId?: string;workflowId?:string }>) => {if(job.data.workflowId)return processWorkflow(db,job.data.workflowId,env);if(job.data.executionId)return processExecution(db,job.data.executionId,engines,env);throw new Error('Invalid queue payload');}, { connection, concurrency: 2, maxStalledCount: 1 });
  worker.on('error', () => logger.error({ event: 'queue_worker_error' }));
  let busy = false, stopping = false;
  const tick = async () => {
    if (busy || stopping) return; busy = true;
    try {
      await connection.set(`${env.QUEUE_PREFIX}:heartbeat`, new Date().toISOString(), 'EX', 30);
      for (const s of await db.monitoringSchedule.findMany({ where: { enabled: true, nextAt: { lte: new Date() } }, take: 20 })) {
        const claimed = await db.monitoringSchedule.updateMany({ where: { projectId: s.projectId, product: s.product, nextAt: s.nextAt, enabled: true }, data: { nextAt: new Date(Date.now() + s.intervalDays * 86400000) } });
        if (!claimed.count) continue;
        await executeSchedule(platform,s);
      }
      for (const row of await db.jobExecution.findMany({ where: { status: 'queued' }, orderBy: { createdAt: 'asc' }, take: 50 })) {
        await queue.add(row.product, { executionId: row.id }, { jobId: row.id, attempts: 1, removeOnComplete: { age: 604800 }, removeOnFail: { age: 2592000 } });
        await db.jobExecution.updateMany({ where: { id: row.id, dispatchedAt: null }, data: { dispatchedAt: new Date() } });
      }
      for(const row of await db.workflowRun.findMany({where:{status:'queued'},orderBy:{createdAt:'asc'},take:20})){await queue.add(row.kind,{workflowId:row.id},{jobId:`workflow-${row.id}`,attempts:1,removeOnComplete:{age:604800},removeOnFail:{age:2592000}});await db.workflowRun.updateMany({where:{id:row.id,dispatchedAt:null},data:{dispatchedAt:new Date()}});}
      await db.switchGrant.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await db.integrationOAuthState.deleteMany({where:{expiresAt:{lt:new Date()}}});
      await releaseInterruptedSearchConsole(db);
    } catch { logger.error({ event: 'worker_dispatch_failed' }); }
    finally { busy = false; }
  };
  const timer = setInterval(() => { void tick(); }, 2000); await tick();
  return { worker, queue, db, async close() { stopping = true; clearInterval(timer); while (busy) await new Promise(r => setTimeout(r, 20)); await worker.close(); await queue.close(); await connection.quit(); if (!database) await db.$disconnect(); } };
}
