import test from 'node:test';
import assert from 'node:assert/strict';
import { isolatedDatabase,waitFor } from './helpers.js';
import { Platform } from '../../apps/api/src/platform.js';
import { Workflows } from '../../apps/api/src/workflows.js';
import { CatalogController } from '../../apps/api/src/catalog-controller.js';
import { processWorkflow,type WorkflowEngines } from '../../apps/worker/src/workflows.js';
import { processExecution,type Engines } from '../../apps/worker/src/worker.js';
import { environment,toolDefaultsInput,gscReportInput } from '../../packages/contracts/src/index.js';
import { sourceModel,patchSource,inertHTML } from '../../packages/seo-engine/src/source-content.js';
import { baselineDraft } from '../../packages/seo-engine/src/content.js';
import { normalizeRankings } from '../../packages/seo-engine/src/rankings.js';
import { auditEvidence } from '../../packages/seo-engine/src/audit-evidence.js';
import { parseHtml } from '../../packages/crawler-engine/src/index.js';
import { analyze } from '../../packages/seo-engine/src/index.js';
import { pageSpeed } from '../../src/providers.mjs';

const html='<!doctype html><html lang="en"><head><title>Original title</title><meta name="description" content="Original description"><style>.layout {display:grid}</style></head><body><nav><p>Navigation unchanged</p></nav><main class="layout"><h1>Service heading</h1><p>Verified original facts &amp; details.</p><section data-keep="yes"><h2>Second heading</h2><p>Second original body.</p><p>Keep <strong>complex</strong> markup.</p></section></main><form action="https://example.net"><p>Form copy unchanged</p><input name="secret"></form><script>alert(1)</script><img src="https://example.net/pixel" onerror="alert(2)"><iframe srcdoc="<script>alert(3)</script>"></iframe></body></html>';
const page=parseHtml(html,'https://example.com/service');
async function fixture(){const isolated=await isolatedDatabase(),db=isolated.db,env=environment.parse({...process.env,NODE_ENV:'test',MAX_DAILY_AI_REQUESTS:1000});const platform=new Platform(db,env),user=await db.user.create({data:{email:'phase-two@example.com',name:'Phase two',emailVerified:true}}),workspace=await platform.createWorkspace(user,{name:'Phase two team'}),project=await platform.createProject(user,{workspaceId:workspace.id,domain:'example.com',brand:'Example'});return {...isolated,env,platform,user,workspace,project};}

test('source patching preserves original structure, accepts only matched text ranges and blocks active preview resources',()=>{
 const model=sourceModel(html);assert.equal(model.sections.length,2);assert.deepEqual(sourceModel(html),model);
 const draft={...baselineDraft(page,[]),title:'Suggested <title>',sections:model.sections.map((s,index)=>({...s,heading:`New heading ${index}`,body:`New body ${index} <script>`,reason:'Clarity'}))};
 const selection={version:0,reviewed:true as const,title:'apply' as const,description:'skip' as const,sections:model.sections.map((s,index)=>({id:s.id,state:index===0?'apply' as const:'skip' as const}))};
 const patched=patchSource(html,model,draft,selection);assert(patched.includes('<main class="layout"><h1>New heading 0</h1><p>New body 0 &lt;script&gt;</p>'));assert(patched.includes('<section data-keep="yes"><h2>Second heading</h2><p>Second original body.</p><p>Keep <strong>complex</strong> markup.</p></section>'));assert(patched.includes('Original description'));assert(patched.includes('<nav><p>Navigation unchanged</p></nav>'));
 assert.throws(()=>patchSource(html+' ',model,draft,selection),/Source changed/);assert.throws(()=>patchSource(html,model,draft,{...selection,sections:[selection.sections[0]!,selection.sections[0]!]}),/every source section/);
 assert.throws(()=>patchSource(html,model,{...draft,sections:[]},selection),/matched suggestion/);
 const inert=inertHTML(patched);assert(!/<script|<iframe|<form\b|\sonerror=|\ssrc=/i.test(inert));assert(inert.includes('Content-Security-Policy'));assert(inert.includes('data-keep="yes"'));assert(inert.includes('disabled'));assert(inert.includes('style-src'));
 const quoteSource='<title>Test</title><meta name="description" content=unquoted><h1>Text</h1>';const noRange=sourceModel(quoteSource);assert(!noRange.descriptionRange);assert.throws(()=>patchSource(quoteSource,noRange,draft,{...selection,description:'apply',title:'skip',sections:noRange.sections.map(s=>({id:s.id,state:'skip'}))}),/cannot be safely patched/);
});

