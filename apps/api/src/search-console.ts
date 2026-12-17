import { BadRequestException,ForbiddenException,ServiceUnavailableException,HttpException,ConflictException,NotFoundException } from '@nestjs/common';
import { randomBytes,createHash } from 'node:crypto';
import { gscReportInput,publicUrlSchema,pageQuery } from '../../../packages/contracts/src/index.js';
import { boundedJSON } from '../../../src/providers.mjs';
import { Prisma } from '../../../packages/database/src/index.js';
import { Platform,type Identity,digest } from './platform.js';
import { settleUsage } from '../../../packages/database/src/usage.js';
import { searchConsoleCreditPolicy } from '../../../packages/database/src/search-console-usage.js';
import { findAdmission, rememberAdmission, requireReadyWriter } from './admission.js';
import { requireTools } from './tool-access.js';
import { encryptIntegration,decryptIntegration,integrationKeyConfigured } from './integration-crypto.js';
const scope='https://www.googleapis.com/auth/webmasters.readonly';
export const searchConsoleConfigured=()=>!!process.env.GSC_CLIENT_ID&&!!process.env.GSC_CLIENT_SECRET&&integrationKeyConfigured();
export function propertyMatches(property:string,domain:string){const site=domain.replace(/^www\./,'');if(property.startsWith('sc-domain:'))return property.slice(10).replace(/^www\./,'')===site;try{const u=new URL(property);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&!u.port&&u.hostname.replace(/^www\./,'')===site;}catch{return false;}}
const metadata={id:true,projectId:true,property:true,status:true,lastError:true,createdAt:true,updatedAt:true} as const;
export class SearchConsole {
 constructor(readonly platform:Platform,readonly fetcher:typeof fetch=fetch){}
 callbackURL(){return `${this.platform.env.AUDIT_ORIGIN}/api/v1/integrations/google/callback`;}
 async access(user:Identity,projectId:string,manage=false){const p=await this.platform.project(user.id,projectId,manage?['owner','admin']:undefined,'audit');await requireTools(this.platform.db,user.id,p.workspaceId,['search_console']);return p;}
 async status(user:Identity,projectId:string){const p=await this.access(user,projectId);return {configured:searchConsoleConfigured(),callbackURL:this.callbackURL(),connection:await this.platform.db.searchConsoleConnection.findUnique({where:{projectId},select:metadata}),canManage:['owner','admin'].includes(p.role),credits:await this.credits(user,projectId),scope:'Read-only Search Console. No sitemap submissions, indexing requests or website publication.'};}
 async begin(user:Identity,projectId:string,sessionId:string,origin:string){
  const p=await this.access(user,projectId,true);if(!searchConsoleConfigured())throw new BadRequestException('Configure Google OAuth client ID/secret and a private integration encryption key on the server.');if(origin!==this.platform.env.AUDIT_ORIGIN)throw new BadRequestException('Open Search Console from the Website audit product to connect Google.');
  const state=randomBytes(32).toString('base64url'),hash=digest(state),verifier=randomBytes(48).toString('base64url');
  await this.platform.db.$transaction(async tx=>{await tx.integrationOAuthState.deleteMany({where:{projectId,actorId:user.id,usedAt:null}});await tx.integrationOAuthState.create({data:{hash,workspaceId:p.workspaceId,projectId,actorId:user.id,sessionId,verifierCiphertext:encryptIntegration(verifier,`state:${hash}`),expiresAt:new Date(Date.now()+600000)}});});
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.search=new URLSearchParams({client_id:process.env.GSC_CLIENT_ID!,redirect_uri:this.callbackURL(),response_type:'code',scope,access_type:'offline',prompt:'consent',include_granted_scopes:'false',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();return {url:url.href};
 }
 async token(parameters:Record<string,string>){
  const response=await this.fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...parameters,client_id:process.env.GSC_CLIENT_ID!,client_secret:process.env.GSC_CLIENT_SECRET!}),signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!response.ok){await response.body?.cancel();throw Object.assign(new ServiceUnavailableException([400,401,403].includes(response.status)?'Google authorization needs reconnecting.':'Google authorization is temporarily unavailable. Try again later.'),{reconnect:[400,401,403].includes(response.status)});}
  const value=await boundedJSON(response,100000);if(typeof value.access_token!=='string'||value.access_token.length>10000)throw new ServiceUnavailableException('Google returned an unusable authorization response');
  if(value.scope&&(!String(value.scope).split(' ').includes(scope)||String(value.scope).split(' ').some((s:string)=>s!==scope)))throw new ForbiddenException('The integration requires the requested read-only scope');return value;
 }
 async callback(user:Identity,sessionId:string,query:{state:string;code?:string;error?:string}){
  const hash=digest(query.state),row=await this.platform.db.integrationOAuthState.findUnique({where:{hash}});
  if(!row||row.actorId!==user.id||row.sessionId!==sessionId||row.usedAt||row.expiresAt<new Date())throw new ForbiddenException('Google connection request expired, already used or belongs to a different sign-in session');
  await this.access(user,row.projectId,true);
  if(!(await this.platform.db.integrationOAuthState.updateMany({where:{hash,usedAt:null,expiresAt:{gt:new Date()}},data:{usedAt:new Date()}})).count)throw new ForbiddenException('Google connection request already used');
  if(query.error)return {projectId:row.projectId,status:'denied'};
  if(!query.code||query.code.length>10000)throw new BadRequestException('Google authorization code is missing');
  const value=await this.token({grant_type:'authorization_code',code:query.code,redirect_uri:this.callbackURL(),code_verifier:decryptIntegration(row.verifierCiphertext,`state:${hash}`)});
  if(typeof value.refresh_token!=='string'||value.refresh_token.length>10000)throw new BadRequestException('Google did not grant offline access. Reconnect and grant the read-only permission.');
  await this.access(user,row.projectId,true);
  await this.platform.db.$transaction(async tx=>{await tx.searchConsoleConnection.upsert({where:{projectId:row.projectId},create:{workspaceId:row.workspaceId,projectId:row.projectId,connectedById:user.id,tokenCiphertext:encryptIntegration(value.refresh_token,`gsc:${row.projectId}`)},update:{connectedById:user.id,tokenCiphertext:encryptIntegration(value.refresh_token,`gsc:${row.projectId}`),status:'connected',lastError:null,property:null}});await tx.auditLog.create({data:{workspaceId:row.workspaceId,actorId:user.id,action:'search_console_connected',subject:row.projectId}});});
  return {projectId:row.projectId,status:'connected'};
 }
 async api(user:Identity,projectId:string,path:(property:string|null)=>string,body?:unknown,operation='searchconsole',runKey?:string){
  if(!searchConsoleConfigured())throw new BadRequestException('Configure Google OAuth and the integration encryption key before contacting Search Console.');
  const project=await this.access(user,projectId);const connection=await this.platform.db.searchConsoleConnection.findUnique({where:{projectId}});if(!connection)throw new BadRequestException('Connect Google Search Console first');
  if(runKey)await this.platform.db.$transaction(tx=>requireReadyWriter(tx,user.id,project.workspaceId));
  const url=path(connection.property);if(!url.startsWith('https://www.googleapis.com/webmasters/v3/')&&!url.startsWith('https://searchconsole.googleapis.com/v1/'))throw Error('Unexpected Google endpoint');
  await this.platform.db.$transaction(tx=>this.platform.reserve(tx,'searchconsole',1));
  const trace=await this.platform.db.providerAttempt.create({data:{workspaceId:project.workspaceId,projectId,runKey:runKey??`gsc-setup-${randomBytes(16).toString('hex')}`,provider:'google-search-console',operation}});
  try {
    let token;
    try{token=await this.token({grant_type:'refresh_token',refresh_token:decryptIntegration(connection.tokenCiphertext,`gsc:${projectId}`)});}
    catch(error){await this.platform.db.searchConsoleConnection.update({where:{projectId},data:{...((error as {reconnect?:boolean}).reconnect?{status:'reconnect_required'}:{}),lastError:'AUTHORIZATION_UNAVAILABLE'}});throw error;}
    const response=await this.fetcher(url,{method:body===undefined?'GET':'POST',headers:{authorization:`Bearer ${token.access_token}`,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(25000),redirect:'error'});
    if(!response.ok){
      await response.body?.cancel();const code=`GOOGLE_HTTP_${response.status}`;
      await this.platform.db.searchConsoleConnection.update({where:{projectId},data:{lastError:code,...(response.status===401?{status:'reconnect_required'}:{})}});
      if(response.status===429)throw new HttpException({message:'Search Console request quota is unavailable. Saved reports are unchanged.',code,retryAfterSeconds:60},429);
      throw new ServiceUnavailableException(`Search Console request could not complete (${response.status}). Review property access, quota or authorization.`);
    }
    const data=await boundedJSON(response,3000000);
    await this.platform.db.searchConsoleConnection.update({where:{projectId},data:{status:'connected',lastError:null}});
    await this.platform.db.providerAttempt.update({where:{id:trace.id},data:{status:'completed',finishedAt:new Date()}});return data;
  }catch(error){
    const response=error instanceof HttpException?error.getResponse():null;
    const candidate=typeof response==='object'&&response!==null?(response as {code?:string}).code:null;
    await this.platform.db.providerAttempt.update({where:{id:trace.id},data:{status:'failed',code:candidate&&/^[A-Z0-9_]{1,80}$/.test(candidate)?candidate:'GSC_REQUEST_FAILED',finishedAt:new Date()}});
    throw error;
  }
 }
 async credits(user:Identity,projectId:string){
  const project=await this.access(user,projectId),quota=await this.platform.quota(this.platform.db,project.workspaceId,'audit');
  const now=new Date(),start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
  const rows=await this.platform.db.usageLedger.groupBy({by:['state'],where:{workspaceId:project.workspaceId,service:'search_console',state:{not:'released'},createdAt:{gte:start}},_sum:{units:true}});
  const reserved=rows.find(row=>row.state==='reserved')?._sum.units??0,charged=rows.find(row=>row.state==='charged')?._sum.units??0;
  return {limit:quota.searchConsoleLimit,used:reserved+charged,reserved,charged,remaining:Math.max(0,quota.searchConsoleLimit-reserved-charged),resetsAt:new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1)).toISOString(),policy:searchConsoleCreditPolicy};
 }
 async measure(user:Identity,projectId:string,kind:string,input:Record<string,unknown>,key:string|undefined,property:string,collect:(operationId:string)=>Promise<unknown>){
  const project=await this.access(user,projectId);if(project.role==='viewer')throw new ForbiddenException('Ask an analyst, owner or admin to refresh measurements');
  const scope={workspaceId:project.workspaceId,projectId,actorId:user.id,purpose:`gsc:${kind}`,key};
  const admitted=await this.platform.db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id=${project.workspaceId} FOR UPDATE`;
    await requireReadyWriter(tx,user.id,project.workspaceId);await requireTools(tx,user.id,project.workspaceId,['search_console']);
    const replay=await findAdmission(tx,scope,{input,property});
    if(replay){const operation=await tx.searchConsoleOperation.findFirst({where:{id:replay.runKey,workspaceId:project.workspaceId,projectId}});if(!operation)throw new ConflictException('Saved check unavailable. Start a new check.');return {operation,replayed:true};}
    const quota=await this.platform.quota(tx,project.workspaceId,'audit'),now=new Date();
    const used=await tx.usageLedger.aggregate({where:{workspaceId:project.workspaceId,service:'search_console',state:{not:'released'},createdAt:{gte:new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1))}},_sum:{units:true}});
    if((used._sum.units??0)+1>quota.searchConsoleLimit)throw new ConflictException('Monthly Search Console allowance reached. Ask your administrator to review the workspace plan.');
    const operation=await tx.searchConsoleOperation.create({data:{workspaceId:project.workspaceId,projectId,actorId:user.id,kind}});
    await tx.usageLedger.create({data:{workspaceId:project.workspaceId,product:'audit',service:'search_console',units:1,state:'reserved',reservationKey:operation.id}});
    await rememberAdmission(tx,scope,{input,property},operation.id);return {operation,replayed:false};
  });
  const operation=admitted.operation;
  if(admitted.replayed){
    if(operation.status==='completed'&&operation.reportId){const report=await this.platform.db.integrationReport.findFirst({where:{id:operation.reportId,workspaceId:project.workspaceId,projectId}});if(report)return report;}
    if(operation.status==='running')throw new HttpException({message:'This Search Console check is still processing. Retry the same settings shortly to retrieve its saved result.',code:'REQUEST_IN_PROGRESS',retryAfterSeconds:3},409);
    throw new HttpException({message:'The previous check did not complete. Its workspace credit was released. Retry to start a fresh check.',code:'GSC_CHECK_FAILED'},409);
  }
  try {
    const result=await collect(operation.id);
    return await this.platform.db.$transaction(async tx=>{
      await requireReadyWriter(tx,user.id,project.workspaceId);await requireTools(tx,user.id,project.workspaceId,['search_console']);
      const claimed=await tx.searchConsoleOperation.updateMany({where:{id:operation.id,status:'running'},data:{status:'completed',finishedAt:new Date()}});
      if(!claimed.count)throw new ConflictException('This interrupted check cannot save a new report');
      const report=await tx.integrationReport.create({data:{workspaceId:project.workspaceId,projectId,kind,input:input as Prisma.InputJsonValue,result:result as Prisma.InputJsonValue}});
      await tx.searchConsoleOperation.update({where:{id:operation.id},data:{reportId:report.id}});
      await settleUsage(tx,operation.id,'charged','Search Console report saved');return report;
    });
  }catch(error){
    await this.platform.db.$transaction(async tx=>{const changed=await tx.searchConsoleOperation.updateMany({where:{id:operation.id,status:'running'},data:{status:'failed',errorCode:'CHECK_FAILED',finishedAt:new Date()}});if(changed.count)await settleUsage(tx,operation.id,'released','Search Console check failed; no usable report was saved');});
    const status=error instanceof HttpException?error.getStatus():503;
    throw new HttpException({message:status===429?'Search Console request quota is unavailable. Reserved workspace credit released; saved reports are unchanged.':'Search Console check could not complete. Its reserved workspace credit was released. Review connection access or retry.',code:'GSC_CHECK_FAILED',...(status===429?{retryAfterSeconds:60}:{})},status);
  }
 }
 async properties(user:Identity,projectId:string){const p=await this.access(user,projectId,true);const result=await this.api(user,projectId,()=> 'https://www.googleapis.com/webmasters/v3/sites');return (result.siteEntry??[]).filter((x:any)=>typeof x.siteUrl==='string'&&propertyMatches(x.siteUrl,p.domain)&&x.permissionLevel!=='siteUnverifiedUser').slice(0,100).map((x:any)=>({siteUrl:x.siteUrl,permissionLevel:x.permissionLevel}));}
 async bind(user:Identity,projectId:string,property:string){await this.access(user,projectId,true);if(!(await this.properties(user,projectId)).some((x:any)=>x.siteUrl===property))throw new ForbiddenException('Choose an authorized property matching this project website');await this.platform.db.$transaction(async tx=>{await tx.searchConsoleConnection.update({where:{projectId},data:{property}});await tx.auditLog.create({data:{actorId:user.id,action:'search_console_property_selected',subject:projectId}});});return {success:true};}
 async property(user:Identity,projectId:string){await this.access(user,projectId);const row=await this.platform.db.searchConsoleConnection.findUnique({where:{projectId}});if(!row?.property)throw new BadRequestException('Select an authorized Search Console property first');return row.property;}
 async analytics(user:Identity,projectId:string,raw:unknown){
  const {idempotencyKey,...input}=gscReportInput.parse(raw),property=await this.property(user,projectId);
  return this.measure(user,projectId,'analytics',input,idempotencyKey,property,async operationId=>{
    const endpoint=`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`,base={startDate:input.startDate,endDate:input.endDate,type:'web',dataState:'final'};
    const summary=await this.api(user,projectId,()=>endpoint,{...base,dimensions:[],rowLimit:1},'searchconsole-summary',operationId);
    const data=await this.api(user,projectId,()=>endpoint,{...base,dimensions:[input.dimension],rowLimit:25,startRow:input.offset},'searchconsole-rows',operationId);
    const normalize=(row:any)=>({key:String(row.keys?.[0]??''),clicks:typeof row.clicks==='number'?row.clicks:null,impressions:typeof row.impressions==='number'?row.impressions:null,ctr:typeof row.ctr==='number'?row.ctr:null,position:typeof row.position==='number'?row.position:null});
    return {property,rows:(data.rows??[]).slice(0,25).map(normalize),summary:summary.rows?.[0]?normalize(summary.rows[0]):null,hasNext:(data.rows??[]).length===25,offset:input.offset,collectedAt:new Date().toISOString(),dateTimezone:'America/Los_Angeles',note:'Google Search Console recorded data; average position is not a live keyword rank. Top rows may omit anonymized queries. Empty data is not an invented zero. Final-data requests can exclude recent days.'};
  });
 }
 async sitemaps(user:Identity,projectId:string,idempotencyKey?:string){const property=await this.property(user,projectId);return this.measure(user,projectId,'sitemaps',{},idempotencyKey,property,async operationId=>{const data=await this.api(user,projectId,()=>`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/sitemaps`,undefined,'searchconsole-sitemaps',operationId);return {property,items:(data.sitemap??[]).slice(0,100).map((x:any)=>({path:String(x.path??''),lastSubmitted:x.lastSubmitted??null,lastDownloaded:x.lastDownloaded??null,isPending:!!x.isPending,warnings:x.warnings??null,errors:x.errors??null,contents:x.contents??[]})),collectedAt:new Date().toISOString(),note:'Read-only sitemap information recorded by Google. No sitemap was submitted.'};});}
 async inspect(user:Identity,projectId:string,url:string,idempotencyKey?:string){const project=await this.access(user,projectId);url=publicUrlSchema.parse(url);if(new URL(url).hostname.replace(/^www\./,'')!==project.domain.replace(/^www\./,''))throw new ForbiddenException('Inspect a URL on this project website');const property=await this.property(user,projectId);if(!property.startsWith('sc-domain:')&&!url.startsWith(property))throw new BadRequestException('The page must fall within the selected URL-prefix property');return this.measure(user,projectId,'inspection',{url},idempotencyKey,property,async operationId=>{const data=await this.api(user,projectId,()=> 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',{inspectionUrl:url,siteUrl:property,languageCode:'en-US'},'searchconsole-inspection',operationId);if(!data.inspectionResult||typeof data.inspectionResult!=='object')throw new ServiceUnavailableException('Google returned no usable recorded inspection result');const result=data.inspectionResult;return {property,url,inspectionResultLink:result.inspectionResultLink??null,indexStatusResult:result.indexStatusResult??null,mobileUsabilityResult:result.mobileUsabilityResult??null,richResultsResult:result.richResultsResult??null,collectedAt:new Date().toISOString(),note:'Status of the version recorded in the Google index. This does not run a live indexability test or request indexing.'};});}
 async reports(user:Identity,projectId:string,raw:unknown){const p=await this.access(user,projectId),{page,limit}=pageQuery.parse(raw);const where={workspaceId:p.workspaceId,projectId};const [items,total]=await this.platform.db.$transaction([this.platform.db.integrationReport.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(page-1)*limit,take:limit}),this.platform.db.integrationReport.count({where})]);return {items,total,page,limit};}
 async disconnect(user:Identity,projectId:string){const p=await this.platform.project(user.id,projectId,['owner','admin']);await this.platform.db.$transaction(async tx=>{await tx.searchConsoleConnection.deleteMany({where:{projectId}});await tx.integrationOAuthState.deleteMany({where:{projectId}});await tx.auditLog.create({data:{workspaceId:p.workspaceId,actorId:user.id,action:'search_console_disconnected',subject:projectId}});});return {success:true,note:'Stored tokens removed. You may also revoke this app from your Google account permissions. Saved reports remain available.'};}
}
