import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { createDatabase } from '../../packages/database/src/index.js';
import { expectCompactSpacing } from './ui-helpers';
const origin = process.env.AUDIT_ORIGIN!;
test.use({ actionTimeout: 15000 });

async function api(page: Page, path: string, body?: unknown, method?: string) {
  return page.evaluate(async ({ path, body, method }) => {
    const headers: Record<string, string> = {};
    if (body !== undefined) { headers['content-type'] = 'application/json'; headers['x-csrf-token'] = (await (await fetch('/api/v1/csrf')).json()).token; }
    const response = await fetch(path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  }, { path, body, method });
}
async function verification(request: APIRequestContext, email: string) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const search = await (await request.get(`http://127.0.0.1:58025/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    const hit = search.messages?.find((item: { Subject: string }) => item.Subject === 'Verify your email');
    if (hit) { const message = await (await request.get(`http://127.0.0.1:58025/api/v1/message/${hit.ID}`)).json(); const url = String(message.Text).match(/https?:\/\/[^\s<>]+/); if (url) return url[0]; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Managed-account fixture verification email missing');
}
let lastLogin = 0;
async function signIn(page: Page, email: string, password: string, staff = false) {
  const delay = 10100 - (Date.now() - lastLogin); if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
  await page.goto(`${origin}/${staff ? 'admin/login' : 'login'}`);
  await page.getByLabel('Email address').fill(email); await page.getByLabel('Password', { exact: true }).fill(password);
  const done = page.waitForResponse(response => response.url().endsWith('/api/auth/sign-in/email') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click(); const response = await done; lastLogin = Date.now();
  expect(response.status()).toBe(200);
  await page.waitForURL(url => url.pathname !== (staff ? '/admin/login' : '/login'), { waitUntil: 'domcontentloaded' });
}

test('closed signup and super-admin-managed user profiles work through verification, password setup, disable and reset', async ({ page, request, browser }) => {
  const db = createDatabase(), suffix = randomBytes(6).toString('hex');
  const rootEmail = `managed-root-${suffix}@example.com`, email = `managed-user-${suffix}@example.com`, adminEmail = `managed-admin-${suffix}@example.com`;
  const temporary = 'Customer-temporary-123', personal = 'Customer-personal-456', replacement = 'Customer-replacement-789', rootPassword = 'Managed-root-password-123';
  const context = await browser.newContext(), userPage = await context.newPage();
  const adminContext = await browser.newContext(), adminPage = await adminContext.newPage();
  let workspaceId = '';
  try {
    for (const product of ['audit', 'visibility']) {
      await page.goto(`${origin}/${product}`); await expect(page.locator('a[href*="/register"]')).toHaveCount(0);
      await page.goto(`${origin}/${product}/pricing`); await expect(page.locator('a[href*="/register"]')).toHaveCount(0);
    }
    await page.goto(`${origin}/register?product=visibility&domain=example.com`);
    await expect(page).toHaveURL(/\/login\?product=visibility/); await expect(page).toHaveURL(/domain=example.com/);
    await expect(page.getByText('Need an account? Contact your super admin.')).toBeVisible();
    expect((await api(page, '/api/auth/sign-up/email', { name: 'Blocked', email, password: temporary })).status).toBe(403);
    expect(await db.user.count({ where: { email } })).toBe(0);
    expect((await api(page, '/api/v1/admin/users', { name: 'Blocked', email, temporaryPassword: temporary })).status).toBe(401);
    const root = await db.user.create({ data: { name: 'Managed root', email: rootEmail, emailVerified: true, platformRole: 'super_admin', platformAdmin: true } });
    const admin = await db.user.create({ data: { name: 'Managed admin', email: adminEmail, emailVerified: true, platformRole: 'admin', platformAdmin: true } });
    for (const actor of [root, admin]) await db.account.create({ data: { userId: actor.id, accountId: actor.id, providerId: 'credential', password: await hashPassword(rootPassword) } });
    await signIn(page, rootEmail, rootPassword, true); await expect(page).toHaveURL(`${origin}/admin`);await page.goto(`${origin}/admin/users`);
    const manager = page.getByRole('region', { name: 'User accounts', exact: true });
    await manager.getByLabel('User name', { exact: true }).fill('Managed customer'); await manager.getByLabel('User email', { exact: true }).fill(email);
    await manager.getByLabel('New user temporary password', { exact: true }).fill(temporary);
    await manager.getByLabel('Workspace name (optional)', { exact: true }).fill('Managed customer team'); await manager.getByLabel('Workspace plan', { exact: true }).selectOption('starter');
    await manager.getByRole('button', { name: 'Create user', exact: true }).click(); await expect(manager.getByRole('status')).toContainText('User created. Verification email sent.');
    const user = await db.user.findUniqueOrThrow({ where: { email } }); expect(user.createdById).toBe(root.id); expect(user.mustChangePassword).toBe(true); expect(user.emailVerified).toBe(false);
    workspaceId = (await db.workspaceMember.findFirstOrThrow({ where: { userId: user.id } })).workspaceId;
    expect((await db.subscription.findUniqueOrThrow({ where: { workspaceId } })).planCode).toBe('starter');
    for (const width of [390, 768, 1440]) { await page.setViewportSize({ width, height: 1000 }); await expectCompactSpacing(page); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); }
    await signIn(adminPage, adminEmail, rootPassword, true); await expect(adminPage).toHaveURL(`${origin}/admin`);
    await expect(adminPage.getByRole('heading', { name: 'User accounts', exact: true })).toHaveCount(0);
    expect((await api(adminPage, '/api/v1/admin/users', { name: 'Denied', email: `denied-${email}`, temporaryPassword: temporary })).status).toBe(403);
    expect((await api(adminPage, `/api/v1/admin/users/${user.id}/password`, { temporaryPassword: replacement })).status).toBe(403);
    await userPage.goto(await verification(request, email)); await userPage.getByRole('button', { name: 'Verify email', exact: true }).click(); await expect(userPage).toHaveURL(/\/login/);
    await signIn(userPage, email, temporary); await expect(userPage).toHaveURL(`${origin}/change-password`);
    expect((await api(userPage, '/api/v1/workspaces')).status).toBe(403);
    expect((await api(userPage, '/api/auth/update-user', { mustChangePassword: false, platformRole: 'super_admin' })).status).toBe(403);
    await userPage.getByLabel('Temporary password', { exact: true }).fill(temporary); await userPage.getByLabel('Your new password').fill(personal); await userPage.getByLabel('Confirm new password').fill(personal);
    await userPage.getByRole('button', { name: 'Save my password', exact: true }).click(); await expect(userPage.getByRole('status')).toContainText('Password saved');
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0); await expect(userPage.getByRole('link', { name: 'Sign in to your account', exact: true })).toHaveAttribute('href', '/login');
    await signIn(userPage, email, personal); await expect(userPage).toHaveURL(/\/app\/audit/);
    expect((await api(userPage, '/api/v1/workspaces')).body.some((workspace: { id: string }) => workspace.id === workspaceId)).toBe(true);
    const row = manager.locator('.staff-row').filter({ hasText: email });
    page.once('dialog', dialog => void dialog.accept()); await row.getByRole('button', { name: 'Disable user', exact: true }).click(); await expect(row).toContainText('Disabled user');
    expect((await api(userPage, '/api/v1/session')).status).toBe(401);
    await row.getByRole('button', { name: 'Enable user', exact: true }).click(); await expect(row.getByRole('button', { name: 'Disable user', exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Reset temporary password', exact: true }).click(); await manager.getByLabel('Replacement temporary password').fill(replacement); await manager.getByRole('button', { name: 'Save temporary password', exact: true }).click(); await expect(row).toContainText('Password setup required');
    await signIn(userPage, email, replacement); await expect(userPage).toHaveURL(`${origin}/change-password`);
  } finally {
    await context.close(); await adminContext.close();
    if (workspaceId) { await db.subscription.deleteMany({ where: { workspaceId } }); await db.workspace.deleteMany({ where: { id: workspaceId } }); }
    await db.user.deleteMany({ where: { email: { in: [rootEmail, email, adminEmail] } } }); await db.$disconnect();
  }
});
