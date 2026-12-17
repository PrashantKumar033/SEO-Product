import test from 'node:test';
import assert from 'node:assert/strict';
import { request, clearPendingSubmissions, RequestError, retryAfterSeconds } from '../../apps/web/src/lib/client.js';

function mock(t: any, implementation: typeof fetch) { const old = globalThis.fetch; globalThis.fetch = implementation; clearPendingSubmissions(); t.after(() => { globalThis.fetch = old; clearPendingSubmissions(); }); }
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

test('local HTTP clients without subtle crypto still use SHA-256 signatures and secure UUIDs',async t=>{
  const original=globalThis.crypto,descriptor=Object.getOwnPropertyDescriptor(globalThis,'crypto');
  Object.defineProperty(globalThis,'crypto',{configurable:true,value:{getRandomValues:original.getRandomValues.bind(original)}});
  t.after(()=>{if(descriptor)Object.defineProperty(globalThis,'crypto',descriptor);});
  const bodies:any[]=[];let fail=true;
  mock(t,(async(url:any,options:any)=>{if(url==='/api/v1/csrf')return json({token:'fixture'});bodies.push(JSON.parse(options.body));if(fail){fail=false;throw Error('Lost');}return json({id:'recovered'});}) as typeof fetch);
  await assert.rejects(request('/api/v1/projects/http-local/tools/runs',{kind:'content',html:'private source'}));
  await request('/api/v1/projects/http-local/tools/runs',{html:'private source',kind:'content'});
  assert.match(bodies[0].idempotencyKey,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);assert.equal(bodies[0].idempotencyKey,bodies[1].idempotencyKey);
});
test('client requests bound stalled reads and CSRF setup, and distinguish caller cancellation', async t => {
  const signals: AbortSignal[] = [];
  mock(t, (async (_url: any, options: any) => new Promise((_resolve, reject) => {
    signals.push(options.signal); options.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
  })) as typeof fetch);
  await assert.rejects(request('/api/v1/catalog/projects', undefined, undefined, { timeoutMs: 15 }), (error: any) => error instanceof RequestError && error.code === 'REQUEST_TIMEOUT');
  await assert.rejects(request('/api/auth/update-user', { name: 'Fixture' }, undefined, { timeoutMs: 15 }), (error: any) => error.code === 'REQUEST_TIMEOUT');
  const caller = new AbortController(), pending = request('/api/v1/catalog/projects', undefined, undefined, { signal: caller.signal, timeoutMs: 1000 }); caller.abort();
  await assert.rejects(pending, (error: any) => error.name === 'AbortError'); assert(signals.every(signal => signal.aborted));
});
test('ambiguous submission retry reuses its ID, successful acknowledgement allows the next intentional scan', async t => {
  const bodies: any[] = []; let fail = true;
  mock(t, (async (url: any, options: any) => {
    if (url === '/api/v1/csrf') return json({ token: 'fixture-csrf' });
    bodies.push(JSON.parse(options.body));
    if (fail) { fail = false; throw new TypeError('network interrupted'); }
    return json({ id: 'saved-run', status: 'completed' });
  }) as typeof fetch);
  const payload = { product: 'audit', consent: true, pages: 1 };
  await assert.rejects(request('/api/v1/projects/fixture/runs', payload), (error: any) => error.code === 'NETWORK_UNAVAILABLE');
  await request('/api/v1/projects/fixture/runs', { pages: 1, consent: true, product: 'audit' });
  assert.equal(bodies[0].idempotencyKey, bodies[1].idempotencyKey);
  await request('/api/v1/projects/fixture/runs', payload);
  assert.notEqual(bodies[1].idempotencyKey, bodies[2].idempotencyKey);
});
test('429 exposes Retry-After and never automatically retries a mutation; definitive Google failure clears the pending ID', async t => {
  let calls = 0;
  mock(t, (async () => { calls++; return json({ error: 'limited' }, 429, { 'retry-after': '12' }); }) as typeof fetch);
  await assert.rejects(request('/api/v1/catalog/projects'), (error: any) => error.status === 429 && error.retryAfterSeconds === 12 && error.message.includes('12 seconds'));
  assert.equal(calls, 1);
  assert.equal(retryAfterSeconds('Tue, 15 Dec 2026 00:00:12 GMT', Date.parse('2026-12-15T00:00:00Z')), 12);
  assert.equal(retryAfterSeconds('bad'), null);
  const keys: string[] = [];
  globalThis.fetch = (async (url: any, options: any) => {
    if (url === '/api/v1/csrf') return json({ token: 'fixture' });
    keys.push(JSON.parse(options.body).idempotencyKey);
    return keys.length === 1 ? json({ error: 'credit released', code: 'GSC_CHECK_FAILED' }, 429, { 'retry-after': '60' }) : json({ id: 'report' });
  }) as typeof fetch;
  await assert.rejects(request('/api/v1/projects/fixture/search-console/sitemaps', {}));
  await request('/api/v1/projects/fixture/search-console/sitemaps', {});
  assert.notEqual(keys[0], keys[1]);
});
test('protected 401 announces expiry, sign-in failure remains inline, and pending storage contains only hashes and request IDs', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window'); const events = new EventTarget(), values = new Map<string, string>();
  const browser = Object.assign(events, { sessionStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: browser });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'window', previous); else delete (globalThis as any).window; });
  let expired = 0; events.addEventListener('expert-session-expired', () => expired++);
  mock(t, (async (url: any) => url === '/api/v1/csrf' ? json({ token: 'fixture' }) : json({ error: 'Sign in' }, 401)) as typeof fetch);
  await assert.rejects(request('/api/auth/sign-in/email', { email: 'fixture@example.com', password: 'private-test-password' })); assert.equal(expired, 0);
  await assert.rejects(request('/api/v1/session')); assert.equal(expired, 1);
  globalThis.fetch = (async (url: any) => { if (url === '/api/v1/csrf') return json({ token: 'fixture' }); throw new TypeError('offline'); }) as typeof fetch;
  await assert.rejects(request('/api/v1/projects/fixture/tools/runs', { kind: 'content', html: 'PRIVATE-HTML-FIXTURE', keywords: ['PRIVATE-KEYWORD'] }));
  const stored = [...values.values()].join(''); assert(stored.includes('signature')); assert(!stored.includes('PRIVATE-')); assert(!stored.includes('password')); assert(!stored.includes('fixture/tools'));
  await assert.rejects(request('https://example.com/api', {}), (error: any) => error.code === 'INVALID_PATH');
});
