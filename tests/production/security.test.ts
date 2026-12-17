import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordHash } from '../../src/security.mjs';
import { verifyCompatiblePassword } from '../../apps/api/src/auth.js';
import { originAllowed } from '../../apps/api/src/security.js';
import { domainSchema, environment } from '../../packages/contracts/src/index.js';
import { summarize } from '../../packages/visibility-engine/src/index.js';
import { parseHtml } from '../../packages/crawler-engine/src/index.js';
import { verificationPreview } from '../../apps/api/src/verification.js';
test('verification previews retain only safe sign-in context and never redirect outside the product', () => {
  const origin = 'https://audit.itsoftexpert.com';
  const link = new URL('/api/auth/verify-email', origin); link.searchParams.set('token', 'fixture'); link.searchParams.set('callbackURL', `${origin}/login?product=visibility&domain=example.com`);
  const preview = verificationPreview(link.href, origin); assert.equal(preview.pathname, '/verify'); assert.equal(preview.searchParams.get('product'), 'visibility'); assert.equal(preview.searchParams.get('domain'), 'example.com');
  link.searchParams.set('callbackURL', 'https://evil.example/login'); const denied = verificationPreview(link.href, origin); assert.equal(denied.origin, origin); assert.equal(denied.pathname, '/verify'); assert.equal(denied.searchParams.has('callbackURL'), false); assert.equal(denied.searchParams.has('domain'), false);
  link.searchParams.set('callbackURL', `${origin}/admin/login`); assert.equal(verificationPreview(link.href, origin).searchParams.get('staff'), 'true');
  link.searchParams.set('callbackURL', 'https://evil.example/admin/login'); assert.equal(verificationPreview(link.href, origin).searchParams.has('staff'), false);
});
test('origin regression preserves legitimate browser metadata and rejects cross-site forgery', () => {
  const origin = 'https://audit.itsoftexpert.com';
  for (const [value, site] of [[origin, undefined], [origin, 'same-origin'], ['null', 'same-origin'], [undefined, 'same-origin']]) assert.equal(originAllowed(value, site, origin), true);
  for (const [value, site] of [['https://evil.example', 'same-origin'], [origin, 'cross-site'], ['null', 'same-site'], [undefined, undefined], ['https://visibility.itsoftexpert.com', 'same-site']]) assert.equal(originAllowed(value, site, origin), false);
});
test('legacy passwords remain verifiable without copying plaintext or weakening new hashing', async () => {
  const hash = `legacy-scrypt$${passwordHash('long-password-123')}`;
  assert(await verifyCompatiblePassword({ hash, password: 'long-password-123' })); assert.equal(await verifyCompatiblePassword({ hash, password: 'wrong' }), false); assert.equal(await verifyCompatiblePassword({ hash: 'legacy-scrypt$bad', password: 'whatever' }), false);
});
test('contracts reject unsafe URL inputs and insecure production configuration', () => {
  for (const url of ['http://127.0.0.1', 'https://localhost', 'file:///etc/passwd', 'https://user:password@example.com', 'https://example.internal', 'https://example.com:5432']) assert.equal(domainSchema.safeParse(url).success, false);
  assert.equal(domainSchema.parse('https://EXAMPLE.com/path'), 'example.com');
  assert.equal(environment.safeParse({ NODE_ENV: 'production' }).success, false);
});
test('HTML parser and discovery denominator use observed evidence only', () => {
  const page = parseHtml('<html lang="en"><title>A title</title><h1>Heading</h1><img src="a"><script type="application/ld+json">invalid</script></html>', 'https://example.com');
  assert.equal(page.title, 'A title'); assert.equal(page.missingAlt, 1); assert.equal(page.schemaInvalid, 1);
  const result = summarize([{ status: 'completed', kind: 'discovery', prompt: 'Find agencies', provider: 'gemini', text: 'Example', citations: ['https://example.com/'] }, { status: 'failed', kind: 'discovery', prompt: 'Find agencies', provider: 'gemini', citations: [] }, { status: 'completed', kind: 'branded', prompt: 'Example?', provider: 'gemini', text: 'Example', citations: [] }], 'Example', 'example.com', []);
  assert.equal(result.discovery, 1); assert.equal(result.brands[0]?.visibility, 100); assert.equal(result.failed, 1);
});