test('ranking evidence separates exact page, same-host domain and safe AI Overview citations; audit categories leave scoring unchanged',()=>{
 const result=normalizeRankings({search_metadata:{status:'Success'},organic_results:[{position:2,link:'https://www.example.com/other',title:'Other page'},{position:5,link:'https://example.com/service',title:'Target'},{position:1,link:'https://sub.example.com/service'},{position:3,link:'javascript:alert(1)'}],ai_overview:{text:'Observed overview',references:[{link:'https://example.org/source'},{link:'javascript:alert(1)'}]}},page.url);
 assert.equal(result.position,5);assert.equal(result.domainPosition,2);assert.equal(result.domainHits.length,2);assert.deepEqual(result.aiOverview?.sources,['https://example.org/source']);assert.equal(normalizeRankings({search_metadata:{status:'Success'},organic_results:[]},page.url).position,null);
 const measured=analyze({pages:[page],errors:[]}),score=measured.score,checks=measured.checks;const evidence=auditEvidence(measured);assert.equal(measured.score,score);assert.equal(measured.checks,checks);assert.equal(measured.scoringVersion,'html-v2');assert(evidence[0].categories.some((x:any)=>x.category==='links'&&x.status==='not_checked'));assert(evidence[0].categories.some((x:any)=>x.category==='structured-data'&&x.status==='warning'));
});

test('project defaults persist and remain tenant/writer scoped; Search Console accepts explicit additional breakdown dimensions',async()=>{
 const f=await fixture();try{
  f.platform.identity=async()=>f.user;const controller=new CatalogController(f.platform),defaults={url:page.url,keywords:['service'],country:'in',language:'en',device:'mobile'};await controller.saveDefaults({} as any,f.project.id,defaults);assert.deepEqual(await controller.defaults({} as any,f.project.id),defaults);assert.equal(await f.db.workflowRun.count(),0);assert.equal(await f.db.usageLedger.count(),0);
  await assert.rejects(controller.saveDefaults({} as any,f.project.id,{...defaults,url:'https://foreign.com/'}),/project website/);
  await f.db.workspaceMember.update({where:{workspaceId_userId:{workspaceId:f.workspace.id,userId:f.user.id}},data:{role:'viewer'}});await assert.rejects(controller.saveDefaults({} as any,f.project.id,defaults),/denied/);assert.deepEqual(await controller.defaults({} as any,f.project.id),defaults);
  const foreign=await f.db.user.create({data:{email:'foreign-phase-two@example.com',name:'Foreign',emailVerified:true}});f.platform.identity=async()=>foreign;await assert.rejects(controller.defaults({} as any,f.project.id),/denied/);
  assert(!toolDefaultsInput.safeParse({...defaults,apiKey:'forbidden'}).success);for(const dimension of ['country','device','searchAppearance'])assert(gscReportInput.safeParse({dimension,startDate:new Date(Date.now()-10*86400000).toISOString().slice(0,10),endDate:new Date(Date.now()-3*86400000).toISOString().slice(0,10)}).success);
 }finally{await f.close();}
});

