import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { isolatedDatabase } from './helpers.js';
import { StaffManagement, bootstrapSuperAdmin } from '../../apps/api/src/staff.js';
import { createAuth } from '../../apps/api/src/auth.js';
import { environment } from '../../packages/contracts/src/index.js';

test('only the first verified account can bootstrap super admin; concurrent bootstrap cannot create two', async () => {
  const isolated = await isolatedDatabase(), db = isolated.db;
  try {
    const first = await db.user.create({ data: { email: 'first@example.com', name: 'First', emailVerified: true } });
    const second = await db.user.create({ data: { email: 'second@example.com', name: 'Second', emailVerified: true } });
    await db.user.create({ data: { email: 'pending@example.com', name: 'Pending' } });
    await assert.rejects(bootstrapSuperAdmin(db, 'pending@example.com'), /verified account/);
    const results = await Promise.allSettled([bootstrapSuperAdmin(db, first.email), bootstrapSuperAdmin(db, second.email)]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(await db.user.count({ where: { platformRole: 'super_admin' } }), 1);
    const root = await db.user.findFirstOrThrow({ where: { platformRole: 'super_admin' } });
    await bootstrapSuperAdmin(db, root.email);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: root.id } })).platformAdmin, true);
  } finally { await isolated.close(); }
});

test('staff management rechecks actor, protects super admins, hashes credentials and revokes access/reset links', async () => {
  const isolated = await isolatedDatabase(), db = isolated.db, staff = new StaffManagement(db);
  try {
    const root = await db.user.create({ data: { name: 'Super admin', email: 'root@example.com', emailVerified: true } });
    await bootstrapSuperAdmin(db, root.email);
    const ordinary = await db.user.create({ data: { name: 'Ordinary', email: 'ordinary@example.com', emailVerified: true } });
    const input = { name: 'Admin fixture', email: 'ADMIN@example.com', temporaryPassword: 'Temporary-password-123' };
    await assert.rejects(staff.create(ordinary.id, input), /Super admin/);
    await assert.rejects(staff.create(root.id, { ...input, platformRole: 'super_admin' }));
    const admin = await staff.create(root.id, input);
    assert.equal(admin.email, 'admin@example.com'); assert.equal(admin.platformRole, 'admin'); assert.equal(admin.mustChangePassword, true); assert.equal(admin.emailVerified, false);
    const account = await db.account.findFirstOrThrow({ where: { userId: admin.id } });
    assert.notEqual(account.password, input.temporaryPassword); assert(await verifyPassword({ hash: account.password!, password: input.temporaryPassword }));
    assert(!JSON.stringify(admin).includes('password')); assert(!JSON.stringify(await staff.list(root.id)).includes(input.temporaryPassword));
    await assert.rejects(staff.create(root.id, input), /already uses/);
    await assert.rejects(staff.list(admin.id), /Super admin/);
    await assert.rejects(staff.status(admin.id, root.id, { disabled: true }), /Super admin/);
    await assert.rejects(staff.reset(root.id, root.id, { temporaryPassword: input.temporaryPassword }), /Only admin/);
    await assert.rejects(staff.status(root.id, root.id, { disabled: true }), /Only admin/);
    await db.session.create({ data: { token: 'fixture-session', userId: admin.id, expiresAt: new Date(Date.now()+60000) } });
    await db.verification.create({ data: { identifier: 'reset-password:fixture', value: admin.id, expiresAt: new Date(Date.now()+60000) } });
    await db.passwordResetToken.create({ data: { hash: 'fixture', userId: admin.id, expiresAt: new Date(Date.now()+60000) } });
    await staff.status(root.id, admin.id, { disabled: true });
    assert.equal(await db.session.count({ where: { userId: admin.id } }), 0); assert.equal(await db.verification.count({ where: { value: admin.id } }), 0);
    assert((await db.passwordResetToken.findUniqueOrThrow({ where: { hash: 'fixture' } })).usedAt);
    await staff.status(root.id, admin.id, { disabled: false });
    await staff.reset(root.id, admin.id, { temporaryPassword: 'Replacement-password-456' });
    assert(await verifyPassword({ hash: (await db.account.findUniqueOrThrow({ where: { id: account.id } })).password!, password: 'Replacement-password-456' }));
    await db.user.update({ where: { id: root.id }, data: { accountDisabled: true } });
    await assert.rejects(staff.create(root.id, { ...input, email: 'another@example.com' }), /Super admin/);
    assert.equal(await db.user.count({ where: { email: 'another@example.com' } }), 0);
  } finally { await isolated.close(); }
});

