import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { isolatedDatabase } from './helpers.js';
import { StaffManagement, issueSuperAdminCredentials, createFirstSuperAdmin } from '../../apps/api/src/staff.js';
import { createAuth } from '../../apps/api/src/auth.js';
import { environment } from '../../packages/contracts/src/index.js';

test('public email signup is disabled for ordinary and privilege-injection requests', async () => {
  const isolated = await isolatedDatabase();
  try {
    const env = environment.parse({ ...process.env, NODE_ENV: 'test' }), auth = createAuth(isolated.db, env, env.AUDIT_ORIGIN);
    for (const extra of [{}, { platformRole: 'super_admin', emailVerified: true }]) {
      await assert.rejects(auth.api.signUpEmail({ body: { name: 'Uninvited', email: 'uninvited@example.com', password: 'Unused-password-123', ...extra } as any, asResponse: true }), (error: any) => error.statusCode === 403);
    }
    assert.equal(await isolated.db.user.count(), 0);
    assert.equal(await isolated.db.account.count(), 0);
  } finally { await isolated.close(); }
});

test('a fresh closed-signup installation creates its first super admin only through the local bootstrap operation', async () => {
  const isolated = await isolatedDatabase(), db = isolated.db;
  try {
    const input = { email: 'first-root@example.com', name: 'First root', temporaryPassword: 'First-root-temporary-123' };
    const results = await Promise.allSettled([createFirstSuperAdmin(db, input), createFirstSuperAdmin(db, { ...input, email: 'second-root@example.com' })]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    const root = await db.user.findFirstOrThrow({ where: { platformRole: 'super_admin' } });
    assert.equal(root.emailVerified, false); assert.equal(root.mustChangePassword, true);
    assert.equal(await db.user.count(), 1);
    await assert.rejects(createFirstSuperAdmin(db, { ...input, email: 'another@example.com' }), /already exists/);
    const account = await db.account.findFirstOrThrow({ where: { userId: root.id } });
    assert(await verifyPassword({ hash: account.password!, password: input.temporaryPassword }));
  } finally { await isolated.close(); }
});

test('only a ready super admin provisions customer profiles with optional workspace/plan, safe fields and auditable credential lifecycle', async () => {
  const isolated = await isolatedDatabase(), db = isolated.db;
  try {
    const root = await db.user.create({ data: { name: 'Root', email: 'root@example.com', emailVerified: true, platformRole: 'super_admin', platformAdmin: true } });
    const admin = await db.user.create({ data: { name: 'Admin', email: 'admin@example.com', emailVerified: true, platformRole: 'admin', platformAdmin: true } });
    const users = new StaffManagement(db, 'user');
    const input = { name: 'Managed customer', email: 'CUSTOMER@example.com', temporaryPassword: 'Temporary-password-123', workspaceName: 'Customer team', planCode: 'starter' };
    await assert.rejects(users.create(admin.id, input), /Super admin/);
    await assert.rejects(users.create(root.id, { ...input, platformRole: 'admin' }));
    await assert.rejects(users.create(root.id, { ...input, emailVerified: true }));
    await assert.rejects(users.create(root.id, { ...input, mustChangePassword: false }));
    const user = await users.create(root.id, input);
    assert.equal(user.email, 'customer@example.com'); assert.equal(user.platformRole, 'user');
    assert.equal(user.createdById, root.id); assert.equal(user.emailVerified, false); assert.equal(user.mustChangePassword, true);
    const stored = await db.user.findUniqueOrThrow({ where: { id: user.id } }); assert.equal(stored.platformAdmin, false);
    const account = await db.account.findFirstOrThrow({ where: { userId: user.id, providerId: 'credential' } });
    assert(await verifyPassword({ hash: account.password!, password: input.temporaryPassword }));
    const member = await db.workspaceMember.findFirstOrThrow({ where: { userId: user.id }, include: { workspace: { include: { subscription: true, entitlements: true } } } });
    assert.equal(member.role, 'owner'); assert.equal(member.workspace.subscription?.planCode, 'starter'); assert.equal(member.workspace.entitlements.length, 2);
    const safe = JSON.stringify(await users.list(root.id)); assert(!safe.includes(input.temporaryPassword)); assert(!safe.includes(account.password!));
    await assert.rejects(users.create(root.id, input), /already uses this email/);
    await assert.rejects(users.status(root.id, root.id, { disabled: true }), /Only user/);
    await assert.rejects(users.reset(root.id, admin.id, { temporaryPassword: 'Replacement-password-123' }), /Only user/);
    await db.session.create({ data: { token: 'customer-fixture-session', userId: user.id, expiresAt: new Date(Date.now() + 60000) } });
    await db.passwordResetToken.create({ data: { hash: 'customer-reset-fixture', userId: user.id, expiresAt: new Date(Date.now() + 60000) } });
    await users.status(root.id, user.id, { disabled: true }); assert.equal(await db.session.count({ where: { userId: user.id } }), 0);
    assert((await db.passwordResetToken.findUniqueOrThrow({ where: { hash: 'customer-reset-fixture' } })).usedAt);
    await users.status(root.id, user.id, { disabled: false });
    await users.reset(root.id, user.id, { temporaryPassword: 'Replacement-password-456' });
    assert(await verifyPassword({ hash: (await db.account.findUniqueOrThrow({ where: { id: account.id } })).password!, password: 'Replacement-password-456' }));
    assert.equal(await db.auditLog.count({ where: { subject: user.id, action: { in: ['user_created', 'user_disabled', 'user_enabled', 'user_password_reset'] } } }), 4);
    await db.user.update({ where: { id: root.id }, data: { mustChangePassword: true } });
    await assert.rejects(users.create(root.id, { ...input, email: 'denied@example.com' }), /Super admin/);
  } finally { await isolated.close(); }
});

test('local credential issuance resets only the existing verified super admin and requires first-login password setup', async () => {
  const isolated = await isolatedDatabase(), db = isolated.db;
  try {
    const root = await db.user.create({ data: { name: 'Root', email: 'root@example.com', emailVerified: true, platformRole: 'super_admin', platformAdmin: true } });
    const user = await db.user.create({ data: { name: 'Customer', email: 'customer@example.com', emailVerified: true } });
    await db.account.create({ data: { userId: root.id, accountId: root.id, providerId: 'credential', password: await hashPassword('Previous-password-123') } });
    await db.session.create({ data: { token: 'previous-root-session', userId: root.id, expiresAt: new Date(Date.now() + 60000) } });
    await assert.rejects(issueSuperAdminCredentials(db, user.email, 'Replacement-password-123'), /existing active, verified super admin/);
    await issueSuperAdminCredentials(db, root.email, 'Replacement-password-123');
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: root.id } })).mustChangePassword, true);
    assert.equal(await db.session.count({ where: { userId: root.id } }), 0);
    assert.equal(await db.user.count({ where: { platformRole: 'super_admin' } }), 1);
    const env = environment.parse({ ...process.env, NODE_ENV: 'test' }), auth = createAuth(db, env, env.AUDIT_ORIGIN);
    assert.equal((await auth.api.signInEmail({ body: { email: root.email, password: 'Previous-password-123' }, asResponse: true })).status, 401);
    const signed = await auth.api.signInEmail({ body: { email: root.email, password: 'Replacement-password-123' }, asResponse: true }); assert.equal(signed.status, 200);
    const headers = new Headers({ cookie: signed.headers.getSetCookie().map(value => value.split(';')[0]).join('; '), origin: env.AUDIT_ORIGIN });
    assert.equal((await auth.api.changePassword({ headers, body: { currentPassword: 'Replacement-password-123', newPassword: 'Private-password-456' }, asResponse: true })).status, 200);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: root.id } })).mustChangePassword, false);
  } finally { await isolated.close(); }
});
