import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '../../../packages/database/src/index.js';
import { geminiConfigured, paidEnabled, performanceEnabled, available } from '../../../src/providers.mjs';
import { rankingsConfigured } from '../../../packages/seo-engine/src/rankings.js';
import { integrationKeyConfigured } from './integration-crypto.js';
import { searchConsoleConfigured } from './search-console.js';
import { Platform, type Identity } from './platform.js';

export type ConnectionHealth = { database: string; redis: string; worker: string };
const historySelect = { status: true, code: true, operation: true, provider: true, startedAt: true, finishedAt: true } as const;
export async function connectionSettings(platform: Platform, actor: Identity, health: ConnectionHealth) {
  const user = await platform.db.user.findUnique({ where: { id: actor.id } });
  if (!user?.emailVerified || user.accountDisabled || user.mustChangePassword || user.platformRole !== 'super_admin') throw new ForbiddenException('Super admin access is required');
  const present = (names: string[]) => names.map(name => ({ name, present: Boolean(process.env[name]) }));
  const definitions = [
    { id: 'gemini-text', name: 'Gemini explanations and content', configured: geminiConfigured(), enabled: true, where: { provider: 'gemini', operation: { in: ['explanation', 'page-explanation', 'content'] } }, settings: present(['GEMINI_API_KEY', 'GEMINI_MODEL']), steps: ['Save GEMINI_API_KEY and GEMINI_MODEL privately in the server environment.', 'Restart the API and worker after changing server settings.', 'Review saved scan attempts to confirm whether the configured model has usable quota.'], helpUrl: 'https://ai.google.dev/gemini-api/docs/api-key' },
    { id: 'gemini-visibility', name: 'Gemini grounded AI visibility', configured: geminiConfigured(), enabled: process.env.ENABLE_GEMINI_GROUNDING === 'true', where: { provider: 'gemini', operation: 'visibility' }, settings: present(['GEMINI_API_KEY', 'GEMINI_MODEL']), steps: ['Configure the Gemini key and a supported model on the server.', 'Set ENABLE_GEMINI_GROUNDING=true only after approving provider usage.', 'Save customer questions, authorize a scan, then inspect its answer and citation evidence.'], helpUrl: 'https://ai.google.dev/gemini-api/docs/google-search' },
    { id: 'pagespeed', name: 'Website speed', configured: Boolean(process.env.PAGESPEED_API_KEY || process.env.ALLOW_KEYLESS_PAGESPEED === 'true' || (process.env.ENABLE_RENDERED_ANALYSIS === 'true' && process.env.RENDER_EGRESS_PROXY_URL)), enabled: process.env.ENABLE_PAGESPEED !== 'false', where: { provider: { in: ['pagespeed', 'lighthouse'] }, operation: { in: ['speed-mobile', 'speed-desktop', 'page-speed'] } }, settings: present(['PAGESPEED_API_KEY']), steps: ['Enable PageSpeed Insights API in your Google Cloud project and create a server-side API key.', 'Save PAGESPEED_API_KEY privately and restart the API and worker.', 'Select the speed option on a website/page check. Review mobile and desktop outcomes separately. An isolated Lighthouse fallback needs its own enabled browser worker.'], helpUrl: 'https://developers.google.com/speed/docs/insights/v5/get-started' },
    { id: 'search-console', name: 'Google Search Console', configured: searchConsoleConfigured(), enabled: true, where: { provider: 'google-search-console' }, settings: [...present(['GSC_CLIENT_ID', 'GSC_CLIENT_SECRET']), { name: 'INTEGRATION_ENCRYPTION_KEY (valid 32-byte key)', present: integrationKeyConfigured() }], steps: ['Enable Search Console API and configure a Web OAuth client in Google Cloud.', 'Register the exact callback URL shown below. Save client credentials and the encryption key privately, then restart the API.', 'The workspace owner/admin connects read-only Google access and selects a property matching the project.', 'Workspace measurement credits and the shared Google request budget are separate limits.'], helpUrl: 'https://developers.google.com/webmaster-tools/v1/how-tos/authorizing' },
    { id: 'rankings', name: 'Google keyword positions', configured: Boolean(process.env.SERPAPI_API_KEY), enabled: process.env.ALLOW_PAID_SERP === 'true', where: { provider: 'serpapi', operation: 'rankings' }, settings: present(['SERPAPI_API_KEY']), steps: ['Save SERPAPI_API_KEY privately on the API and worker server.', 'Enable ALLOW_PAID_SERP=true only after approving provider charges.', 'Assign ranking credits and service access to the workspace. Each submitted keyword can use a provider request.'], helpUrl: 'https://serpapi.com/search-api' },
    { id: 'openai', name: 'OpenAI optional AI services', configured: Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_MODEL), enabled: paidEnabled(), where: { provider: 'openai' }, settings: present(['OPENAI_API_KEY', 'OPENAI_MODEL']), steps: ['Configure the API key and supported model privately on the server.', 'ALLOW_PAID_AI=true is required to opt in. Check the provider account allowance before authorizing scans.'], helpUrl: 'https://platform.openai.com/docs' },
    { id: 'perplexity', name: 'Perplexity optional AI visibility', configured: Boolean(process.env.PERPLEXITY_API_KEY && process.env.PERPLEXITY_MODEL), enabled: paidEnabled(), where: { provider: 'perplexity', operation: 'visibility' }, settings: present(['PERPLEXITY_API_KEY', 'PERPLEXITY_MODEL']), steps: ['Configure the API key and model privately on the server.', 'Enable paid AI usage explicitly and select the service in authorized customer-question scans.'], helpUrl: 'https://docs.perplexity.ai/' }
  ];
  const services = await Promise.all(definitions.map(async definition => {
    const { where, ...safe } = definition;
    const [lastAttempt, lastSuccess] = await Promise.all([
      platform.db.providerAttempt.findFirst({ where: where as Prisma.ProviderAttemptWhereInput, select: historySelect, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }] }),
      platform.db.providerAttempt.findFirst({ where: { ...where, status: 'completed' } as Prisma.ProviderAttemptWhereInput, select: historySelect, orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }] })
    ]);
    return { ...safe, ready: definition.id === 'pagespeed' ? performanceEnabled() : definition.id === 'rankings' ? rankingsConfigured() : definition.id === 'gemini-visibility' ? available().includes('gemini') : definition.configured && definition.enabled, lastAttempt, lastSuccess };
  }));
  const now = new Date(), start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rows = await platform.db.providerBudgetReservation.groupBy({ by: ['kind'], where: { createdAt: { gte: start } }, _sum: { units: true } });
  const used = (kind: string) => rows.find(row => row.kind === kind)?._sum.units ?? 0;
  const budgets = [
    ['ai', 'Shared AI request reservations', platform.env.MAX_DAILY_AI_REQUESTS],
    ['pagespeed', 'Speed request reservations', platform.env.MAX_DAILY_PAGESPEED_REQUESTS],
    ['rankings', 'Ranking request reservations', platform.env.MAX_DAILY_RANKING_REQUESTS],
    ['searchconsole', 'Search Console API request reservations', platform.env.MAX_DAILY_SEARCH_CONSOLE_REQUESTS]
  ].map(([kind, name, limit]) => ({ kind: String(kind), name: String(name), limit: Number(limit), admitted: used(String(kind)), execution: kind === 'searchconsole' ? used(String(kind)) : used(`execution:${kind}`) }));
  return { checkedAt: new Date().toISOString(), health, services, budgets, resetsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString(), callbackURL: `${platform.env.AUDIT_ORIGIN}/api/v1/integrations/google/callback`, scope: 'Refresh reads server configuration, database history and local service health. It does not contact external providers or run a paid check. A saved success is historical evidence, not a guarantee of current quota. Request reservations are conservative safety limits, separate from workspace credits and provider invoices.' };
}
