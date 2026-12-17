import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/seo.mjs';
import { summarizeAudit } from '../src/audit-result.mjs';
import { pageSpeed, providerFailure } from '../src/providers.mjs';
const page = { url: 'https://example.com/', title: 'Example', description: 'A summary', headings: [['h1', 'Example']], missingAlt: 0, viewport: true, lang: 'en', schemaInvalid: 0, canonical: 'https://example.com/', robots: '', links: [], securityHeaders: { 'strict-transport-security': true, 'x-content-type-options': true } };
test('duplicate metadata and observed broken links affect the weighted score; unvisited links are not declared broken', () => {
 const clean = analyze({ pages: [page], errors: [] }); assert.equal(clean.score, 100);
 const duplicate = analyze({ pages: [{ ...page, links: ['https://example.com/missing', 'https://example.com/unvisited'] }, { ...page, url: 'https://example.com/second' }], errors: [{ url: 'https://example.com/missing', status: 404 }] });
 assert(duplicate.score < 100); assert.equal(duplicate.issues.filter(i => i.code === 'duplicate-title').length, 2); assert.equal(duplicate.issues.filter(i => i.code === 'duplicate-description').length, 2); assert.equal(duplicate.issues.filter(i => i.code === 'broken-link').length, 1); assert(!duplicate.issues.some(i => i.detail.includes('unvisited'))); assert.equal(duplicate.scoringVersion, 'html-v2');
});
test('heading and metadata length advisories are observable reviews, not invented ranking penalties', () => {
 const result = analyze({ pages: [{ ...page, title: 'A'.repeat(90), description: 'B'.repeat(190), headings: [['h1', 'One'], ['h1', 'Two']], schema: 0 }], errors: [] });
 assert.equal(result.score, 100); for (const code of ['heading-review', 'title-length-review', 'description-length-review', 'structured-data-review']) assert.equal(result.issues.find(i => i.code === code)?.severity, 'info');
 const empty = analyze({ pages: [{ ...page, title: '  ', description: '\n' }], errors: [] }); assert(empty.issues.some(i => i.code === 'title')); assert(empty.issues.some(i => i.code === 'description'));
});
test('response header findings use collected evidence and do not infer headers that were never measured', () => {
 const missing = analyze({ pages: [{ ...page, securityHeaders: { 'strict-transport-security': false, 'x-content-type-options': false } }], errors: [] }); assert(missing.score < 100); assert.equal(missing.issues.filter(i => ['hsts', 'nosniff'].includes(i.code)).length, 2);
 assert.equal(analyze({ pages: [{ ...page, securityHeaders: undefined }], errors: [] }).score, 100); assert.equal(analyze({ pages: [], errors: [] }).score, null);
});
test('a completed bounded sample is distinct from crawl failure, unavailable AI and unmeasured performance', () => {
 const result = analyze({ pages: [page], errors: [], truncated: true, coverage: { stopReason: 'page_limit' } });
 assert.equal(summarizeAudit(result, { pages: 1, ai: false, performance: false }).status, 'completed');
 result.issues = [{ severity: 'low', code: 'fixture' }]; result.aiExplanation = null;
 assert.equal(summarizeAudit(result, { pages: 1, ai: true, performance: false }).status, 'partial'); assert.equal(result.modules.ai.status, 'failed');
 result.performance = { mobile: { scores: { performance: 90 } }, desktop: { error: 'Unavailable' } };
 assert.equal(summarizeAudit(result, { pages: 1, ai: false, performance: true }).status, 'partial'); assert.equal(result.modules.performance.status, 'failed');
 result.coverage.stopReason = 'attempt_limit'; assert.equal(summarizeAudit(result, { pages: 1, ai: false, performance: false }).status, 'partial');
});
test('PageSpeed preserves safe HTTP causes without leaking raw provider errors or configured credentials', async () => {
 const previous = process.env.ENABLE_PAGESPEED, previousKeyless = process.env.ALLOW_KEYLESS_PAGESPEED; process.env.ENABLE_PAGESPEED = 'true'; process.env.ALLOW_KEYLESS_PAGESPEED='true';
 try { let count = 0; const result = await pageSpeed('example.com', async () => new Response('private provider error fixture-secret', { status: count++ ? 403 : 429 })); assert.equal(result.mobile.code, 'HTTP_429'); assert.equal(result.desktop.code, 'HTTP_403'); assert.equal(result.outcome, 'failed'); assert.equal(result.mobile.scores, undefined); assert(!JSON.stringify(result).includes('fixture-secret')); }
 finally { if (previous === undefined) delete process.env.ENABLE_PAGESPEED; else process.env.ENABLE_PAGESPEED = previous; if (previousKeyless === undefined) delete process.env.ALLOW_KEYLESS_PAGESPEED; else process.env.ALLOW_KEYLESS_PAGESPEED=previousKeyless; }
 const failure = providerFailure(Object.assign(new Error('credential=private'), { httpStatus: 503 })); assert.equal(failure.httpStatus, 503); assert.equal(failure.retryable, true); assert(!JSON.stringify(failure).includes('private'));
});
