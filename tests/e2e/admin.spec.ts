import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { hashPassword } from 'better-auth/crypto';
import { createDatabase } from '../../packages/database/src/index.js';
import { expectCompactSpacing } from './ui-helpers';
const origin = process.env.AUDIT_ORIGIN!;
test.use({ actionTimeout: 15000 });
// Better Auth resets its burst counter after ten quiet seconds from the last request.
let lastSignInAt = 0;
async function signInWindow() {
  const remaining = 10100 - (Date.now() - lastSignInAt);
  if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
}
async function api<T = unknown>(page: Page, path: string, body?: unknown, method?: string): Promise<{ status: number; body: T }> {
  if (path === '/api/auth/sign-in/email') await signInWindow();
  const result = await page.evaluate(async ({ path, body, method }) => {
    const headers: Record<string, string> = {};
    if (body !== undefined) { headers['x-csrf-token'] = (await (await fetch('/api/v1/csrf')).json()).token; headers['content-type'] = 'application/json'; }
    const response = await fetch(path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  }, { path, body, method });
  if (path === '/api/auth/sign-in/email') lastSignInAt = Date.now();
  return result as { status: number; body: T };
}
async function mail(request: APIRequestContext, email: string, subject: string) {
  for (let i = 0; i < 60; i++) {
    const results = await (await request.get(`http://127.0.0.1:58025/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    const hit = results.messages?.find((item: { Subject: string }) => item.Subject === subject);
    if (hit) { const body = await (await request.get(`http://127.0.0.1:58025/api/v1/message/${hit.ID}`)).json(); const url = String(body.Text).match(/https?:\/\/[^\s<>]+/); if (url) return url[0]; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Expected fixture email not delivered');
}
async function signIn(page: Page, email: string, password: string) {
  await signInWindow();
  await page.goto(`${origin}/admin/login`); await page.getByLabel('Email address').fill(email); await page.getByLabel('Password', { exact: true }).fill(password);
  const completed = page.waitForResponse(response => response.url().endsWith('/api/auth/sign-in/email') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click(); const response = await completed; lastSignInAt = Date.now();
  expect(response.status()).toBe(200);
  await page.waitForURL(url => url.pathname !== '/admin/login', { waitUntil: 'domcontentloaded' });
}
test('super admin alone manages admin credentials; first login, disable, reset and responsive UI work end to end', async ({ page, request, browser }) => {
  const db = createDatabase(), suffix = randomBytes(6).toString('hex');
  mkdirSync('screenshots/rc', { recursive: true });
  const rootEmail = `root-${suffix}@example.com`, adminEmail = `admin-${suffix}@example.com`;
  const rootPassword = 'Root-fixture-password-123', temporaryPassword = 'Temporary-fixture-123', privatePassword = 'Private-fixture-456';
  const childContext = await browser.newContext(), child = await childContext.newPage();
  let rootId = '', workspaceId = '';
  try {
    const root = await db.user.create({ data: { name: 'Super Admin Fixture', email: rootEmail, emailVerified: true, platformRole: 'super_admin', platformAdmin: true } }); rootId = root.id;
    await db.account.create({ data: { userId: root.id, accountId: root.id, providerId: 'credential', password: await hashPassword(rootPassword) } });
    await signIn(page, rootEmail, rootPassword); await expect(page).toHaveURL(`${origin}/admin`); await page.getByRole('navigation',{name:'Administration sections'}).getByRole('link',{name:'Admin accounts',exact:true}).click(); await expect(page.getByRole('heading', { name: 'Admin accounts', exact: true }).last()).toBeVisible();
    expect((await api(page, '/api/v1/admin/admins', { name: 'Elevated', email: `elevated-${suffix}@example.com`, temporaryPassword, platformRole: 'super_admin' })).status).toBe(400);
    expect((await api(page, `/api/v1/admin/admins/${root.id}/status`, { disabled: true }, 'PATCH')).status).toBe(403);
    const csrf = await page.evaluate(async () => (await fetch('/api/v1/admin/admins', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status); expect(csrf).toBe(403);
    await page.getByLabel('Admin name', { exact: true }).fill('Managed Admin Fixture'); await page.getByLabel('Admin email', { exact: true }).fill(adminEmail); await page.getByLabel('New temporary password', { exact: true }).fill(temporaryPassword); await page.getByRole('button', { name: 'Create admin', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Admin accounts', exact: true }).getByRole('status')).toContainText('Admin created. Verification email sent.');
    const created = await db.user.findUniqueOrThrow({ where: { email: adminEmail } }); expect(created.platformRole).toBe('admin'); expect(created.emailVerified).toBe(false);
    const safe = await api(page, '/api/v1/admin/admins'); expect(JSON.stringify(safe.body)).not.toContain(temporaryPassword); expect(JSON.stringify(safe.body)).not.toContain('session_token');
    for (const width of [360, 390, 768, 1440, 1920]) {
      await page.setViewportSize({ width, height: 1000 }); await expectCompactSpacing(page); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if ([390, 1440].includes(width)) await page.screenshot({ path: `screenshots/rc/super-admin-${width}.png`, fullPage: true, animations: 'disabled' });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: 'Dismiss credentials', exact: true }).click(); await expect(page.getByRole('region', { name: 'New admin credentials' })).toHaveCount(0);
    const link = await mail(request, adminEmail, 'Verify your email'); expect(new URL(link).searchParams.get('staff')).toBe('true');
    await child.goto(link); await child.getByRole('button', { name: 'Verify email', exact: true }).click(); await expect(child).toHaveURL(`${origin}/admin/login`);
    await signIn(child, adminEmail, temporaryPassword); await expect(child).toHaveURL(`${origin}/admin/change-password`); await expect(child.getByRole('heading', { name: 'Choose your own password.' })).toBeVisible();
    expect((await api(child, '/api/v1/admin')).status).toBe(403); expect((await api(child, '/api/v1/workspaces')).status).toBe(403);
    expect((await api(child, '/api/auth/update-user', { mustChangePassword: false, platformRole: 'super_admin' })).status).toBe(403);
    expect((await api(child, '/api/auth/change-password', { currentPassword: 'Incorrect-fixture-123', newPassword: privatePassword, revokeOtherSessions: true })).status).toBe(400);
    expect((await db.user.findUniqueOrThrow({ where: { id: created.id } })).mustChangePassword).toBe(true);
    await child.setViewportSize({ width: 390, height: 844 }); await expectCompactSpacing(child);
    await child.getByLabel('Temporary password', { exact: true }).fill(temporaryPassword); await child.getByLabel('Your new password').fill(privatePassword); await child.getByLabel('Confirm new password').fill(privatePassword); await child.getByRole('button', { name: 'Save my password', exact: true }).click();
    await expect(child.getByRole('status')).toContainText('Password saved.'); expect(await db.session.count({ where: { userId: created.id } })).toBe(0);
    await signIn(child, adminEmail, privatePassword); await expect(child).toHaveURL(`${origin}/admin`); if(await child.getByRole('button',{name:'Open navigation',exact:true}).isVisible())await child.getByRole('button',{name:'Open navigation',exact:true}).click();await child.getByRole('navigation',{name:'Administration sections'}).getByRole('link',{name:'Workspaces & plans',exact:true}).click(); await expect(child.getByRole('heading', { name: 'Workspaces & plans' }).last()).toBeVisible(); await expect(child.getByRole('heading', { name: 'Admin accounts', exact: true })).toHaveCount(0);
    expect((await api(child, '/api/v1/admin/admins')).status).toBe(403);
    expect((await api(child, '/api/v1/admin/admins', { name: 'Unauthorized', email: `denied-${suffix}@example.com`, temporaryPassword })).status).toBe(403);
    expect((await api(child, `/api/v1/admin/admins/${created.id}/password`, { temporaryPassword })).status).toBe(403);
    const workspace = await api<{ id: string }>(page, '/api/v1/workspaces', { name: 'Staff permissions fixture' }); workspaceId = workspace.body.id;
    expect((await api(child, `/api/v1/admin/workspaces/${workspaceId}/plan`, { planCode: 'starter' })).status).toBe(201);
    const row = page.locator('.staff-row').filter({ hasText: adminEmail });
    page.once('dialog', dialog => void dialog.accept()); await row.getByRole('button', { name: 'Disable admin', exact: true }).click(); await expect(row).toContainText('Disabled admin');
    expect((await api(child, '/api/v1/session')).status).toBe(401);
    expect((await api(child, '/api/auth/sign-in/email', { email: adminEmail, password: privatePassword })).status).toBe(403);
    await row.getByRole('button', { name: 'Enable admin', exact: true }).click(); await expect(row.getByRole('button', { name: 'Disable admin', exact: true })).toBeVisible();
    await signIn(child, adminEmail, privatePassword); await expect(child).toHaveURL(`${origin}/admin`);
    await row.getByRole('button', { name: 'Reset temporary password', exact: true }).click(); await page.getByLabel('Replacement temporary password').fill('Replacement-fixture-789'); await page.getByRole('button', { name: 'Save temporary password', exact: true }).click(); await expect(row).toContainText('Password setup required');
    expect((await api(child, '/api/v1/session')).status).toBe(401); expect((await api(child, '/api/auth/sign-in/email', { email: adminEmail, password: privatePassword })).status).toBe(401);
    await signIn(child, adminEmail, 'Replacement-fixture-789'); await expect(child).toHaveURL(`${origin}/admin/change-password`);
    await db.session.updateMany({ where: { userId: root.id }, data: { createdAt: new Date(Date.now() - 7200000) } });
    expect((await api(page, '/api/v1/admin/admins', { name: 'Expired reauth', email: `reauth-${suffix}@example.com`, temporaryPassword })).status).toBe(403);
  } finally {
    await childContext.close();
    if (workspaceId) await db.$transaction(async tx => { await tx.subscription.deleteMany({ where: { workspaceId } }); await tx.workspace.delete({ where: { id: workspaceId } }); });
    await db.user.deleteMany({ where: { email: { in: [rootEmail, adminEmail] } } });
    await db.$disconnect();
  }
});
