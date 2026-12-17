import { Injectable, UnauthorizedException, ForbiddenException, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import type { Request } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { randomBytes, createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import { Prisma, type Database, type Transaction } from '../../../packages/database/src/index.js';
import { environment, productSchema, projectInput, projectUpdate, workspaceInput, trackingInput, runInput, scheduleInput, inviteInput, publicUser, publicProject, type Environment, type ProductCode } from '../../../packages/contracts/src/index.js';
import { available, mentions, recommendationsConfigured, performanceEnabled } from '../../../src/providers.mjs';
import { createAuth, type Auth } from './auth.js';
import { requireTools } from './tool-access.js';
import { creditPolicy, settleUsage } from '../../../packages/database/src/usage.js';
import { findAdmission, rememberAdmission, requireReadyWriter } from './admission.js';
export const digest = (text: string) => createHash('sha256').update(text).digest('hex');
export type Identity = { id: string; name: string; email: string; emailVerified: boolean; platformAdmin: boolean; platformRole: 'user' | 'admin' | 'super_admin'; mustChangePassword: boolean };
@Injectable()
export class Platform {
  readonly auths = new Map<string, Auth>();
  constructor(readonly db: Database, readonly env: Environment) {
    for (const origin of new Set([env.AUDIT_ORIGIN, env.VISIBILITY_ORIGIN])) this.auths.set(origin, createAuth(db, env, origin));
  }
  auth(origin?: string) { return this.auths.get(origin ?? this.env.AUDIT_ORIGIN)!; }
  async identity(req: Request, allowPasswordSetup = false): Promise<Identity> {
    const session = await this.auth().api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session?.user.emailVerified || session.user.accountDisabled) throw new UnauthorizedException('Sign in with an active, verified account');
    if (session.user.mustChangePassword && !allowPasswordSetup) throw new ForbiddenException('Set your own password before continuing. Open /change-password.');
    return publicUser.parse(session.user);
  }
  async staffIdentity(req: Request, superOnly = false, fresh = false) {
    const user = await this.identity(req);
    if (superOnly ? user.platformRole !== 'super_admin' : !['admin', 'super_admin'].includes(user.platformRole)) throw new ForbiddenException(superOnly ? 'Super admin access is required' : 'Platform administrator required');
    if (fresh) {
      const session = await this.auth().api.getSession({ headers: fromNodeHeaders(req.headers) });
      if (!session || Date.now() - new Date(session.session.createdAt).getTime() > 3600000) throw new ForbiddenException('Sign in again to manage account credentials.');
    }
    return user;
  }
  async membership(userId: string, workspaceId: string, roles?: string[]) {
    const member = await this.db.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, include: { workspace: true } });
    if (!member || (roles && !roles.includes(member.role))) throw new ForbiddenException('Workspace access denied');
    return member;
  }
  async project(userId: string, id: string, roles?: string[], product?: ProductCode) {
    const project = await this.db.project.findUnique({ where: { id } });
    if (!project || project.archivedAt) throw new NotFoundException('Project unavailable');
    const member = await this.membership(userId, project.workspaceId, roles);
    if (product) {
      const access = await this.db.productEntitlement.findUnique({ where: { workspaceId_productCode: { workspaceId: project.workspaceId, productCode: product } } });
      if (!access?.enabled) throw new ForbiddenException('This product is disabled for your workspace. Ask its owner to review product access.');
    }
    return { ...project, role: member.role };
  }
  async workspaces(user: Identity) {
    return this.db.workspace.findMany({ where: { members: { some: { userId: user.id } } }, include: { members: { where: { userId: user.id }, select: { role: true } }, entitlements: true, subscription: { include: { plan: true } } }, orderBy: { createdAt: 'asc' }, take: 100 });
  }
  async createWorkspace(user: Identity, raw: unknown) {
    const { name } = workspaceInput.parse(raw);
    return this.db.$transaction(async tx => {
      const w = await tx.workspace.create({ data: { name, members: { create: { userId: user.id, role: 'owner' } }, entitlements: { create: [{ productCode: 'audit', enabled: true }, { productCode: 'visibility', enabled: true }] }, subscription: { create: { planCode: 'free', status: 'active', source: 'local' } } } });
      await tx.auditLog.create({ data: { actorId: user.id, workspaceId: w.id, action: 'workspace_created', subject: w.id } }); return w;
    });
  }
  async createProject(user: Identity, raw: unknown) {
    const data = projectInput.parse(raw); await this.membership(user.id, data.workspaceId, ['owner', 'admin', 'analyst']);
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id=${data.workspaceId} FOR UPDATE`;
      const existing=await tx.project.findUnique({where:{workspaceId_domain:{workspaceId:data.workspaceId,domain:data.domain}}});
      if(!existing){const quota=await this.quota(tx,data.workspaceId,'audit');if(await tx.project.count({where:{workspaceId:data.workspaceId,archivedAt:null}})>=quota.projectLimit)throw new BadRequestException('Active website allowance reached. Archive a website or ask your administrator about the plan.');}
      const p = await tx.project.upsert({ where: { workspaceId_domain: { workspaceId: data.workspaceId, domain: data.domain } }, update: {}, create: data });
      if (p.archivedAt) throw new ConflictException('A project for this domain is archived');
      await tx.projectDomain.upsert({ where: { projectId_domain: { projectId: p.id, domain: p.domain } }, create: { workspaceId: p.workspaceId, projectId: p.id, domain: p.domain }, update: {} });
      await tx.auditLog.create({ data: { actorId: user.id, workspaceId: p.workspaceId, action: 'project_opened', subject: p.id } }); return publicProject.parse(p);
    });
  }
  async editProject(user: Identity, id: string, raw: unknown) {
    const p = await this.project(user.id, id, ['owner', 'admin', 'analyst']); const data = projectUpdate.parse(raw);
    return this.db.$transaction(async tx => {
      if (data.archived) await tx.monitoringSchedule.updateMany({ where: { projectId: id, workspaceId: p.workspaceId }, data: { enabled: false } });
      const updated = await tx.project.update({ where: { id }, data: { ...(data.brand ? { brand: data.brand } : {}), ...(data.archived === undefined ? {} : { archivedAt: data.archived ? new Date() : null }) } });
      await tx.auditLog.create({ data: { actorId: user.id, workspaceId: p.workspaceId, action: 'project_updated', subject: id } }); return publicProject.parse(updated);
    });
  }
  async saveTracking(user: Identity, projectId: string, raw: unknown) {
    const p = await this.project(user.id, projectId, ['owner', 'admin', 'analyst'], 'visibility'); const data = trackingInput.parse(raw);
    if (data.prompts.some(x => x.kind === 'discovery' && (mentions(x.text, p.brand) || x.text.toLowerCase().includes(p.domain)))) throw new BadRequestException('Discovery prompts must not name your brand or domain');
    if (data.competitors.some(x => x.domain.replace(/^www\./, '') === p.domain.replace(/^www\./, '') || x.brand.toLowerCase() === p.brand.toLowerCase())) throw new BadRequestException('Competitors must differ from your brand');
    const configured = available(); if (data.providers.some(k => !configured.includes(k))) throw new BadRequestException('Selected provider is disabled or unconfigured');
    return this.db.$transaction(async tx => {
      await tx.trackedPrompt.deleteMany({ where: { projectId } }); await tx.competitor.deleteMany({ where: { projectId } });
      await tx.trackedPrompt.createMany({ data: data.prompts.map(x => ({ ...x, workspaceId: p.workspaceId, projectId })) });
      await tx.competitor.createMany({ data: data.competitors.map(x => ({ ...x, workspaceId: p.workspaceId, projectId })) });
      await tx.monitoringSchedule.updateMany({ where: { projectId, product: 'visibility' }, data: { enabled: false } });
      return tx.trackingConfiguration.upsert({ where: { projectId }, create: { workspaceId: p.workspaceId, projectId, providers: data.providers, region: data.region, language: data.language }, update: { providers: data.providers, region: data.region, language: data.language } });
    });
  }
  async quota(tx: Transaction, workspaceId: string, product: ProductCode) {
    const sub = await tx.subscription.findUnique({ where: { workspaceId }, include: { plan: true } });
    const valid = sub && ['active', 'trialing'].includes(sub.status) && (!sub.periodEnd || sub.periodEnd > new Date());
    const plan = valid ? sub.plan : await tx.plan.findUniqueOrThrow({ where: { code: 'free' } });
    const now = new Date(); const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const usage = await tx.usageLedger.aggregate({ where: { workspaceId, product, service:product,state:{not:'released'}, createdAt: { gte: start } }, _sum: { units: true } });
    return { plan: plan.code, pages: plan.pageLimit, projectLimit:plan.projectLimit,contentLimit:plan.contentLimit,rankingLimit:plan.rankingLimit,searchConsoleLimit:plan.searchConsoleLimit, limit: product === 'audit' ? plan.auditLimit : plan.visibilityLimit, used: usage._sum.units ?? 0, creditPolicy };
  }
  async reserve(tx: Transaction, kind: string, units: number) {
    if (!units) return;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`expert-budget-${kind}`}))::text AS lock`;
    const now = new Date(); const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const used = await tx.providerBudgetReservation.aggregate({ where: { kind, createdAt: { gte: start } }, _sum: { units: true } });
    const cap = kind.endsWith('ai') ? this.env.MAX_DAILY_AI_REQUESTS : kind.endsWith('searchconsole')?this.env.MAX_DAILY_SEARCH_CONSOLE_REQUESTS:kind.endsWith('rankings')?this.env.MAX_DAILY_RANKING_REQUESTS:this.env.MAX_DAILY_PAGESPEED_REQUESTS;
    if ((used._sum.units ?? 0) + units > cap) throw new BadRequestException('Daily provider budget exhausted');
    await tx.providerBudgetReservation.create({ data: { kind, units } });
  }
  async validateAudit(tx: Database | Transaction, userId:string, project:{workspaceId:string;domain:string}, input:ReturnType<typeof runInput.parse>) {
    await requireTools(tx,userId,project.workspaceId,['crawl',...(input.performance?['speed']:[]),...(input.ai?['explanation']:[])]);
    const quota=await this.quota(tx as Transaction,project.workspaceId,'audit');
    if(input.pages>quota.pages)throw new BadRequestException('The saved page count exceeds the current plan. Update the scan settings.');
    if(input.startUrl&&new URL(input.startUrl).hostname.replace(/^www\./,'')!==project.domain.replace(/^www\./,''))throw new BadRequestException('The page URL must belong to this project website');
    if(input.ai&&!recommendationsConfigured())throw new BadRequestException('AI explanation service is unavailable. Review the saved options.');
    if(input.performance&&!performanceEnabled())throw new BadRequestException('Speed service is unavailable. Review provider configuration and saved options.');
    if(input.rendered&&(process.env.ENABLE_RENDERED_ANALYSIS!=='true'||!process.env.RENDER_EGRESS_PROXY_URL))throw new BadRequestException('Rendered analysis requires an enabled isolated browser worker');
  }
  async queue(user: Identity, projectId: string, raw: unknown, trackingSnapshot?: ReturnType<typeof trackingInput.parse>) {
    const active = await this.db.user.findUnique({ where: { id: user.id } });
    if (!active?.emailVerified || active.accountDisabled || active.mustChangePassword) throw new ForbiddenException('An active account with password setup complete is required');
    const { idempotencyKey, ...input } = runInput.parse(raw); const p = await this.project(user.id, projectId, ['owner', 'admin', 'analyst'], input.product);
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id=${p.workspaceId} FOR UPDATE`;
      await requireReadyWriter(tx,user.id,p.workspaceId);
      await requireTools(tx, user.id, p.workspaceId, input.product === 'audit' ? ['crawl', ...(input.ai ? ['explanation'] : []), ...(input.performance ? ['speed'] : [])] : ['visibility']);
      const admission = { workspaceId: p.workspaceId, projectId, actorId: user.id, purpose: `scan:${input.product}`, key: idempotencyKey };
      const replay = await findAdmission(tx, admission, input);
      if (replay) {
        const run = input.product === 'audit' ? await tx.auditRun.findFirst({ where: { id: replay.runKey, workspaceId: p.workspaceId, projectId } }) : await tx.visibilityRun.findFirst({ where: { id: replay.runKey, workspaceId: p.workspaceId, projectId } });
        if (!run) throw new ConflictException('The saved check is no longer available. Start a new check.');
        return { id: run.id, status: run.status, replayed: true };
      }
      const q = await this.quota(tx, p.workspaceId, input.product);
      const prior = await tx.jobExecution.findFirst({ where: { projectId, product: input.product, status: { in: ['queued', 'running'] } } });
      if (prior) throw new ConflictException('A scan is already queued or running');
      let payload: Prisma.InputJsonObject = { pages: input.pages, maxDepth:input.maxDepth,...(input.startUrl?{startUrl:input.startUrl}:{}), performance: input.performance, ai: input.ai, rendered: input.rendered, brand: p.brand, domain: p.domain,actorId:user.id };
      let units = 1;
      if (input.product === 'audit') {
        await this.validateAudit(tx,user.id,p,input);
      } else {
        await requireTools(tx,user.id,p.workspaceId,['visibility']);
        const tracking = await tx.trackingConfiguration.findUnique({ where: { projectId } });
        const prompts = await tx.trackedPrompt.findMany({ where: { projectId } }); const competitors = await tx.competitor.findMany({ where: { projectId } });
        const selected=trackingSnapshot?trackingInput.parse(trackingSnapshot):{providers:tracking?.providers as string[]|undefined,prompts,competitors,region:tracking?.region,language:tracking?.language};
        const providers = selected.providers;
        if (!selected.prompts.length || !providers?.length || providers.some(k => !available().includes(k)) || (q.plan === 'free' && providers.some(k => k !== 'gemini'))) throw new BadRequestException('Configure available providers and prompts for your plan');
        units = selected.prompts.length * providers.length;
        payload = { brand: p.brand, domain: p.domain, prompts: selected.prompts.map(({ kind, text }) => ({ kind, text })), competitors: selected.competitors.map(({ brand, domain }) => ({ brand, domain })), providers, region: selected.region!, language: selected.language!, actorId:user.id };
      }
      if (q.used + units > q.limit) throw new BadRequestException('Monthly plan allowance exhausted. Review your workspace plan.');
      await this.reserve(tx, 'ai', input.product === 'visibility' ? units : input.ai ? 1 : 0);
      await this.reserve(tx, 'pagespeed', input.product === 'audit' && input.performance ? 2 : 0);
      const data = { workspaceId: p.workspaceId, projectId, input: payload };
      const run = input.product === 'audit' ? await tx.auditRun.create({ data }) : await tx.visibilityRun.create({ data });
      await tx.usageLedger.create({ data: { workspaceId: p.workspaceId, product: input.product,service:input.product,state:'reserved', units, reservationKey: run.id } });
      await tx.jobExecution.create({ data: { workspaceId: p.workspaceId, projectId, product: input.product, runId: run.id, ...(input.product === 'audit' ? { auditRunId: run.id } : { visibilityRunId: run.id }) } });
      await tx.auditLog.create({ data: { actorId: user.id, workspaceId: p.workspaceId, action: 'scan_queued', subject: run.id } });
      await rememberAdmission(tx, admission, input, run.id);
      return { id: run.id, status: run.status };
    }, { timeout: 15000 });
  }
  async saveSchedule(user:Identity,projectId:string,raw:unknown) {
    const data=scheduleInput.parse(raw), project=await this.project(user.id,projectId,['owner','admin','analyst'],data.enabled?data.product:undefined);
    if(data.enabled&&!data.consent)throw new BadRequestException('Permission for the saved recurring checks is required');
    const {product,intervalDays,enabled,consent,...options}=data;
    let snapshot:unknown;
    if(enabled&&product==='audit')await this.validateAudit(this.db,user.id,project,runInput.parse({product,...options,consent:true}));
    if(enabled&&product==='visibility'){
      await requireTools(this.db,user.id,project.workspaceId,['visibility']);
      const settings=await this.db.trackingConfiguration.findUnique({where:{projectId}});
      snapshot=trackingInput.parse({providers:settings?.providers,region:settings?.region,language:settings?.language,prompts:(await this.db.trackedPrompt.findMany({where:{projectId}})).map(({kind,text})=>({kind,text})),competitors:(await this.db.competitor.findMany({where:{projectId}})).map(({brand,domain})=>({brand,domain}))});
      const selected=snapshot as ReturnType<typeof trackingInput.parse>;
      if(selected.providers.some(k=>!available().includes(k)))throw new BadRequestException('A selected AI provider is unavailable');
    }
    const saved=JSON.parse(JSON.stringify({...options,...(snapshot?{tracking:snapshot}:{})})) as Prisma.InputJsonValue;
    return this.db.$transaction(async tx=>{const result=await tx.monitoringSchedule.upsert({where:{projectId_product:{projectId,product}},create:{workspaceId:project.workspaceId,projectId,product,intervalDays,enabled,options:saved,authorizedById:user.id,nextAt:new Date(Date.now()+intervalDays*86400000)},update:{intervalDays,enabled,options:saved,authorizedById:user.id,lastStatus:null,lastMessage:null,nextAt:new Date(Date.now()+intervalDays*86400000)}});await tx.auditLog.create({data:{actorId:user.id,workspaceId:project.workspaceId,action:'monitoring_updated',subject:projectId}});return result;});
  }
  async cancelRun(user:Identity,projectId:string,runId:string) {
    const project=await this.project(user.id,projectId,['owner','admin','analyst']);
    return this.db.$transaction(async tx=>{
      const job=await tx.jobExecution.findFirst({where:{workspaceId:project.workspaceId,projectId,runId}});
      if(!job)throw new NotFoundException('Scan not found');
      await tx.$queryRaw`SELECT id FROM "JobExecution" WHERE id=${job.id} FOR UPDATE`;
      const current=await tx.jobExecution.findUniqueOrThrow({where:{id:job.id}});
      if(current.status==='running'&&current.product==='audit'){
        await tx.jobExecution.update({where:{id:job.id},data:{cancelRequestedAt:current.cancelRequestedAt??new Date()}});
        await tx.auditRun.update({where:{id:runId},data:{progress:{stage:'stopping',note:'Stop requested. The current bounded request may finish; observed results will be retained.'}}});
        await tx.auditLog.create({data:{actorId:user.id,workspaceId:project.workspaceId,action:'scan_stop_requested',subject:runId}});
        return {success:true,stopping:true};
      }
      if(current.status==='cancelled')return {success:true};
      const changed=await tx.jobExecution.updateMany({where:{id:job.id,status:'queued'},data:{status:'cancelled',errorCode:'CANCELLED_BEFORE_PROCESSING'}});
      if(!changed.count)throw new ConflictException('Only a scan waiting to start can be cancelled. Processing may already have sent provider requests.');
      const model=job.product==='audit'?tx.auditRun:tx.visibilityRun;
      await (model.update as typeof tx.auditRun.update)({where:{id:runId},data:{status:'cancelled',finishedAt:new Date(),error:'Cancelled before processing; scan credits released'}});
      await settleUsage(tx,runId,'released','Cancelled before processing');
      await tx.auditLog.create({data:{actorId:user.id,workspaceId:project.workspaceId,action:'scan_cancelled',subject:runId}});return {success:true};
    });
  }
  async invitation(user: Identity, workspaceId: string, raw: unknown, origin: string) {
    const data = inviteInput.parse(raw); const m = await this.membership(user.id, workspaceId, ['owner', 'admin']);
    if (m.role === 'admin' && data.role === 'admin') throw new ForbiddenException('Only owners may invite administrators');
    const account = await this.db.user.findUnique({ where: { email: data.email }, select: { accountDisabled: true } });
    if (!account || account.accountDisabled) throw new BadRequestException('Ask your super admin to create or enable this user account before inviting it to a workspace.');
    const token = randomBytes(32).toString('hex');
    const invitation = await this.db.workspaceInvitation.create({ data: { ...data, workspaceId, tokenHash: digest(token), expiresAt: new Date(Date.now() + 86400000) } });
    try {
      const transport = nodemailer.createTransport({ host: this.env.SMTP_HOST, port: this.env.SMTP_PORT, secure: this.env.SMTP_SECURE === 'true', ...(this.env.SMTP_USER ? { auth: { user: this.env.SMTP_USER, pass: this.env.SMTP_PASSWORD } } : {}), ...(this.env.NODE_ENV === 'production' ? { requireTLS: true } : {}) });
      await transport.sendMail({ from: this.env.MAIL_FROM, to: data.email, subject: 'Your workspace invitation', text: `Sign in with this email and accept your invitation:\n${origin}/invite?token=${token}` });
    } catch { await this.db.workspaceInvitation.delete({ where: { id: invitation.id } }); throw new BadRequestException('Invitation email could not be sent. Please retry.'); }
    return { id: invitation.id, email: invitation.email, role: invitation.role, expiresAt: invitation.expiresAt };
  }
  async acceptInvitation(user: Identity, token: string) {
    return this.db.$transaction(async tx => {
      const i = await tx.workspaceInvitation.findUnique({ where: { tokenHash: digest(token) } });
      if (!i || i.acceptedAt || i.expiresAt < new Date() || i.email !== user.email) throw new ForbiddenException('Invitation is invalid or belongs to another account');
      const claimed = await tx.workspaceInvitation.updateMany({ where: { id: i.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
      if (claimed.count !== 1) throw new ConflictException('Invitation already used');
      await tx.workspaceMember.upsert({ where: { workspaceId_userId: { workspaceId: i.workspaceId, userId: user.id } }, update: {}, create: { workspaceId: i.workspaceId, userId: user.id, role: i.role } });
      await tx.auditLog.create({ data: { workspaceId: i.workspaceId, actorId: user.id, action: 'invitation_accepted', subject: i.id } });
      return { workspaceId: i.workspaceId };
    });
  }
}
