import { z } from 'zod';
import { domainOf } from '../../../src/security.mjs';
export const productSchema = z.enum(['audit', 'visibility']);
export type ProductCode = z.infer<typeof productSchema>;
export const roleSchema = z.enum(['owner', 'admin', 'analyst', 'viewer']);
export const idSchema = z.string().min(1).max(128);
export const nameSchema = z.string().trim().min(1).max(100);
export const platformRoleSchema = z.enum(['user', 'admin', 'super_admin']);
export const adminCreateInput = z.object({ name: nameSchema, email: z.email().max(254).transform(value => value.toLowerCase()), temporaryPassword: z.string().min(12).max(128) }).strict();
export const customerCreateInput = adminCreateInput.extend({ workspaceName: nameSchema.optional(), planCode: z.enum(['free', 'starter', 'professional', 'agency']).default('free') }).strict();
export const adminResetInput = z.object({ temporaryPassword: z.string().min(12).max(128) }).strict();
export const adminStatusInput = z.object({ disabled: z.boolean() }).strict();
export const domainSchema = z.string().max(2048).transform((value, ctx) => {
  try { return domainOf(value); } catch { ctx.addIssue({ code: 'custom', message: 'Enter a public HTTP(S) website domain' }); return z.NEVER; }
});
export const workspaceInput = z.object({ name: nameSchema }).strict();
export const projectInput = z.object({ workspaceId: idSchema, domain: domainSchema, brand: nameSchema }).strict();
export const projectUpdate = z.object({ brand: nameSchema.optional(), archived: z.boolean().optional() }).strict();
export const inviteInput = z.object({ email: z.email().max(254).transform(v => v.toLowerCase()), role: z.enum(['admin', 'analyst', 'viewer']) }).strict();
export const trackingInput = z.object({
  prompts: z.array(z.object({ kind: z.enum(['discovery', 'branded']), text: z.string().trim().min(5).max(400) }).strict()).min(1).max(10),
  competitors: z.array(z.object({ brand: nameSchema, domain: domainSchema }).strict()).max(5),
  providers: z.array(z.enum(['gemini', 'openai', 'perplexity'])).min(1).max(3),
  region: z.string().trim().min(1).max(80), language: z.string().trim().min(1).max(80)
}).strict().superRefine((v, c) => {
  if (!v.prompts.some(p => p.kind === 'discovery')) c.addIssue({ code: 'custom', message: 'Add a discovery prompt' });
  if (new Set(v.prompts.map(p => p.text.toLowerCase())).size !== v.prompts.length) c.addIssue({ code: 'custom', message: 'Duplicate prompts' });
  if (new Set(v.competitors.map(p => p.domain.replace(/^www\./, ''))).size !== v.competitors.length) c.addIssue({ code: 'custom', message: 'Duplicate competitors' });
  if (new Set(v.providers).size !== v.providers.length) c.addIssue({ code: 'custom', message: 'Duplicate providers' });
});
export const publicUrlSchema = z.url().max(2048).transform((value, ctx) => {
  try { const u=new URL(value); domainOf(value); if (!['http:','https:'].includes(u.protocol)||u.username||u.password) throw new Error(); u.hash=''; return u.href; }
  catch { ctx.addIssue({code:'custom',message:'Use a public HTTP(S) page URL without credentials'}); return z.NEVER; }
});
export const idempotencyKeySchema = z.uuid().transform(value=>value.toLowerCase()).optional();
export const scanOptions = { pages: z.number().int().min(1).max(20).default(5), maxDepth: z.number().int().min(0).max(5).default(5), startUrl: publicUrlSchema.optional(), performance: z.boolean().default(false), ai: z.boolean().default(false), rendered: z.boolean().default(false) };
export const runInput = z.object({ product: productSchema, ...scanOptions, consent: z.literal(true), idempotencyKey: idempotencyKeySchema }).strict();
export const scheduleInput = z.object({ product: productSchema, ...scanOptions, intervalDays: z.union([z.literal(1), z.literal(7)]), enabled: z.boolean(), consent: z.boolean() }).strict();
export const toolSchema = z.enum(['crawl','speed','explanation','visibility','content','search_console','rankings']);
export const toolList = z.array(toolSchema).max(7).refine(v=>new Set(v).size===v.length,'Duplicate services');
export const accessTemplateInput=z.object({name:nameSchema,allowedTools:toolList}).strict();
export const planLimitsInput=z.object({displayName:nameSchema,auditLimit:z.number().int().min(0).max(100000),visibilityLimit:z.number().int().min(0).max(100000),pageLimit:z.number().int().min(1).max(20),projectLimit:z.number().int().min(1).max(10000),contentLimit:z.number().int().min(0).max(100000),rankingLimit:z.number().int().min(0).max(100000),searchConsoleLimit:z.number().int().min(0).max(100000).optional()}).strict();
export const pageQuery=z.object({page:z.coerce.number().int().min(1).max(100000).default(1),limit:z.coerce.number().int().min(1).max(100).default(25),q:z.string().trim().max(100).default(''),status:z.enum(['queued','running','completed','partial','failed','cancelled']).optional()}).strict();
export const pageWorkflowInput=z.object({kind:z.enum(['page_audit','content']),url:publicUrlSchema,html:z.string().max(200000).optional(),keywords:z.array(z.string().trim().min(1).max(80)).max(10).default([]),instructions:z.string().trim().max(2000).default(''),ai:z.boolean().default(false),performance:z.boolean().default(false),consent:z.literal(true),idempotencyKey:idempotencyKeySchema}).strict().superRefine((v,c)=>{if(new Set(v.keywords.map(k=>k.normalize('NFKC').toLowerCase())).size!==v.keywords.length)c.addIssue({code:'custom',message:'Duplicate target keywords'});if(v.html&&v.performance)c.addIssue({code:'custom',message:'Speed measurements require a live page URL, not pasted HTML'});if(v.kind==='content'&&v.performance)c.addIssue({code:'custom',message:'Use a page audit for optional speed measurement'});});
export const rankingInput=z.object({kind:z.literal('rankings'),url:publicUrlSchema,keywords:z.array(z.string().trim().min(1).max(80)).min(1).max(10),country:z.string().regex(/^[a-z]{2}$/),language:z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/),device:z.enum(['desktop','mobile']),consent:z.literal(true),idempotencyKey:idempotencyKeySchema}).strict().refine(v=>new Set(v.keywords.map(k=>k.normalize('NFKC').toLowerCase())).size===v.keywords.length,'Duplicate target keywords');
export const workflowInput=z.union([pageWorkflowInput,rankingInput]);
export const toolDefaultsInput=z.object({url:publicUrlSchema,keywords:z.array(z.string().trim().min(1).max(80)).max(10),country:z.string().regex(/^[a-z]{2}$/),language:z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/),device:z.enum(['desktop','mobile'])}).strict().refine(v=>new Set(v.keywords.map(k=>k.normalize('NFKC').toLowerCase())).size===v.keywords.length,'Duplicate target keywords');
export const gscReportInput=z.object({startDate:z.iso.date(),endDate:z.iso.date(),dimension:z.enum(['date','query','page','country','device','searchAppearance']).default('query'),offset:z.number().int().min(0).max(100000).default(0),idempotencyKey:idempotencyKeySchema}).strict().superRefine((v,c)=>{const days=(Date.parse(v.endDate)-Date.parse(v.startDate))/86400000;if(days<0||days>90||Date.parse(v.startDate)<Date.now()-490*86400000||Date.parse(v.endDate)>Date.now())c.addIssue({code:'custom',message:'Choose a valid past date range of up to 90 days within the last 16 months'});});
export const switchInput = z.object({ product: productSchema, projectId: idSchema.optional(), workspaceId: idSchema.optional() }).strict();
export const publicUser = z.object({ id: z.string(), name: z.string(), email: z.email(), emailVerified: z.boolean(), platformAdmin: z.boolean(), platformRole: platformRoleSchema, mustChangePassword: z.boolean() });
export const publicProject = z.object({ id: z.string(), workspaceId: z.string(), domain: z.string(), brand: z.string(), archivedAt: z.date().nullable(), createdAt: z.date() });
export const dashboardResponse = z.object({
  allowedTools:toolList.optional(),
  project: publicProject.extend({ role: roleSchema }),
  quota: z.object({ plan: z.string(), pages: z.number().int(), limit: z.number().int(), used: z.number().int(), projectLimit:z.number().int().optional(), creditPolicy:z.string().optional() }),
  runs: z.array(z.object({ id: z.string(), workspaceId: z.string(), projectId: z.string(), status: z.enum(['queued', 'running', 'completed', 'partial', 'failed', 'cancelled']), input: z.json(), result: z.json().nullable(), error: z.string().nullable(), createdAt: z.date(), finishedAt: z.date().nullable() })),
  tracking: z.object({ providers: z.array(z.string()).optional(), region: z.string().optional(), language: z.string().optional(), prompts: z.array(z.object({ kind: z.string(), text: z.string() })), competitors: z.array(z.object({ brand: z.string(), domain: z.string() })) }),
  schedule: z.object({ enabled: z.boolean(), intervalDays: z.number().int(), nextAt: z.date(), options:z.json().optional(),lastStatus:z.string().nullable().optional(),lastMessage:z.string().nullable().optional(),lastAt:z.date().nullable().optional() }).nullable(),
  notifications: z.array(z.object({ id: z.string(), kind: z.string(), payload: z.json(), createdAt: z.date() }))
});
export const environment = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().startsWith('postgresql://'), REDIS_URL: z.string().regex(/^rediss?:\/\//),
  QUEUE_PREFIX: z.string().regex(/^[a-zA-Z0-9-]{1,80}$/).default('expert-analysis-v1'),
  BETTER_AUTH_SECRET: z.string().min(32), INTERNAL_PROXY_SECRET: z.string().min(32),
  AUDIT_ORIGIN: z.url(), VISIBILITY_ORIGIN: z.url(), API_PORT: z.coerce.number().int().min(1024).max(65535).default(4100),
  SMTP_HOST: z.string().min(1), SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  MAIL_FROM: z.string().min(3), SMTP_USER: z.string().optional(), SMTP_PASSWORD: z.string().optional(),
  SMTP_SECURE: z.enum(['true', 'false']).default('false'),
  MAX_DAILY_AI_REQUESTS: z.coerce.number().int().min(0).max(10000).default(10),
  MAX_DAILY_PAGESPEED_REQUESTS: z.coerce.number().int().min(0).max(10000).default(10),
  MAX_DAILY_SEARCH_CONSOLE_REQUESTS: z.coerce.number().int().min(0).max(10000).default(50),
  MAX_DAILY_RANKING_REQUESTS: z.coerce.number().int().min(0).max(10000).default(10)
}).superRefine((v, c) => {
  for (const raw of [v.AUDIT_ORIGIN, v.VISIBILITY_ORIGIN]) {
    const u = new URL(raw);
    if (u.origin !== raw || u.username || u.password || (v.NODE_ENV === 'production' && u.protocol !== 'https:')) c.addIssue({ code: 'custom', message: 'Origins must be exact and production requires HTTPS' });
  }
  if (v.NODE_ENV === 'production' && (!v.SMTP_USER || !v.SMTP_PASSWORD || v.SMTP_HOST === 'mailpit')) c.addIssue({ code: 'custom', message: 'Production SMTP credentials are required' });
});
export type Environment = z.infer<typeof environment>;