test('source-aware content reviews serialize decisions, reject stale versions and export only selected changes',async()=>{
 const f=await fixture();try{
  const workflows=new Workflows(f.platform),run=await workflows.create(f.user,f.project.id,{kind:'content',url:page.url,html,ai:false,consent:true});
  const engines:WorkflowEngines={crawl:async()=>{throw Error('No network expected');},draft:async()=>{throw Error();},rank:async()=>{throw Error();},explain:async()=>null,speed:async()=>({status:'not_requested'})};
  await processWorkflow(f.db,run.id,f.env,engines);const saved=await workflows.get(f.user,f.project.id,run.id),result=saved.result as any;assert.equal(result.sourceModel.sections.length,2);assert.equal(result.original.sourceHTML,html);
  result.draft.title='Edited title';result.draft.sections[0].body='Reviewed new facts';await f.db.workflowRun.update({where:{id:run.id},data:{result}});
  await assert.rejects(workflows.export(f.user,f.project.id,run.id,'html'),/Review/);
  const review={version:0,reviewed:true,title:'apply',description:'skip',sections:result.sourceModel.sections.map((s:any,i:number)=>({id:s.id,state:i===0?'apply':'skip'}))};
  const outcomes=await Promise.allSettled([workflows.review(f.user,f.project.id,run.id,review),workflows.review(f.user,f.project.id,run.id,review)]);assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal(outcomes.filter(x=>x.status==='rejected').length,1);
  const output=await workflows.export(f.user,f.project.id,run.id,'html');assert(output.body.includes('Edited title'));assert(output.body.includes('Reviewed new facts'));assert(output.body.includes('Second original body'));assert(!output.body.includes('<script>'));const copy=await workflows.export(f.user,f.project.id,run.id,'md');assert(copy.body.includes('Reviewed new facts'));assert(copy.body.includes('Second original body'));
  assert.equal((await workflows.get(f.user,f.project.id,run.id)).reviewVersion,1);
  await assert.rejects(workflows.review(f.user,f.project.id,run.id,{...review,version:1,sections:[{id:'unknown',state:'apply'}]}),/every source section/);assert.equal((await workflows.get(f.user,f.project.id,run.id)).reviewVersion,1);
 }finally{await f.close();}
});

test('running crawl cancellation preserves observed partial pages, skips later providers and settles once; empty stops release credits',async()=>{
 const f=await fixture();try{
  const engines:Engines={crawl:async(_domain,_limit,options)=>{await options?.onProgress?.({pages:[page],errors:[],attempted:1});assert.equal(((await f.db.auditRun.findFirstOrThrow({where:{status:'running'}})).result as any).pages.length,1);const running=await f.db.auditRun.findFirstOrThrow({where:{status:'running'}});await f.platform.cancelRun(f.user,f.project.id,running.id);await waitFor(async()=>options?.signal?.aborted);return {pages:[page],errors:[],coverage:{stopReason:'cancelled'}};},performance:async()=>{throw Error('No later speed requests');},explain:async()=>{throw Error('No later AI requests');},visibility:async()=>{throw Error('No visibility requests');}};
  const queued=await f.platform.queue(f.user,f.project.id,{product:'audit',pages:5,consent:true}),job=await f.db.jobExecution.findUniqueOrThrow({where:{runId:queued.id}});await processExecution(f.db,job.id,engines,f.env);const saved=await f.db.auditRun.findUniqueOrThrow({where:{id:queued.id}});assert.equal(saved.status,'cancelled');assert.equal((saved.result as any).pages.length,1);assert.equal(await f.db.crawledPage.count({where:{auditRunId:queued.id}}),1);assert.equal((await f.db.usageLedger.findUniqueOrThrow({where:{reservationKey:queued.id}})).state,'charged');assert.equal(await f.db.providerAttempt.count(),0);await processExecution(f.db,job.id,engines,f.env);assert.equal(await f.db.crawledPage.count({where:{auditRunId:queued.id}}),1);
  const empty=await f.platform.queue(f.user,f.project.id,{product:'audit',pages:1,consent:true}),emptyJob=await f.db.jobExecution.findUniqueOrThrow({where:{runId:empty.id}});engines.crawl=async()=>{await f.platform.cancelRun(f.user,f.project.id,empty.id);return {pages:[],errors:[]};};await processExecution(f.db,emptyJob.id,engines,f.env);assert.equal((await f.db.auditRun.findUniqueOrThrow({where:{id:empty.id}})).status,'cancelled');assert.equal((await f.db.usageLedger.findUniqueOrThrow({where:{reservationKey:empty.id}})).state,'released');
  assert.deepEqual(await f.platform.cancelRun(f.user,f.project.id,empty.id),{success:true});
 }finally{await f.close();}
});

