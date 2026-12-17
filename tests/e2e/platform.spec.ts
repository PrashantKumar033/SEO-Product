import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { hashPassword } from 'better-auth/crypto';
import { createAuth } from '../../apps/api/src/auth.js';
import { environment } from '../../packages/contracts/src/index.js';
import { createDatabase } from '../../packages/database/src/index.js';
import { expectCompactSpacing } from './ui-helpers';
const auditOrigin = process.env.AUDIT_ORIGIN!, visibilityOrigin = process.env.VISIBILITY_ORIGIN!;
// Existing-account fixtures are inserted in the disposable QA database, never through public signup.
async function provisionFixture(page: Page, email: string, name: string, password: string, domain = '') {
  const db = createDatabase();
  try {
    const user = await db.user.create({ data: { name, email, emailVerified: false } });
    await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: 'credential', password: await hashPassword(password) } });
    const env = environment.parse(process.env);
    await createAuth(db, env, auditOrigin).api.sendVerificationEmail({ body: { email, callbackURL: `${auditOrigin}/login?product=audit${domain ? `&domain=${encodeURIComponent(domain)}` : ''}` } });
  } finally { await db.$disconnect(); }
}

async function mail(request: APIRequestContext, email: string, subject: string) {
  for (let i = 0; i < 80; i++) {
    const search = await (await request.get(`http://127.0.0.1:58025/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    const hit = search.messages?.find((m: { Subject: string }) => m.Subject === subject);
    if (hit) { const message = await (await request.get(`http://127.0.0.1:58025/api/v1/message/${hit.ID}`)).json(); const url = String(message.Text).match(/https?:\/\/[^\s<>]+/); if (url) return url[0]; }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Expected test email was not delivered to Mailpit');
}
async function api<T = unknown>(page: Page, path: string, body?: unknown, method?: string): Promise<{ status: number; body: T }> {
  return page.evaluate(async ({ path, body, method }) => {
    const headers: Record<string, string> = {};
    if (body !== undefined) { const csrf = await (await fetch('/api/v1/csrf')).json(); headers['x-csrf-token'] = csrf.token; headers['content-type'] = 'application/json'; }
    const response = await fetch(path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  }, { path, body, method }) as Promise<{ status: number; body: T }>;
}
test('public products: all six widths, distinct themes, accessible navigation and no overflow', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); mkdirSync('screenshots/rc', { recursive: true });
  for (const product of ['audit', 'visibility']) for (const width of [360, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 }); await page.goto(`${product === 'audit' ? auditOrigin : visibilityOrigin}/${product}`); await expect(page.locator('h1')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true); await expectCompactSpacing(page);
    expect(await page.locator('[data-product]').getAttribute('data-product')).toBe(product);
    if ([390, 1440].includes(width)) await page.screenshot({ path: `screenshots/rc/${product}-${width}.png`, fullPage: true, animations: 'disabled' });
  }
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(`${auditOrigin}/audit`); await page.getByRole('button', { name: 'Open navigation' }).click(); await page.getByRole('link', { name: 'Switch to ExpertVisibility AI' }).click(); await expect(page).toHaveURL(`${visibilityOrigin}/visibility`);
  expect(errors).toEqual([]);
});
test('verification previews and link checks are harmless; only an explicit CSRF-protected confirmation verifies', async ({ page, request }) => {
  const email = `preview-${randomBytes(6).toString('hex')}@example.com`;
  await page.goto(`${auditOrigin}/audit`);
  await provisionFixture(page, email, 'Preview fixture', 'Preview-password-123', 'example.com');
  const link = new URL(await mail(request, email, 'Verify your email'));
  expect(link.pathname).toBe('/verify');
  const token = link.searchParams.get('token')!;
  const database = createDatabase();
  try {
    const raw = new URL('/api/auth/verify-email', auditOrigin); raw.searchParams.set('token', token); raw.searchParams.set('callbackURL', `${auditOrigin}/login?product=audit&domain=example.com`);
    for (const method of ['GET', 'HEAD']) {
      const response = await request.fetch(`http://127.0.0.1:3111${raw.pathname}${raw.search}`, { method, headers: { host: new URL(auditOrigin).host }, maxRedirects: 0 });
      expect(response.status()).toBe(303); expect(new URL(response.headers().location).pathname).toBe('/verify');
      const preview = await request.fetch(`http://127.0.0.1:3111${link.pathname}${link.search}`, { method, headers: { host: new URL(auditOrigin).host }, maxRedirects: 0 }); expect(preview.status()).toBe(200);
    }
    await page.goto(link.href); await expect(page.getByRole('button', { name: 'Verify email', exact: true })).toBeVisible();
    expect((await database.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBe(false);
    const denied = await page.evaluate(async token => (await fetch('/api/v1/account/verify-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) })).status, token); expect(denied).toBe(403);
    expect((await database.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBe(false);
    await page.goto(`${auditOrigin}/login?product=audit&domain=example.com`); await page.getByLabel('Email address').fill(email); await page.getByRole('button', { name: 'Resend verification email', exact: true }).click(); await expect(page.getByRole('status')).toContainText('new verification email');
    const replacement = new URL(await mail(request, email, 'Verify your email'));
    expect(replacement.searchParams.get('token')).not.toBe(token);
    expect((await api(page, '/api/v1/account/verify-email', { token })).status).toBe(400);
    await page.goto(replacement.href); await page.getByRole('button', { name: 'Verify email', exact: true }).click(); await expect(page).toHaveURL(`${auditOrigin}/login?product=audit&domain=example.com`);
    expect((await database.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBe(true);
    expect((await api(page, '/api/v1/account/verify-email', { token: replacement.searchParams.get('token') })).status).toBe(400);
  } finally { await database.$disconnect(); }
});
test('audit dashboards show the latest queued run and expose partial provider results with sample scope', async ({ page, request }) => {
  const email = `results-${randomBytes(6).toString('hex')}@example.com`;
  await page.goto(`${auditOrigin}/audit`);
  await provisionFixture(page, email, 'Results fixture', 'Results-password-123');
  await page.goto(await mail(request, email, 'Verify your email')); await page.getByRole('button', { name: 'Verify email', exact: true }).click(); await expect(page).toHaveURL(/\/login/);
  expect((await api(page, '/api/auth/sign-in/email', { email, password: 'Results-password-123' })).status).toBe(200);
  const workspace = await api<{ id: string }>(page, '/api/v1/workspaces', { name: 'Results team' });
  const project = await api<{ id: string }>(page, '/api/v1/projects', { workspaceId: workspace.body.id, domain: 'example.com', brand: 'Example' });
  const database = createDatabase(), base = `${auditOrigin}/app/audit/projects/${project.body.id}`;
  try {
    await database.auditRun.create({ data: { workspaceId: workspace.body.id, projectId: project.body.id, status: 'completed', input: {}, result: { score: 75, pages: [], issues: [] }, createdAt: new Date(Date.now() - 60000) } });
    const pending = await database.auditRun.create({ data: { workspaceId: workspace.body.id, projectId: project.body.id, status: 'queued', input: {} } });
    await page.goto(`${base}/overview`); await expect(page.getByTestId('audit-run-summary')).toContainText('Waiting to start'); await expect(page.locator('.metric-grid article').first()).toContainText('Not measured');
    const result = { score: 90, scoringVersion: 'html-v2', scoreMethod: 'Observed HTML sample only; PageSpeed and AI are separate.', checks: 10, passed: 9, pages: [{ url: 'https://example.com/', title: 'Fixture', status: 200, words: 100 }], issues: [{ code: 'hsts', severity: 'low', url: 'https://example.com/', detail: 'Measured header fixture', fix: 'Review policy' }, { code: 'heading-review', severity: 'info', url: 'https://example.com/', detail: 'Heading review fixture', fix: 'Review heading structure' }], errors: [{ url: 'https://example.com/private', reason: 'Robots policy disallows content' }], coverage: { requestedPages: 5, collectedPages: 1, attemptedUrls: 2, remainingUrls: 10, stopReason: 'attempt_limit' }, modules: { crawl: { status: 'partial', note: '1 page collected; other pages remain unvisited.' }, performance: { status: 'failed', note: '0/2 selected strategies returned complete scores.' }, ai: { status: 'failed', note: 'AI provider temporarily unavailable. Rule-based recommendations remain available.' } }, performance: { mobile: { source: 'pagespeed', code: 'HTTP_429', error: 'PageSpeed quota or rate limit reached.' }, desktop: { source: 'pagespeed', code: 'HTTP_403', error: 'PageSpeed access denied.' } }, aiExplanation: null };
    await database.auditRun.update({ where: { id: pending.id }, data: { status: 'partial', result } });
    await expect(page.getByTestId('audit-run-summary')).toContainText('1 scored findings and 1 advisory reviews'); await expect(page.getByTestId('audit-run-summary')).toContainText('1/5 requested unique pages'); await expect(page.getByTestId('audit-run-summary')).toContainText('Robots policy disallows content');
    for (const section of ['overview', 'website-audit', 'performance', 'ai-recommendations', 'reports']) {
      await page.goto(`${base}/${section}`); await expect(page.getByTestId('audit-run-summary')).toContainText('AI provider temporarily unavailable');
      for (const width of [360, 1440]) { await page.setViewportSize({ width, height: 1000 }); await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await expectCompactSpacing(page); }
      if (section === 'performance') { await page.locator('.performance-card').first().getByText('Technical details', { exact: true }).click(); await page.locator('.performance-card').last().getByText('Technical details', { exact: true }).click(); await expect(page.getByText('Code: HTTP_429')).toBeVisible(); await expect(page.getByText('PageSpeed access denied.')).toBeVisible(); }
    }
    const csv = await page.evaluate(async path => (await fetch(path)).text(), `/api/v1/projects/${project.body.id}/reports/${pending.id}?product=audit&format=csv`); expect(csv).toContain('HTTP_429'); expect(csv).toContain('AI provider temporarily unavailable'); expect(csv).toContain('html-v2');
    await page.getByRole('button', { name: /^Open report from/ }).last().click(); await expect(page.getByTestId('audit-run-summary')).toContainText('earlier basic checks');
    await page.goto(`${base}/website-audit`);
    await page.getByRole('button', { name: /^Suggestions/ }).click();
    await expect(page.getByText('Make the main heading easy to identify', { exact: true })).toBeVisible();
    await expect(page.getByText('Keep visitors on a secure connection', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: /^All \(/ }).click();
    await page.getByRole('searchbox', { name: 'Find an issue or page' }).fill('secure');
    await page.getByText('Keep visitors on a secure connection', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'What to do', exact: true })).toBeVisible();
    let savedTracking: any;
    await page.route('**/api/v1/providers', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ visibility: ['gemini'], recommendations: true, performance: true }) }));
    await page.route(`**/api/v1/projects/${project.body.id}/tracking`, async route => { savedTracking = route.request().postDataJSON(); await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
    await page.goto(`${auditOrigin}/app/visibility/projects/${project.body.id}/prompt-tracker`);
    await page.getByLabel('Customer question 1', { exact: true }).fill('Which companies help improve a small business website?');
    await page.getByRole('button', { name: 'Add a competitor', exact: true }).click();
    await page.getByLabel('Competitor brand 1', { exact: true }).fill('Other brand'); await page.getByLabel('Competitor domain 1', { exact: true }).fill('other.example.com');
    await page.getByRole('button', { name: 'Save questions & competitors', exact: true }).click(); await expect(page.getByRole('status')).toContainText('questions and competitors have been saved');
    expect(savedTracking.prompts[0]).toEqual({ kind: 'discovery', text: 'Which companies help improve a small business website?' }); expect(savedTracking.competitors[0]).toEqual({ brand: 'Other brand', domain: 'other.example.com' }); expect(savedTracking.providers).toEqual(['gemini']);
    await expectCompactSpacing(page);
    await page.unroute('**/api/v1/providers');
    await page.route('**/api/v1/providers', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ visibility: [], recommendations: true, performance: false }) }));
    const zeroSetup = (await api<any>(page, `/api/v1/projects/${project.body.id}?product=visibility`)).body;
    zeroSetup.quota.limit = 0; zeroSetup.runs = []; zeroSetup.tracking.prompts = [];
    await page.route(url => url.pathname === `/api/v1/projects/${project.body.id}` && url.searchParams.get('product') === 'visibility', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(zeroSetup) }));
    await page.goto(`${auditOrigin}/app/visibility/projects/${project.body.id}/overview`);
    await expect(page.getByText('AI visibility setup is not complete.', { exact: false })).toBeVisible();
    await expect(page.getByText('Your monthly allowance has been used.', { exact: false })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Start scan', exact: true })).toBeDisabled();
  } finally { await database.$disconnect(); }
});
test('real browser onboarding, host-specific SSO, teams, CSRF, account settings and password reset', async ({ page, request, browser }) => {
  const email = `browser-${randomBytes(6).toString('hex')}@example.com`, password = 'Browser-password-123';
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${auditOrigin}/audit`); await page.getByLabel('Website domain').fill('itsoftexpert.com'); await page.getByRole('button', { name: 'Analyze website' }).click();
  const escalation = await api<{ user?: { platformAdmin?: boolean } }>(page, '/api/auth/sign-up/email', { email: `escalation-${randomBytes(6).toString('hex')}@example.com`, name: 'Escalation fixture', password, platformAdmin: true, platformRole: 'super_admin', accountDisabled: true, mustChangePassword: true }); expect(escalation.status).toBe(403);
  await expect(page).toHaveURL(/\/login/); await expect(page.getByRole('link', { name: 'Create an account', exact: true })).toHaveCount(0);
  await provisionFixture(page, email, 'Browser Owner', password, 'itsoftexpert.com');
  const verificationUrl = await mail(request, email, 'Verify your email'); await page.goto(verificationUrl); await expect(page.getByRole('heading', { name: 'Verify your email.' })).toBeVisible(); await page.getByRole('button', { name: 'Verify email', exact: true }).click(); await expect(page).toHaveURL(/\/login/);
  expect((await api(page, '/api/v1/account/verify-email', { token: new URL(verificationUrl).searchParams.get('token') })).status).toBe(400);
  await page.getByLabel('Email address').fill(email); await page.getByLabel('Password', { exact: true }).fill(password); await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page).toHaveURL(/\/app\/audit/);
  await page.getByLabel('Workspace name').fill('Browser workspace'); await page.getByRole('button', { name: 'Create workspace', exact: true }).click(); await page.getByLabel('Brand name', { exact: true }).fill('iTSoftExpert'); await page.getByRole('button', { name: 'Add website', exact: true }).click(); await expect(page).toHaveURL(/\/projects\//);
  await expect(page.getByText('Not measured', { exact: true })).toBeVisible(); const original = page.url(), projectId = original.split('/projects/')[1]!.split('/')[0]!;
  const user = await api<{ platformAdmin: boolean }>(page, '/api/v1/session'); expect(user.body.platformAdmin).toBe(false);
  const projects = await api<{ id: string; workspaceId: string }[]>(page, '/api/v1/projects'); expect(projects.body).toHaveLength(1); const workspaceId = projects.body[0]!.workspaceId;
  const identity = await api<{ id: string }>(page, '/api/v1/session'); expect((await api(page, `/api/v1/workspaces/${workspaceId}/members/${identity.body.id}`, { role: 'viewer' }, 'PATCH')).status).toBe(409);
  const sourceSession = (await page.context().cookies()).find(c => c.name === 'expert.session_token')?.value;
  const prepared = await api<{ token: string; action: string }>(page, '/api/v1/switch/prepare', { product: 'visibility', projectId }); expect(prepared.status).toBe(201);
  await page.getByRole('button', { name: 'Open ExpertVisibility AI', exact: true }).click(); await expect(page).toHaveURL(original.replace(auditOrigin, visibilityOrigin).replace('/app/audit/', '/app/visibility/')); await page.reload(); await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  const cookies = await page.context().cookies(); const destinationSession = cookies.find(c => c.name === 'expert.session_token' && c.domain === 'visibility.expert.test'); expect(destinationSession?.httpOnly).toBe(true); expect(destinationSession?.value).not.toBe(sourceSession); expect(destinationSession?.domain).toBe('visibility.expert.test');
  const badAudience = await request.post('http://127.0.0.1:3111/api/v1/switch/consume', { headers: { host: 'audit.expert.test:3111', origin: auditOrigin, 'sec-fetch-site': 'same-site' }, form: { token: prepared.body.token }, maxRedirects: 0 }); expect(badAudience.status()).toBe(403);
  const transferHeaders = { host: 'visibility.expert.test:3111', origin: auditOrigin, 'sec-fetch-site': 'same-site' };
  const transfer = await request.post('http://127.0.0.1:3111/api/v1/switch/consume', { headers: transferHeaders, form: { token: prepared.body.token }, maxRedirects: 0 }); expect(transfer.status()).toBe(303);
  expect((await request.post('http://127.0.0.1:3111/api/v1/switch/consume', { headers: transferHeaders, form: { token: prepared.body.token }, maxRedirects: 0 })).status()).toBe(403);
  expect((await api<{ id: string }[]>(page, '/api/v1/projects')).body).toHaveLength(1);
  await page.getByRole('button', { name: 'Open ExpertAudit AI', exact: true }).click(); await expect(page).toHaveURL(original);
  for (const product of ['audit', 'visibility']) {
    if (product === 'visibility') { await page.getByRole('button', { name: 'Open ExpertVisibility AI', exact: true }).click(); await expect(page).toHaveURL(/\/app\/visibility\//); }
    for (const width of [360, 390, 768, 1024, 1440, 1920]) { await page.setViewportSize({ width, height: 1000 }); await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible(); await expect(page.locator('.dashboard-content')).toHaveAttribute('aria-busy', 'false'); await expectCompactSpacing(page); await expect(page.locator('.dashboard-content .eyebrow')).toHaveText('itsoftexpert.com'); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); if ([390, 1440].includes(width)) await page.screenshot({ path: `screenshots/rc/${product}-dashboard-${width}.png`, fullPage: true, animations: 'disabled' }); }
  }
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.getByRole('button', { name: 'Open ExpertAudit AI', exact: true }).click(); await expect(page).toHaveURL(original);
  const database = createDatabase(); let reportId = '', reportDate = '';
  try { const fixture = await database.auditRun.create({ data: { workspaceId, projectId, status: 'completed', input: { fixture: true }, result: { score: 75, pages: [], errors: [], issues: [{ severity: 'medium', code: 'description', url: 'https://itsoftexpert.com/', detail: 'Synthetic QA fixture: missing description', fix: 'Write an accurate description.' }], scoreMethod: 'Synthetic QA fixture, not a live customer measurement.' }, finishedAt: new Date() } }); reportId = fixture.id; reportDate = fixture.createdAt.toISOString(); }
  finally { await database.$disconnect(); }
  const exported = await api<{ result: { scoreMethod: string } }>(page, `/api/v1/projects/${projectId}/reports/${reportId}?product=audit`); expect(exported.status).toBe(200); expect(exported.body.result.scoreMethod).toContain('Synthetic QA fixture');
  const csv = await page.evaluate(async path => (await fetch(path)).text(), `/api/v1/projects/${projectId}/reports/${reportId}?product=audit&format=csv`); expect(csv).toContain(reportDate); expect(csv).toContain('Synthetic QA fixture');
  const documentation = await api<{ paths: Record<string, { post?: { requestBody?: unknown } }> }>(page, '/api/docs-json'); expect(documentation.status).toBe(200); expect(documentation.body.paths['/api/v1/projects']?.post?.requestBody).toBeTruthy();
  for (const section of ['reports', 'settings', 'monitoring']) for (const width of [360, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 }); await page.goto(original.replace('/overview', `/${section}`)); await expect(page.locator('.dashboard-content h1')).toBeVisible(); await expect(page.locator('.dashboard-content')).toHaveAttribute('aria-busy', 'false'); await expectCompactSpacing(page); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto(original); await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  const csrf = await api<{ token: string }>(page, '/api/v1/csrf');
  const cookieHeader = (await page.context().cookies(auditOrigin)).map(c => `${c.name}=${c.value}`).join('; ');
  const forged = await request.post('http://127.0.0.1:3111/api/v1/workspaces', { headers: { host: 'audit.expert.test:3111', origin: 'https://evil.example', cookie: cookieHeader, 'x-csrf-token': csrf.body.token }, data: { name: 'Forged' } }); expect(forged.status()).toBe(403);
  const noCsrf = await page.evaluate(async () => (await fetch('/api/v1/workspaces', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Missing CSRF' }) })).status); expect(noCsrf).toBe(403);
  const inviteEmail = `viewer-${randomBytes(6).toString('hex')}@example.com`;
  expect((await api(page, `/api/v1/workspaces/${workspaceId}/invitations`, { email: inviteEmail, role: 'viewer' })).status).toBe(400);
  await provisionFixture(page, inviteEmail, 'Viewer', password);
  expect((await api(page, `/api/v1/workspaces/${workspaceId}/invitations`, { email: inviteEmail, role: 'viewer' })).status).toBe(201);
  const invite = new URL(await mail(request, inviteEmail, 'Your workspace invitation'));
  const viewerContext = await browser.newContext(); const viewer = await viewerContext.newPage();
  await viewer.goto(await mail(request, inviteEmail, 'Verify your email')); await viewer.getByRole('button', { name: 'Verify email', exact: true }).click(); await expect(viewer).toHaveURL(/\/login/); await viewer.getByLabel('Email address').fill(inviteEmail); await viewer.getByLabel('Password', { exact: true }).fill(password); await viewer.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(viewer).toHaveURL(/\/app\//);
  expect((await api(viewer, `/api/v1/projects/${projectId}?product=audit`)).status).toBe(403); await viewer.goto(`${auditOrigin}/invite/accept?token=${encodeURIComponent(invite.searchParams.get('token')!)}`); await viewer.getByRole('button', { name: 'Accept invitation', exact: true }).click(); await expect(viewer).toHaveURL(/\/app\/audit\?workspace=/); expect((await api(viewer, `/api/v1/projects/${projectId}/runs`, { product: 'audit', consent: true })).status).toBe(403); expect((await api(viewer, '/api/v1/admin')).status).toBe(403); await viewerContext.close();
  await page.goto(`${auditOrigin}/account`); await page.getByLabel('Full name').fill('Updated Owner'); await page.getByRole('button', { name: 'Save profile' }).click(); await expect(page.getByRole('status')).toContainText('Account updated');
  const activeSessions = await api<{ id: string; current: boolean }[]>(page, '/api/v1/account/sessions'); const another = activeSessions.body.find(s => !s.current); if (another) { expect((await api(page, `/api/v1/account/sessions/${another.id}`, {}, 'DELETE')).status).toBe(200); expect((await api<{ id: string }[]>(page, '/api/v1/account/sessions')).body.some(s => s.id === another.id)).toBe(false); }
  await page.getByLabel('Current password').fill(password); await page.getByLabel('New password').fill('Profile-password-789'); await page.getByRole('button', { name: 'Change password', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Password updated');
  await page.goto(`${auditOrigin}/forgot`); await page.getByLabel('Email address').fill(email); await page.getByRole('button', { name: 'Send reset link' }).click(); await expect(page.getByRole('status')).toContainText('If an account exists'); await page.goto(await mail(request, email, 'Reset your password')); const resetToken = new URL(page.url()).searchParams.get('token'); await page.getByLabel('Password', { exact: true }).fill('Changed-password-456'); await page.getByRole('button', { name: 'Save new password' }).click(); await expect(page.getByRole('status')).toContainText('previous sessions have been revoked'); expect((await api(page, '/api/v1/session')).status).toBe(401);
  expect((await api(page, '/api/auth/reset-password', { token: resetToken, newPassword: 'Replay-password-456' })).status).toBe(400);
  await page.goto(`${auditOrigin}/login`); await page.getByLabel('Email address').fill(email); await page.getByLabel('Password', { exact: true }).fill('Changed-password-456'); await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page).toHaveURL(/\/app\/audit/); expect((await api(page, '/api/v1/session')).status).toBe(200);
  const provision = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/provision-admin.ts', email], { env: process.env, encoding: 'utf8', windowsHide: true }); expect(provision.status).toBe(0); expect((await api(page, '/api/v1/session')).status).toBe(401);
  await page.goto(`${auditOrigin}/login`); await page.getByLabel('Email address').fill(email); await page.getByLabel('Password', { exact: true }).fill('Changed-password-456'); await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page).toHaveURL(`${auditOrigin}/admin`); await page.goto(`${auditOrigin}/admin`); await expect(page.getByRole('heading', { name: 'Operations at a glance.' })).toBeVisible(); await expect(page.getByRole('heading', { name: 'Workspaces & plans' })).toBeVisible();
  expect(errors).toEqual([]);
});