test('maintained auth restricts disabled admins and clears forced setup only after successful password changes', async () => {
  const isolated = await isolatedDatabase(), db = isolated.db;
  const env = environment.parse({ ...process.env, NODE_ENV: 'test' }), auth = createAuth(db, env, env.AUDIT_ORIGIN);
  try {
    const user = await db.user.create({ data: { name: 'Password fixture', email: 'password@example.com', emailVerified: true, platformRole: 'admin', platformAdmin: true, mustChangePassword: true } });
    await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: 'credential', password: await hashPassword('Temporary-password-123') } });
    const signed = await auth.api.signInEmail({ body: { email: user.email, password: 'Temporary-password-123' }, asResponse: true }); assert.equal(signed.status, 200);
    const cookie = signed.headers.getSetCookie().map(v => v.split(';')[0]).join('; '), headers = new Headers({ cookie, origin: env.AUDIT_ORIGIN });
    const denied = await auth.api.changePassword({ headers, body: { currentPassword: 'wrong-password-123', newPassword: 'New-password-456', revokeOtherSessions: true }, asResponse: true }); assert(denied.status >= 400);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).mustChangePassword, true);
    const changed = await auth.api.changePassword({ headers, body: { currentPassword: 'Temporary-password-123', newPassword: 'New-password-456', revokeOtherSessions: true }, asResponse: true }); assert.equal(changed.status, 200);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).mustChangePassword, false); assert.equal(await db.session.count({ where: { userId: user.id } }), 0);
    const newSession = await auth.api.signInEmail({ body: { email: user.email, password: 'New-password-456' }, asResponse: true });
    const newHeaders = new Headers({ origin: env.AUDIT_ORIGIN, cookie: newSession.headers.getSetCookie().map(v => v.split(';')[0]).join('; ') });
    await auth.api.updateUser({ headers: newHeaders, body: { name: 'Safe profile', platformRole: 'super_admin', platformAdmin: false, mustChangePassword: true, accountDisabled: true } as any, asResponse: true });
    const unchanged = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.equal(unchanged.platformRole, 'admin'); assert.equal(unchanged.platformAdmin, true); assert.equal(unchanged.mustChangePassword, false); assert.equal(unchanged.accountDisabled, false);
    await db.user.update({ where: { id: user.id }, data: { mustChangePassword: true } });
    await db.verification.create({ data: { identifier: 'reset-password:recovery-fixture', value: user.id, expiresAt: new Date(Date.now()+60000) } });
    const recovered = await auth.api.resetPassword({ body: { token: 'recovery-fixture', newPassword: 'Recovered-password-789' }, asResponse: true }); assert.equal(recovered.status, 200);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).mustChangePassword, false); assert.equal(await db.session.count({ where: { userId: user.id } }), 0);
    assert.equal((await auth.api.resetPassword({ body: { token: 'recovery-fixture', newPassword: 'Replayed-password-789' }, asResponse: true })).status, 400);
    await db.user.update({ where: { id: user.id }, data: { accountDisabled: true } });
    const blocked = await auth.api.signInEmail({ body: { email: user.email, password: 'Recovered-password-789' }, asResponse: true }); assert.equal(blocked.status, 403);
    assert.equal(await db.session.count({ where: { userId: user.id } }), 0);
  } finally { await isolated.close(); }
});
