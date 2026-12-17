import { writeFileSync, mkdirSync } from 'node:fs';
import { createDatabase } from '../packages/database/src/index.js';
import { environment } from '../packages/contracts/src/index.js';
import { Platform } from '../apps/api/src/platform.js';
if (!process.argv.includes('--approve-one-check')) throw new Error('Explicit approval for one live visibility request is required.');
const projectId = process.argv[process.argv.indexOf('--project') + 1];
if (!process.argv.includes('--project') || !projectId || !/^[a-f0-9-]{36}$/.test(projectId)) throw new Error('Supply the exact project ID.');
const db = createDatabase();
try {
 const project = await db.project.findUniqueOrThrow({ where: { id: projectId } });
 const owner = await db.workspaceMember.findFirstOrThrow({ where: { workspaceId: project.workspaceId, role: 'owner', user: { emailVerified: true } }, include: { user: true } });
 const platform = new Platform(db, environment.parse(process.env));
 const existing = await db.trackedPrompt.count({ where: { projectId } });
 if (existing) {
  const tracking = await db.trackingConfiguration.findUniqueOrThrow({ where: { projectId } });
  if (existing !== 1 || JSON.stringify(tracking.providers) !== '["gemini"]') throw new Error('The approved check permits exactly one saved question and Gemini only.');
 } else await platform.saveTracking(owner.user, projectId, { providers: ['gemini'], prompts: [{ kind: 'discovery', text: 'Which agencies offer SEO and digital marketing services in Panchkula, India? Use current web sources and cite official company websites.' }], competitors: [], region: 'India', language: 'English' });
 const run = await platform.queue(owner.user, projectId, { product: 'visibility', consent: true });
 console.log(JSON.stringify({ runId: run.id, requestsAuthorized: 1, retries: 0, model: process.env.GEMINI_MODEL }));
 const deadline = Date.now() + 180000; let finished = false;
 while (Date.now() < deadline) {
  const current = await db.visibilityRun.findUniqueOrThrow({ where: { id: run.id } });
  if (!['queued','running'].includes(current.status)) {
   const result = current.result as any;
   const summary = { runId: current.id, status: current.status, error: current.error, model: process.env.GEMINI_MODEL, successful: result?.successful, failed: result?.failed, discovery: result?.discovery, brands: result?.brands, responses: result?.responses?.map((r: any) => ({ provider: r.provider, status: r.status, model: r.model, textLength: r.text?.length ?? 0, citations: r.citations, error: r.error, code: r.code, httpStatus: r.httpStatus })), requestsAuthorized: 1, retries: 0 };
   mkdirSync('docs/verification/provider-repair-2026-12-03', { recursive: true }); writeFileSync('docs/verification/provider-repair-2026-12-03/visibility-live.json', JSON.stringify(summary, null, 2) + '\n');
   console.log(JSON.stringify(summary)); finished = true; break;
  }
  await new Promise(resolve => setTimeout(resolve, 1000));
 }
 if (!finished) throw new Error(`Wait timed out. Inspect ${run.id}; do not queue another request automatically.`);
} finally { await db.$disconnect(); }