test('a stop during an in-flight AI request retains its response and charges the already attempted work once',async()=>{
 const originalKey=process.env.GEMINI_API_KEY,originalModel=process.env.GEMINI_MODEL;process.env.GEMINI_API_KEY='phase-two-mocked-provider';process.env.GEMINI_MODEL='fixture-model';
 const f=await fixture();try{
  const queued=await f.platform.queue(f.user,f.project.id,{product:'audit',pages:1,ai:true,consent:true}),job=await f.db.jobExecution.findUniqueOrThrow({where:{runId:queued.id}});let calls=0;
  const engines:Engines={crawl:async()=>({pages:[page],errors:[]}),performance:async()=>{throw Error('No speed check selected');},visibility:async()=>{throw Error('No visibility check selected');},explain:async()=>{calls++;await f.platform.cancelRun(f.user,f.project.id,queued.id);return 'Measured findings explained by fixture';}};
  await processExecution(f.db,job.id,engines,f.env);const saved=await f.db.auditRun.findUniqueOrThrow({where:{id:queued.id}});assert.equal(saved.status,'cancelled');assert.equal((saved.result as any).aiExplanation,'Measured findings explained by fixture');assert.equal(calls,1);assert.equal((await f.db.usageLedger.findUniqueOrThrow({where:{reservationKey:queued.id}})).state,'charged');assert.equal((await f.db.providerAttempt.findFirstOrThrow({where:{runKey:queued.id}})).status,'completed');await processExecution(f.db,job.id,engines,f.env);assert.equal(calls,1);
 }finally{await f.close();if(originalKey===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=originalKey;if(originalModel===undefined)delete process.env.GEMINI_MODEL;else process.env.GEMINI_MODEL=originalModel;}
});

test('PageSpeed stops between mobile and desktop requests and keeps the already completed measurement',async()=>{
 const key=process.env.PAGESPEED_API_KEY,enabled=process.env.ENABLE_PAGESPEED;process.env.PAGESPEED_API_KEY='phase-two-mocked-speed';process.env.ENABLE_PAGESPEED='true';let calls=0;
 try{
  const result:any=await pageSpeed('example.com',async()=>{calls++;return new Response(JSON.stringify({lighthouseResult:{categories:Object.fromEntries(['performance','accessibility','seo','best-practices'].map(name=>[name,{score:.8}]))}}));},{shouldStop:async()=>calls===1});
  assert.equal(calls,1);assert.equal(result.mobile.scores.performance,80);assert.equal(result.desktop.status,'skipped');assert.equal(result.desktop.code,'CANCELLED_BEFORE_REQUEST');assert.equal(result.outcome,'partial');
  const f=await fixture();try{
   const queued=await f.platform.queue(f.user,f.project.id,{product:'audit',pages:1,performance:true,consent:true}),job=await f.db.jobExecution.findUniqueOrThrow({where:{runId:queued.id}});
   const engines:Engines={crawl:async()=>({pages:[page],errors:[]}),performance:async()=>{await f.platform.cancelRun(f.user,f.project.id,queued.id);return result;},explain:async()=>null,visibility:async()=>{throw Error('No visibility request');}};
   await processExecution(f.db,job.id,engines,f.env);assert.equal((await f.db.auditRun.findUniqueOrThrow({where:{id:queued.id}})).status,'cancelled');const traces=await f.db.providerAttempt.findMany({where:{runKey:queued.id}});assert.equal(traces.length,1);assert.equal(traces[0]?.operation,'speed-mobile');assert.equal(traces[0]?.status,'completed');assert.equal((await f.db.usageLedger.findUniqueOrThrow({where:{reservationKey:queued.id}})).state,'charged');
  }finally{await f.close();}
 }finally{if(key===undefined)delete process.env.PAGESPEED_API_KEY;else process.env.PAGESPEED_API_KEY=key;if(enabled===undefined)delete process.env.ENABLE_PAGESPEED;else process.env.ENABLE_PAGESPEED=enabled;}
});
