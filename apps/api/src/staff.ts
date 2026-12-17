import { ForbiddenException, ConflictException, NotFoundException } from '@nestjs/common';
import { hashPassword } from 'better-auth/crypto';
import type { Database, Transaction } from '../../../packages/database/src/index.js';
import { adminCreateInput, customerCreateInput, adminResetInput, adminStatusInput } from '../../../packages/contracts/src/index.js';
const staffSelect = { id: true, name: true, email: true, emailVerified: true, platformRole: true, accountDisabled: true, mustChangePassword: true, createdById: true, createdAt: true } as const;
async function lock(tx: Transaction) { await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('expert-platform-staff'))::text AS lock`; }
async function superAdmin(tx: Transaction, actorId: string) {
  const actor = await tx.user.findUnique({ where: { id: actorId } });
  if (!actor || actor.platformRole !== 'super_admin' || actor.accountDisabled || actor.mustChangePassword || !actor.emailVerified) throw new ForbiddenException('Super admin access is required');
}
async function targetAccount(tx: Transaction, id: string, role: 'admin' | 'user') {
  const target = await tx.user.findUnique({ where: { id } });
  if (!target) throw new NotFoundException('Account not found');
  if (target.platformRole !== role) throw new ForbiddenException(`Only ${role} accounts can be managed here`);
  return target;
}
async function revoke(tx: Transaction, userId: string) {
  await tx.session.deleteMany({ where: { userId } });
  await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
  await tx.verification.deleteMany({ where: { value: userId, identifier: { startsWith: 'reset-password:' } } });
}
export class StaffManagement {
  constructor(readonly db: Database, readonly role: 'admin' | 'user' = 'admin') {}
  async list(actorId: string) {
    return this.db.$transaction(async tx => { await superAdmin(tx, actorId); return tx.user.findMany({ where: { platformRole: this.role === 'user' ? 'user' : { in: ['admin', 'super_admin'] } }, select: staffSelect, orderBy: { createdAt: 'asc' }, take: 100 }); });
  }
  async create(actorId: string, raw: unknown) {
    const customerInput = this.role === 'user' ? customerCreateInput.parse(raw) : undefined;
    const input = customerInput ?? adminCreateInput.parse(raw), password = await hashPassword(input.temporaryPassword);
    return this.db.$transaction(async tx => {
      await lock(tx); await superAdmin(tx, actorId);
      if (await tx.user.findUnique({ where: { email: input.email } })) throw new ConflictException('An account already uses this email. Use a different email.');
      const user = await tx.user.create({ data: { email: input.email, name: input.name, platformRole: this.role, platformAdmin: this.role === 'admin', mustChangePassword: true, emailVerified: false, createdById: actorId }, select: staffSelect });
      await tx.account.create({ data: { userId: user.id, accountId: user.id, providerId: 'credential', password } });
      if (customerInput?.workspaceName) {
        const workspace = await tx.workspace.create({ data: { name: customerInput.workspaceName, members: { create: { userId: user.id, role: 'owner' } }, subscription: { create: { planCode: customerInput.planCode, status: 'active', source: 'admin' } }, entitlements: { create: [{ productCode: 'audit', enabled: true }, { productCode: 'visibility', enabled: true }] } } });
        await tx.auditLog.create({ data: { actorId, workspaceId: workspace.id, action: 'customer_workspace_created', subject: user.id } });
      }
      await tx.auditLog.create({ data: { actorId, action: `${this.role}_created`, subject: user.id } });
      return user;
    });
  }
  async status(actorId: string, id: string, raw: unknown) {
    const { disabled } = adminStatusInput.parse(raw);
    return this.db.$transaction(async tx => {
      await lock(tx); await superAdmin(tx, actorId); await targetAccount(tx, id, this.role);
      await revoke(tx, id);
      const user = await tx.user.update({ where: { id }, data: { accountDisabled: disabled }, select: staffSelect });
      await tx.auditLog.create({ data: { actorId, action: `${this.role}_${disabled ? 'disabled' : 'enabled'}`, subject: id } }); return user;
    });
  }
  async reset(actorId: string, id: string, raw: unknown) {
    const { temporaryPassword } = adminResetInput.parse(raw), password = await hashPassword(temporaryPassword);
    return this.db.$transaction(async tx => {
      await lock(tx); await superAdmin(tx, actorId); await targetAccount(tx, id, this.role);
      const account = await tx.account.findUnique({ where: { providerId_accountId: { providerId: 'credential', accountId: id } } });
      if (!account) throw new ConflictException('This account has no password login');
      await tx.account.update({ where: { id: account.id }, data: { password } });
      await tx.user.update({ where: { id }, data: { mustChangePassword: true } });
      await revoke(tx, id);
      await tx.auditLog.create({ data: { actorId, action: `${this.role}_password_reset`, subject: id } }); return { success: true };
    });
  }
}
export async function bootstrapSuperAdmin(db: Database, email: string) {
  return db.$transaction(async tx => {
    await lock(tx);
    const target = await tx.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!target?.emailVerified || target.accountDisabled || target.mustChangePassword) throw new ConflictException('Use an existing active, email-verified account');
    const existing = await tx.user.findFirst({ where: { platformRole: 'super_admin' } });
    if (existing && existing.id !== target.id) throw new ConflictException('A super admin already exists. This command only bootstraps the first super admin.');
    await tx.user.update({ where: { id: target.id }, data: { platformRole: 'super_admin', platformAdmin: true } });
    await tx.session.deleteMany({ where: { userId: target.id } });
    await tx.auditLog.create({ data: { actorId: target.id, action: 'super_admin_bootstrapped', subject: target.id } });
    return { id: target.id, role: 'super_admin' as const };
  });
}

// Local operator recovery only. No HTTP endpoint can reset a super admin.
export async function issueSuperAdminCredentials(db: Database, email: string, temporaryPassword: string) {
  adminResetInput.parse({ temporaryPassword });
  const password = await hashPassword(temporaryPassword);
  return db.$transaction(async tx => {
    await lock(tx);
    const user = await tx.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user || user.platformRole !== 'super_admin' || !user.emailVerified || user.accountDisabled) throw new ConflictException('Use the existing active, verified super admin email');
    await tx.account.upsert({ where: { providerId_accountId: { providerId: 'credential', accountId: user.id } }, create: { userId: user.id, accountId: user.id, providerId: 'credential', password }, update: { password } });
    await tx.user.update({ where: { id: user.id }, data: { mustChangePassword: true } });
    await revoke(tx, user.id);
    await tx.auditLog.create({ data: { actorId: user.id, action: 'super_admin_credentials_issued_locally', subject: user.id } });
    return { email: user.email, name: user.name };
  });
}

export async function createFirstSuperAdmin(db: Database, raw: unknown) {
  const input = adminCreateInput.parse(raw), password = await hashPassword(input.temporaryPassword);
  return db.$transaction(async tx => {
    await lock(tx);
    if (await tx.user.findFirst({ where: { platformRole: 'super_admin' } })) throw new ConflictException('A super admin already exists. Sign in or use the local credential recovery command.');
    if (await tx.user.findUnique({ where: { email: input.email } })) throw new ConflictException('This email already has an account. Verify it and use superadmin:bootstrap instead.');
    const user = await tx.user.create({ data: { name: input.name, email: input.email, emailVerified: false, platformRole: 'super_admin', platformAdmin: true, mustChangePassword: true }, select: staffSelect });
    await tx.account.create({ data: { userId: user.id, accountId: user.id, providerId: 'credential', password } });
    await tx.auditLog.create({ data: { actorId: user.id, action: 'first_super_admin_created_locally', subject: user.id } });
    return user;
  });
}
