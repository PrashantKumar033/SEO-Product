import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, Res, Inject, ForbiddenException, BadRequestException, NotFoundException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBody } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { APIError } from 'better-auth/api';
import { z } from 'zod';
import { Platform, digest } from './platform.js';
import { StaffManagement } from './staff.js';
import { requireTools,effectiveTools } from './tool-access.js';
import { productSchema, scheduleInput, switchInput, roleSchema, nameSchema, dashboardResponse, type ProductCode } from '../../../packages/contracts/src/index.js';
import { available, geminiConfigured, recommendationsConfigured, performanceEnabled, providerReadiness } from '../../../src/providers.mjs';
import { reportCSV } from '../../../src/report.mjs';
@ApiTags('Platform')
@Controller('api/v1')
export class PlatformController {
  constructor(@Inject(Platform) readonly platform: Platform) {}
  @Get('health/live') live() { return { status: 'ok', version: '1.0.0-rc.1' }; }
  @Get('session') async session(@Req() req: Request) { return this.platform.identity(req, true); }
  @Post('account/verify-email') async verifyEmail(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() raw: unknown) {
    const { token } = z.object({ token: z.string().min(20).max(4096) }).strict().parse(raw);
    let result: globalThis.Response;
    try { result = await this.platform.auth(res.locals.externalOrigin as string).api.verifyEmail({ query: { token }, headers: fromNodeHeaders(req.headers), asResponse: true }); }
    catch (error) {
      if (error instanceof APIError && error.statusCode >= 400 && error.statusCode < 500) throw new BadRequestException('This verification link is invalid, expired or already used. Request a new verification email.');
      throw new ServiceUnavailableException('Verification is temporarily unavailable. Please try again.');
    }
    if (result.status >= 500) throw new ServiceUnavailableException('Verification is temporarily unavailable. Please try again.');
    if (!result.ok) throw new BadRequestException('This verification link is invalid, expired or already used. Request a new verification email.');
    return { verified: true };
  }
  @Get('account/sessions') async sessions(@Req() req: Request) {
    const user = await this.platform.identity(req), current = await this.platform.auth().api.getSession({ headers: fromNodeHeaders(req.headers) });
    const sessions = await this.platform.db.session.findMany({ where: { userId: user.id, expiresAt: { gt: new Date() } }, select: { id: true, createdAt: true, expiresAt: true, userAgent: true } });
    return sessions.map(s => ({ ...s, current: s.id === current?.session.id }));
  }
  @Delete('account/sessions/:id') async revokeSession(@Req() req: Request, @Param('id') id: string) {
    const user = await this.platform.identity(req); await this.platform.db.session.deleteMany({ where: { id, userId: user.id } }); return { success: true };
  }
  @Get('products') products() { return this.platform.db.product.findMany(); }
  @Get('providers') async providers(@Req() req: Request) {
    await this.platform.identity(req);
    return { visibility: available(), recommendations: recommendationsConfigured(), performance: performanceEnabled(), readiness: providerReadiness(), rendered: process.env.ENABLE_RENDERED_ANALYSIS === 'true' && !!process.env.RENDER_EGRESS_PROXY_URL, gemini: geminiConfigured(), paidEnabled: process.env.ALLOW_PAID_AI === 'true', groundingEnabled: process.env.ENABLE_GEMINI_GROUNDING === 'true' };
  }
  @Get('workspaces') async workspaces(@Req() req: Request) { return this.platform.workspaces(await this.platform.identity(req)); }
  @Post('workspaces') @ApiOperation({ summary: 'Create a workspace with an owner and both product entitlements' }) @ApiBody({ schema: { type: 'object', required: ['name'], properties: { name: { type: 'string', maxLength: 100 } } } })
  async createWorkspace(@Req() req: Request, @Body() body: unknown) { return this.platform.createWorkspace(await this.platform.identity(req), body); }
  @Patch('workspaces/:id') async renameWorkspace(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await this.platform.identity(req); await this.platform.membership(user.id, id, ['owner', 'admin']);
    const { name } = z.object({ name: nameSchema }).strict().parse(body);
    return this.platform.db.$transaction(async tx => { const w = await tx.workspace.update({ where: { id }, data: { name } }); await tx.auditLog.create({ data: { actorId: user.id, workspaceId: id, action: 'workspace_renamed', subject: id } }); return w; });
  }
  @Get('projects') async projects(@Req() req: Request, @Query('workspaceId') workspaceId?: string) {
    const u = await this.platform.identity(req); if (workspaceId) await this.platform.membership(u.id, workspaceId);
    return this.platform.db.project.findMany({ where: { ...(workspaceId ? { workspaceId } : {}), archivedAt: null, workspace: { members: { some: { userId: u.id } } } }, orderBy: { createdAt: 'asc' }, take: 100 });
  }
  @Post('projects') async createProject(@Req() req: Request, @Body() body: unknown) { return this.platform.createProject(await this.platform.identity(req), body); }
  @Patch('projects/:id') async editProject(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) { return this.platform.editProject(await this.platform.identity(req), id, body); }
  @Get('projects/:id') async project(@Req() req: Request, @Param('id') id: string, @Query('product') raw: string) {
    const user = await this.platform.identity(req), product = productSchema.parse(raw);
    const project = await this.platform.project(user.id, id, undefined, product);
    const [quota, runs, tracking, prompts, competitors, schedule, notifications] = await Promise.all([
      this.platform.quota(this.platform.db, project.workspaceId, product),
      product === 'audit' ? this.platform.db.auditRun.findMany({ where: { projectId: id, workspaceId: project.workspaceId }, orderBy: { createdAt: 'desc' }, take: 20 }) : this.platform.db.visibilityRun.findMany({ where: { projectId: id, workspaceId: project.workspaceId }, orderBy: { createdAt: 'desc' }, take: 20 }),
      this.platform.db.trackingConfiguration.findUnique({ where: { projectId: id } }), this.platform.db.trackedPrompt.findMany({ where: { projectId: id } }), this.platform.db.competitor.findMany({ where: { projectId: id } }),
      this.platform.db.monitoringSchedule.findUnique({ where: { projectId_product: { projectId: id, product } } }),
      this.platform.db.notification.findMany({ where: { workspaceId: project.workspaceId }, orderBy: { createdAt: 'desc' }, take: 20 })
    ]);
    const allowedTools=effectiveTools(await requireTools(this.platform.db,user.id,project.workspaceId,[]));
    return dashboardResponse.parse({ project,allowedTools, quota, runs, tracking: { ...tracking, prompts, competitors }, schedule, notifications });
  }
  @Post('projects/:id/tracking') async tracking(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) { return this.platform.saveTracking(await this.platform.identity(req), id, body); }
  @Post('projects/:id/runs') async run(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) { return this.platform.queue(await this.platform.identity(req), id, body); }
  @Post('projects/:id/runs/:runId/cancel') async cancelRun(@Req() req:Request,@Param('id') id:string,@Param('runId') runId:string){return this.platform.cancelRun(await this.platform.identity(req),id,runId);}
  @Post('projects/:id/schedule') async schedule(@Req() req: Request, @Param('id') id: string, @Body() raw: unknown) {
    return this.platform.saveSchedule(await this.platform.identity(req),id,raw);
  }
  @Get('workspaces/:id/members') async members(@Req() req: Request, @Param('id') id: string) {
    const user = await this.platform.identity(req); await this.platform.membership(user.id, id, ['owner', 'admin']);
    return this.platform.db.workspaceMember.findMany({ where: { workspaceId: id }, select: { userId: true, role: true, blockedTools:true, user: { select: { name: true, email: true } } } });
  }
  @Patch('workspaces/:id/members/:userId') async member(@Req() req: Request, @Param('id') id: string, @Param('userId') userId: string, @Body() raw: unknown) {
    const actor = await this.platform.identity(req); await this.platform.membership(actor.id, id, ['owner']);
    const { role } = z.object({ role: roleSchema }).strict().parse(raw);
    return this.platform.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id=${id} FOR UPDATE`;
      const current = await tx.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: id, userId } } });
      if (!current) throw new NotFoundException('Member not found');
      if (current.role === 'owner' && role !== 'owner' && await tx.workspaceMember.count({ where: { workspaceId: id, role: 'owner' } }) <= 1) throw new ConflictException('Keep at least one workspace owner');
      const member = await tx.workspaceMember.update({ where: { workspaceId_userId: { workspaceId: id, userId } }, data: { role } });
      await tx.auditLog.create({ data: { actorId: actor.id, workspaceId: id, action: 'member_role_changed', subject: userId } }); return member;
    });
  }
  @Delete('workspaces/:id/members/:userId') async removeMember(@Req() req: Request, @Param('id') id: string, @Param('userId') userId: string) {
    const actor = await this.platform.identity(req); await this.platform.membership(actor.id, id, ['owner']);
    return this.platform.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id=${id} FOR UPDATE`;
      const current = await tx.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: id, userId } } });
      if (!current) throw new NotFoundException('Member not found');
      if (current.role === 'owner' && await tx.workspaceMember.count({ where: { workspaceId: id, role: 'owner' } }) <= 1) throw new ConflictException('Keep at least one workspace owner');
      await tx.workspaceMember.delete({ where: { workspaceId_userId: { workspaceId: id, userId } } });
      await tx.auditLog.create({ data: { actorId: actor.id, workspaceId: id, action: 'member_removed', subject: userId } }); return { success: true };
    });
  }
  @Post('workspaces/:id/invitations') async invitation(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Param('id') id: string, @Body() body: unknown) { return this.platform.invitation(await this.platform.identity(req), id, body, res.locals.externalOrigin as string); }
  @Post('invitations/accept') async accept(@Req() req: Request, @Body() raw: unknown) { return this.platform.acceptInvitation(await this.platform.identity(req), z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).strict().parse(raw).token); }
  @Get('projects/:id/reports/:runId') async report(@Req() req: Request, @Res() res: Response, @Param('id') id: string, @Param('runId') runId: string, @Query('product') raw: string, @Query('format') format?: string) {
    const product = productSchema.parse(raw), user = await this.platform.identity(req); const p = await this.platform.project(user.id, id, undefined, product);
    const where = { id: runId, projectId: id, workspaceId: p.workspaceId };
    const run = product === 'audit' ? await this.platform.db.auditRun.findFirst({ where }) : await this.platform.db.visibilityRun.findFirst({ where });
    if (!run?.result) throw new NotFoundException('Report unavailable');
    const csv = format === 'csv';
    await this.platform.db.report.upsert({ where: { runId_format: { runId, format: csv ? 'csv' : 'json' } }, update: {}, create: { workspaceId: p.workspaceId, projectId: id, product, runId, format: csv ? 'csv' : 'json', ...(product === 'audit' ? { auditRunId: runId } : { visibilityRunId: runId }) } });
    res.setHeader('Content-Disposition', `attachment; filename="${product}-${run.id}.${csv ? 'csv' : 'json'}"`);
    res.type(csv ? 'text/csv' : 'application/json').send(csv ? reportCSV(product, p, { ...run, created: run.createdAt.toISOString(), result: run.result }) : JSON.stringify({ project: p.domain, product, status: run.status, created: run.createdAt, result: run.result }, null, 2));
  }
  @Post('switch/prepare') async prepareSwitch(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() raw: unknown) {
    const user = await this.platform.identity(req); const input = switchInput.parse(raw);
    let workspaceId = input.workspaceId;
    if (input.projectId) workspaceId = (await this.platform.project(user.id, input.projectId)).workspaceId;
    if (workspaceId) await this.platform.membership(user.id, workspaceId);
    const target = input.product === 'audit' ? this.platform.env.AUDIT_ORIGIN : this.platform.env.VISIBILITY_ORIGIN;
    const path = input.projectId ? `/app/${input.product}/projects/${encodeURIComponent(input.projectId)}/overview` : `/app/${input.product}${workspaceId ? `?workspace=${encodeURIComponent(workspaceId)}` : ''}`;
    const source = res.locals.externalOrigin as string;
    if (target === source) return { url: path };
    const auth = this.platform.auth(source); const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) throw new ForbiddenException();
    const { token } = await auth.api.generateOneTimeToken({ headers: fromNodeHeaders(req.headers) });
    await this.platform.db.switchGrant.create({ data: { hash: digest(token), userId: user.id, sessionId: session.session.id, sourceOrigin: source, targetOrigin: target, workspaceId, projectId: input.projectId, product: input.product, expiresAt: new Date(Date.now() + 60000) } });
    return { action: `${target}/api/v1/switch/consume`, token };
  }
  @Post('switch/consume') async consumeSwitch(@Req() req: Request, @Res() res: Response, @Body() raw: unknown) {
    const { token } = z.object({ token: z.string().min(16).max(256) }).strict().parse(raw);
    const hash = digest(token), target = res.locals.externalOrigin as string;
    const grant = await this.platform.db.$transaction(async tx => {
      const row = await tx.switchGrant.findUnique({ where: { hash } });
      if (!row || row.expiresAt < new Date() || row.sourceOrigin !== req.get('origin') || row.targetOrigin !== target) throw new ForbiddenException('Switch request expired or invalid');
      if ((await tx.switchGrant.deleteMany({ where: { hash } })).count !== 1) throw new ForbiddenException('Switch request already used');
      return row;
    });
    const active = await this.platform.db.session.findFirst({ where: { id: grant.sessionId, userId: grant.userId, expiresAt: { gt: new Date() } } });
    if (!active) throw new ForbiddenException('Source session expired');
    if (grant.projectId) await this.platform.project(grant.userId, grant.projectId);
    const verified = await this.platform.auth(target).api.verifyOneTimeToken({ body: { token }, asResponse: true });
    if (!verified.ok) throw new ForbiddenException('Switch token rejected');
    for (const value of verified.headers.getSetCookie()) res.appendHeader('Set-Cookie', value);
    if (grant.workspaceId) await this.platform.membership(grant.userId, grant.workspaceId);
    res.redirect(303, grant.projectId ? `/app/${grant.product}/projects/${encodeURIComponent(grant.projectId)}/overview` : `/app/${grant.product}${grant.workspaceId ? `?workspace=${encodeURIComponent(grant.workspaceId)}` : ''}`);
  }
  @Get('admin') async admin(@Req() req: Request) {
    const self = await this.platform.staffIdentity(req);
    const [users, workspaces, jobs, logs] = await Promise.all([this.platform.db.user.findMany({ select: { id: true, name: true, email: true, emailVerified: true, platformRole: true, accountDisabled: true }, take: 100 }), this.platform.db.workspace.findMany({ include: { subscription: true }, take: 100 }), this.platform.db.jobExecution.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }), this.platform.db.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 100 })]);
    return { self, users, workspaces, jobs, logs };
  }
  @Get('admin/admins') async admins(@Req() req: Request) {
    const actor = await this.platform.staffIdentity(req, true);
    return new StaffManagement(this.platform.db).list(actor.id);
  }
  @Post('admin/admins') async createAdmin(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() raw: unknown) {
    const actor = await this.platform.staffIdentity(req, true, true);
    const admin = await new StaffManagement(this.platform.db).create(actor.id, raw);
    let verificationEmailSent = false;
    try {
      await this.platform.auth(res.locals.externalOrigin as string).api.sendVerificationEmail({ body: { email: admin.email, callbackURL: `${res.locals.externalOrigin}/admin/login` } });
      verificationEmailSent = true;
    } catch { /* Account is saved. The super admin can resend without creating another account. */ }
    return { admin, verificationEmailSent };
  }
  @Patch('admin/admins/:id/status') async adminStatus(@Req() req: Request, @Param('id') id: string, @Body() raw: unknown) {
    const actor = await this.platform.staffIdentity(req, true, true);
    return new StaffManagement(this.platform.db).status(actor.id, id, raw);
  }
  @Post('admin/admins/:id/password') async adminPassword(@Req() req: Request, @Param('id') id: string, @Body() raw: unknown) {
    const actor = await this.platform.staffIdentity(req, true, true);
    return new StaffManagement(this.platform.db).reset(actor.id, id, raw);
  }
  @Post('admin/admins/:id/verification') async adminVerification(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Param('id') id: string) {
    const actor = await this.platform.staffIdentity(req, true, true);
    const admin = await this.platform.db.user.findFirst({where:{id,platformRole:'admin'},select:{email:true,emailVerified:true,accountDisabled:true}});
    if (!admin || admin.accountDisabled || admin.emailVerified) throw new BadRequestException('Choose an active admin whose email is not verified');
    try { await this.platform.auth(res.locals.externalOrigin as string).api.sendVerificationEmail({ body: { email: admin.email, callbackURL: `${res.locals.externalOrigin}/admin/login` } }); }
    catch { throw new ServiceUnavailableException('Verification email could not be sent. Please retry.'); }
    return { success: true };
  }
  @Post('admin/users') async createCustomer(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() raw: unknown) {
    const actor = await this.platform.staffIdentity(req, true, true);
    const user = await new StaffManagement(this.platform.db, 'user').create(actor.id, raw);
    let verificationEmailSent = false;
    try {
      await this.platform.auth(res.locals.externalOrigin as string).api.sendVerificationEmail({ body: { email: user.email, callbackURL: `${res.locals.externalOrigin}/login?product=audit` } });
      verificationEmailSent = true;
    } catch { /* The saved account can be verified through the resend action. */ }
    return { user, verificationEmailSent };
  }
  @Patch('admin/users/:id/status') async customerStatus(@Req() req: Request, @Param('id') id: string, @Body() raw: unknown) {
    const actor = await this.platform.staffIdentity(req, true, true);
    return new StaffManagement(this.platform.db, 'user').status(actor.id, id, raw);
  }
  @Post('admin/users/:id/password') async customerPassword(@Req() req: Request, @Param('id') id: string, @Body() raw: unknown) {
    const actor = await this.platform.staffIdentity(req, true, true);
    return new StaffManagement(this.platform.db, 'user').reset(actor.id, id, raw);
  }
  @Post('admin/users/:id/verification') async customerVerification(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Param('id') id: string) {
    await this.platform.staffIdentity(req, true, true);
    const user = await this.platform.db.user.findFirst({ where: { id, platformRole: 'user', accountDisabled: false, emailVerified: false }, select: { email: true } });
    if (!user) throw new BadRequestException('Choose an active user whose email is not verified');
    try { await this.platform.auth(res.locals.externalOrigin as string).api.sendVerificationEmail({ body: { email: user.email, callbackURL: `${res.locals.externalOrigin}/login?product=audit` } }); }
    catch { throw new ServiceUnavailableException('Verification email could not be sent. Please retry.'); }
    return { success: true };
  }
  @Post('admin/workspaces/:id/plan') async plan(@Req() req: Request, @Param('id') id: string, @Body() raw: unknown) {
    const actor = await this.platform.staffIdentity(req);
    const { planCode } = z.object({ planCode: z.enum(['free', 'starter', 'professional', 'agency']) }).strict().parse(raw);
    return this.platform.db.$transaction(async tx => { const sub = await tx.subscription.upsert({ where: { workspaceId: id }, create: { workspaceId: id, planCode, status: 'active', source: 'admin' }, update: { planCode, status: 'active', source: 'admin', periodEnd: null } }); await tx.auditLog.create({ data: { workspaceId: id, actorId: actor.id, action: 'plan_assigned', subject: planCode } }); return sub; });
  }
  @Post('workspaces/:id/entitlements') async entitlement(@Req() req: Request, @Param('id') id: string, @Body() raw: unknown) {
    const actor = await this.platform.identity(req); await this.platform.membership(actor.id, id, ['owner']);
    const { product, enabled } = z.object({ product: productSchema, enabled: z.boolean() }).strict().parse(raw);
    return this.platform.db.$transaction(async tx => { const result = await tx.productEntitlement.upsert({ where: { workspaceId_productCode: { workspaceId: id, productCode: product } }, create: { workspaceId: id, productCode: product, enabled }, update: { enabled } }); if (!enabled) await tx.monitoringSchedule.updateMany({ where: { workspaceId: id, product }, data: { enabled: false } }); await tx.auditLog.create({ data: { workspaceId: id, actorId: actor.id, action: 'entitlement_updated', subject: product } }); return result; });
  }
}
