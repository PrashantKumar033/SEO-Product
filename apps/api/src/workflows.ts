import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { workflowInput, pageQuery } from '../../../packages/contracts/src/index.js';
import { Prisma } from '../../../packages/database/src/index.js';
import { settleUsage,creditPolicy } from '../../../packages/database/src/usage.js';
import { rankingsConfigured } from '../../../packages/seo-engine/src/rankings.js';
import { contentSelection,sourceModel,patchSource,inertHTML } from '../../../packages/seo-engine/src/source-content.js';
import { draftHTML, draftSchema } from '../../../packages/seo-engine/src/content.js';
import { recommendationsConfigured,performanceEnabled } from '../../../src/providers.mjs';
import { requireTools,tools } from './tool-access.js';
import { Platform,type Identity } from './platform.js';
import { findAdmission, rememberAdmission, requireReadyWriter } from './admission.js';
export class Workflows {
  constructor(readonly platform:Platform){}
  async setup(user:Identity,projectId:string){const p=await this.platform.project(user.id,projectId,undefined,'audit');const member=await requireTools(this.platform.db,user.id,p.workspaceId,[]);const allowed=member.workspace.accessTemplate?.allowedTools;const blocked=[...(member.blockedTools as string[]),...(member.workspace.blockedTools as string[])];const q=await this.platform.quota(this.platform.db,p.workspaceId,'audit');const start=new Date();start.setUTCDate(1);start.setUTCHours(0,0,0,0);const usage=await this.platform.db.usageLedger.groupBy({by:['service'],where:{workspaceId:p.workspaceId,state:{not:'released'},createdAt:{gte:start}},_sum:{units:true}});return {ai:recommendationsConfigured(),performance:performanceEnabled(),rankings:rankingsConfigured(),canWrite:member.role!=='viewer',allowedTools:tools.filter(t=>!blocked.includes(t)&&(!Array.isArray(allowed)||allowed.includes(t))),allowances:{audit:q.limit,content:q.contentLimit,rankings:q.rankingLimit},usage:Object.fromEntries(usage.map(x=>[x.service,x._sum.units??0])),creditPolicy};}
  async create(user:Identity,projectId:string,raw:unknown){
    const {idempotencyKey,...data}=workflowInput.parse(raw), p=await this.platform.project(user.id,projectId,['owner','admin','analyst'],'audit');
    if(new URL(data.url).hostname.replace(/^www\./,'')!==p.domain.replace(/^www\./,''))throw new BadRequestException('Use a page URL on this project website');
    const service=data.kind==='page_audit'?'audit':data.kind;
    return this.platform.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id=${p.workspaceId} FOR UPDATE`;
      await requireReadyWriter(tx,user.id,p.workspaceId);
      await requireTools(tx,user.id,p.workspaceId,[data.kind==='page_audit'?'crawl':data.kind,...(data.kind!=='rankings'&&data.ai?[data.kind==='content'?'content':'explanation']:[]),...(data.kind!=='rankings'&&data.performance?['speed']:[])]);
      const admission={workspaceId:p.workspaceId,projectId,actorId:user.id,purpose:`tool:${data.kind}`,key:idempotencyKey};
      const replay=await findAdmission(tx,admission,data);
      if(replay){const run=await tx.workflowRun.findFirst({where:{id:replay.runKey,workspaceId:p.workspaceId,projectId,kind:data.kind}});if(!run)throw new ConflictException('The saved check is no longer available. Start a new check.');return {id:run.id,status:run.status,replayed:true};}
      if(data.kind==='rankings'&&!rankingsConfigured())throw new BadRequestException('Add the ranking provider key and explicitly enable paid SERP requests on the server first.');
      if(data.kind!=='rankings'&&data.ai&&!recommendationsConfigured())throw new BadRequestException('AI content/explanation service is not configured');
      if(data.kind!=='rankings'&&data.performance&&!performanceEnabled())throw new BadRequestException('Speed service is not configured');
      if(await tx.workflowRun.count({where:{projectId,kind:data.kind,status:{in:['queued','running']}}}))throw new ConflictException('This tool already has a check waiting or running');
      const quota=await this.platform.quota(tx,p.workspaceId,'audit'),units=data.kind==='rankings'?data.keywords.length:1;
      const limit=service==='audit'?quota.limit:service==='content'?quota.contentLimit:quota.rankingLimit;
      const now=new Date(),start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
      const used=await tx.usageLedger.aggregate({where:{workspaceId:p.workspaceId,service,state:{not:'released'},createdAt:{gte:start}},_sum:{units:true}});
      if((used._sum.units??0)+units>limit)throw new BadRequestException('Monthly allowance for this service has been reached');
      if(data.kind==='rankings')await this.platform.reserve(tx,'rankings',units);
      else {if(data.ai)await this.platform.reserve(tx,'ai',1);if(data.performance)await this.platform.reserve(tx,'pagespeed',2);}
      const run=await tx.workflowRun.create({data:{workspaceId:p.workspaceId,projectId,kind:data.kind,actorId:user.id,input:data as Prisma.InputJsonValue}});
      await tx.usageLedger.create({data:{workspaceId:p.workspaceId,product:'audit',service,state:'reserved',units,reservationKey:run.id}});
      await tx.auditLog.create({data:{workspaceId:p.workspaceId,actorId:user.id,action:`${data.kind}_queued`,subject:run.id}});
      await rememberAdmission(tx,admission,data,run.id);
      return {id:run.id,status:run.status};
    });
  }
  async list(user:Identity,projectId:string,raw:unknown){const p=await this.platform.project(user.id,projectId);const {page,limit,q,status}=pageQuery.parse(raw);const where:Prisma.WorkflowRunWhereInput={workspaceId:p.workspaceId,projectId,...(q?{kind:{contains:q}}:{}),...(status?{status}:{})};const [items,total]=await this.platform.db.$transaction([this.platform.db.workflowRun.findMany({where,select:{id:true,kind:true,status:true,error:true,createdAt:true,finishedAt:true,reviewedAt:true},orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(page-1)*limit,take:limit}),this.platform.db.workflowRun.count({where})]);return {items,total,page,limit};}
  async get(user:Identity,projectId:string,id:string){const p=await this.platform.project(user.id,projectId);const row=await this.platform.db.workflowRun.findFirst({where:{id,projectId,workspaceId:p.workspaceId}});if(!row)throw new NotFoundException('Tool report not found');const credit=await this.platform.db.usageLedger.findUnique({where:{reservationKey:id},select:{state:true,units:true,settlementReason:true}});return {...row,credit};}
  async cancel(user:Identity,projectId:string,id:string){await this.platform.project(user.id,projectId,['owner','admin','analyst']);return this.platform.db.$transaction(async tx=>{const row=await tx.workflowRun.findFirst({where:{id,projectId}});if(!row)throw new NotFoundException('Tool check not found');if(!(await tx.workflowRun.updateMany({where:{id,status:'queued'},data:{status:'cancelled',finishedAt:new Date(),error:'Cancelled before processing'}})).count)throw new ConflictException('Only a check waiting to start can be cancelled');await settleUsage(tx,id,'released','Cancelled before processing');await tx.auditLog.create({data:{workspaceId:row.workspaceId,actorId:user.id,action:'tool_check_cancelled',subject:id}});return {success:true};});}
  async review(user:Identity,projectId:string,id:string,raw?:unknown){
    const p=await this.platform.project(user.id,projectId,['owner','admin','analyst']);
    return this.platform.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "WorkflowRun" WHERE id=${id} FOR UPDATE`;
      await requireReadyWriter(tx,user.id,p.workspaceId);await requireTools(tx,user.id,p.workspaceId,['content']);
      const row=await tx.workflowRun.findFirst({where:{id,projectId,workspaceId:p.workspaceId}});
      if(!row||row.kind!=='content'||!['completed','partial'].includes(row.status)||!row.result)throw new BadRequestException('A finished content draft is required');
      const result=row.result as Record<string,any>;let selection:ReturnType<typeof contentSelection.parse>|undefined;
      if(result.original?.sourceHTML&&result.sourceModel){
        const model=sourceModel(result.original.sourceHTML);
        selection=contentSelection.parse(raw&&typeof raw==='object'&&'sections' in raw?raw:{version:row.reviewVersion,reviewed:true,title:'skip',description:'skip',sections:model.sections.map(x=>({id:x.id,state:'skip'}))});
        if(selection.version!==row.reviewVersion)throw new ConflictException('This draft was reviewed in another tab. Reload before saving.');
        try{patchSource(result.original.sourceHTML,model,draftSchema.parse(result.draft),selection);}catch(error){throw new BadRequestException((error as Error).message);}
      }
      await tx.workflowRun.update({where:{id},data:{reviewedAt:new Date(),reviewedById:user.id,reviewVersion:{increment:1},...(selection?{contentReview:selection}:{})}});
      await tx.auditLog.create({data:{workspaceId:p.workspaceId,actorId:user.id,action:'content_reviewed',subject:id}});return {reviewed:true};
    });
  }
  reviewedHTML(row:{result:unknown;contentReview:unknown}){const result=row.result as Record<string,any>,draft=draftSchema.parse(result?.draft);if(result.original?.sourceHTML&&result.sourceModel&&row.contentReview){const model=sourceModel(result.original.sourceHTML);return inertHTML(patchSource(result.original.sourceHTML,model,draft,contentSelection.parse(row.contentReview)));}return draftHTML(draft);}
  async export(user:Identity,projectId:string,id:string,format:string){const row=await this.get(user,projectId,id);if(format==='html'){if(row.kind!=='content'||!row.reviewedAt)throw new ForbiddenException('Review the content draft before downloading HTML');return {type:'text/html; charset=utf-8',extension:'html',body:this.reviewedHTML(row)};}if(format==='md'){if(row.kind!=='content'||!row.reviewedAt)throw new ForbiddenException('Review the content draft before downloading copy');const result=row.result as Record<string,any>,draft=draftSchema.parse(result?.draft),selection=row.contentReview as ReturnType<typeof contentSelection.parse>|null;if(selection&&result.sourceModel){draft.title=selection.title==='apply'?draft.title:result.original.title;draft.description=selection.description==='apply'?draft.description:result.original.description;draft.sections=result.sourceModel.sections.map((original:any)=>{const decision=selection.sections.find(x=>x.id===original.id);return decision?.state==='apply'?draft.sections.find(x=>x.id===original.id):{...original,reason:'Original retained'};}).filter(Boolean);}return {type:'text/markdown; charset=utf-8',extension:'md',body:`# ${draft.title}\n\n${draft.description}\n\n${draft.sections.map(s=>`## ${s.heading}\n\n${s.body}`).join('\n\n')}\n\nDraft for manual placement; review before publication.`};}return {type:'application/json',extension:'json',body:JSON.stringify(row,null,2)};}
}
