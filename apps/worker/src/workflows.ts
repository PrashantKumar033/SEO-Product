import { auditEvidence } from '../../../packages/seo-engine/src/audit-evidence.js';
import type { Database,Prisma } from '../../../packages/database/src/index.js';
import { workflowInput } from '../../../packages/contracts/src/index.js';
import { crawlDomain,parseHtml } from '../../../packages/crawler-engine/src/index.js';
import { analyze } from '../../../packages/seo-engine/src/index.js';
import { sourceModel } from '../../../packages/seo-engine/src/source-content.js';
import { baselineDraft,contentPrompt,parseDraft,keywordEvidence } from '../../../packages/seo-engine/src/content.js';
import { rankKeyword } from '../../../packages/seo-engine/src/rankings.js';
import { generateContentDraft,explainIssues,providerFailure } from '../../../src/providers.mjs';
import { performanceWithFallback } from '../../../packages/performance-engine/src/index.js';
import { settleUsage } from '../../../packages/database/src/usage.js';
import { requireTools } from '../../api/src/tool-access.js';
import { Platform } from '../../api/src/platform.js';
import type { Environment } from '../../../packages/contracts/src/index.js';
export type WorkflowEngines={crawl:typeof crawlDomain;draft:typeof generateContentDraft;rank:typeof rankKeyword;explain:typeof explainIssues;speed:typeof performanceWithFallback};
const defaults:WorkflowEngines={crawl:crawlDomain,draft:generateContentDraft,rank:rankKeyword,explain:explainIssues,speed:performanceWithFallback};
export async function processWorkflow(db:Database,id:string,env:Environment,engines:WorkflowEngines=defaults){
 const row=await db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM "WorkflowRun" WHERE id=${id} FOR UPDATE`;
  const run=await tx.workflowRun.findUniqueOrThrow({where:{id},include:{project:true}});
  if(!['queued','running'].includes(run.status))return null;
  if(run.status==='running'){await tx.workflowRun.update({where:{id},data:{status:'failed',finishedAt:new Date(),error:'Interrupted processing. Review provider usage before starting another check.'}});await settleUsage(tx,id,'charged','Interrupted workflow requires review');return null;}
  try {const actor=await tx.user.findUnique({where:{id:run.actorId}});if(!actor?.emailVerified||actor.accountDisabled||actor.mustChangePassword)throw Error();const member=await requireTools(tx,run.actorId,run.workspaceId,[run.kind==='page_audit'?'crawl':run.kind]);if(member.role==='viewer'||run.project.archivedAt)throw Error();const entitlement=await tx.productEntitlement.findUnique({where:{workspaceId_productCode:{workspaceId:run.workspaceId,productCode:'audit'}}});if(!entitlement?.enabled)throw Error();const input=workflowInput.parse(run.input);if(input.kind!=='rankings')await requireTools(tx,run.actorId,run.workspaceId,[...(input.performance?['speed']:[]),...(input.ai?[input.kind==='content'?'content':'explanation']:[])]);const quota=await new Platform(db,env).quota(tx,run.workspaceId,'audit');const limit=run.kind==='page_audit'?quota.limit:run.kind==='content'?quota.contentLimit:quota.rankingLimit;const start=new Date();start.setUTCDate(1);start.setUTCHours(0,0,0,0);const used=await tx.usageLedger.aggregate({where:{workspaceId:run.workspaceId,service:run.kind==='page_audit'?'audit':run.kind,state:{not:'released'},createdAt:{gte:start}},_sum:{units:true}});if((used._sum.units??0)>limit)throw Error();}
  catch {await tx.workflowRun.update({where:{id},data:{status:'cancelled',finishedAt:new Date(),error:'Service access or plan options changed before execution'}});await settleUsage(tx,id,'released','Access or allowance changed before processing');return null;}
  await tx.workflowRun.update({where:{id},data:{status:'running',attempts:{increment:1}}});return run;
 });
 if(!row)return;
 const platform=new Platform(db,env);
 const attempt=async<T>(provider:string,operation:string,fn:()=>Promise<T>):Promise<T>=>{const entry=await db.providerAttempt.create({data:{workspaceId:row.workspaceId,projectId:row.projectId,runKey:id,provider,operation}});try{const value=await fn();await db.providerAttempt.update({where:{id:entry.id},data:{status:'completed',finishedAt:new Date()}});return value;}catch(error){const failure=providerFailure(error);await db.providerAttempt.update({where:{id:entry.id},data:{status:'failed',code:failure.code,finishedAt:new Date()}});throw error;}};
 try{
  const input=workflowInput.parse(row.input);let result:Record<string,any>,status:'completed'|'partial'|'failed'='completed';
  if(input.kind==='rankings'){
   await db.$transaction(tx=>platform.reserve(tx,'execution:rankings',input.keywords.length));const responses=[];
   for(const keyword of input.keywords){try{responses.push({keyword,...await attempt('serpapi','rankings',()=>engines.rank({...input,keyword}))});}catch(error){responses.push({keyword,status:'failed',position:null,...providerFailure(error,'Keyword ranking')});}}
   const successful=responses.filter(x=>x.status==='completed').length;status=successful===responses.length?'completed':successful?'partial':'failed';result={responses,successful,context:{country:input.country,language:input.language,device:input.device,targetUrl:input.url},method:'Organic search snapshots are separate from AI answer visibility and Search Console average position.'};
  }else{
   if(input.ai)await db.$transaction(tx=>platform.reserve(tx,'execution:ai',1));if(input.performance)await db.$transaction(tx=>platform.reserve(tx,'execution:pagespeed',2));
   const crawl=input.html?{pages:[{...parseHtml(input.html,input.url),sourceProvided:true}],errors:[],pastedHTML:true,scope:'User-provided HTML snapshot; no live request, headers, rendering or indexing verification.'}:await engines.crawl(row.project.domain,1,{startUrl:input.url,maxDepth:0,captureSource:input.kind==='content'});
   if(!crawl.pages.length)throw Error('No usable page source');const page=crawl.pages[0];result={...analyze(crawl),keywordEvidence:keywordEvidence(page,input.keywords),original:{url:input.url,title:page.title,description:page.description,headings:page.headings,textExcerpt:page.textExcerpt,sourceHTML:input.html??page.sourceHTML??null},collectedAt:new Date().toISOString()};
   result.pageEvidence=auditEvidence(result);
   if(input.kind==='content'){
    result.draft=baselineDraft(page,input.keywords);result.draftSource='source-derived';
    if(result.original.sourceHTML){result.sourceModel=sourceModel(result.original.sourceHTML);page.sourceSections=result.sourceModel.sections;if(page.sourceSections.length)result.draft.sections=page.sourceSections.map((s:any)=>({id:s.id,heading:s.heading,body:s.body,reason:'Original source text retained for section review.'}));}
    if(input.ai)try{const generated=await attempt(process.env.GEMINI_API_KEY?'gemini':'openai','content',async()=>{const value=await engines.draft(contentPrompt(page,input.keywords,input.instructions));const draft=parseDraft(value.text);if(page.sourceSections?.length){const ids=draft.sections.map(s=>s.id);if(new Set(ids).size!==ids.length||ids.length!==page.sourceSections.length||page.sourceSections.some((s:any)=>!ids.includes(s.id)))throw Error('AI draft did not preserve source section identities');}return {...value,draft};});result.draft=generated.draft;result.draftSource='ai';result.provider=generated.provider;result.model=generated.model;}catch(error){status='partial';result.aiFailure=providerFailure(error);result.note='AI rewriting was unavailable. The source-derived starting draft remains available; it is not an AI rewrite.';}
   }else if(input.ai&&result.issues.length)try{result.aiExplanation=await attempt(process.env.GEMINI_API_KEY?'gemini':'openai','page-explanation',()=>engines.explain(result.issues));if(!result.aiExplanation)status='partial';}catch(error){status='partial';result.aiFailure=providerFailure(error);}
   if(input.performance){try{result.performance=await attempt('pagespeed','page-speed',async()=>{const value=await engines.speed(input.url);if(!value.mobile?.scores&&!value.desktop?.scores)throw Object.assign(new Error('No usable speed measurement'),{code:'NO_USABLE_MEASUREMENT'});return value;});}catch(error){const failure=providerFailure(error,'PageSpeed');result.performance={mobile:failure,desktop:failure};}if(!result.performance.mobile?.scores||!result.performance.desktop?.scores)status='partial';}
  }
  await db.$transaction(async tx=>{await tx.workflowRun.update({where:{id},data:{status,result:result as Prisma.InputJsonValue,finishedAt:new Date(),error:status==='failed'?'No usable provider measurements':null}});const requests=await tx.providerAttempt.count({where:{runKey:id}});await settleUsage(tx,id,status==='failed'&&!requests?'released':'charged',requests?'External provider request attempted':'Usable page/source analysis completed');await tx.notification.create({data:{workspaceId:row.workspaceId,kind:`tool_${status}`,payload:{projectId:row.projectId,runId:id,message:`${row.kind.replaceAll('_',' ')} is ${status}.`}}});});
 }catch(error){await db.$transaction(async tx=>{await tx.workflowRun.update({where:{id},data:{status:'failed',finishedAt:new Date(),error:'No usable tool result. Check website accessibility, permissions and provider configuration.'}});const requests=await tx.providerAttempt.count({where:{runKey:id}});await settleUsage(tx,id,requests?'charged':'released',requests?'Provider request attempted before failure':'No usable result and no optional provider request');});}
}
