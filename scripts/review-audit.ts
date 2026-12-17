import { writeFileSync, mkdirSync } from 'node:fs';
import { createDatabase } from '../packages/database/src/index.js';
import { environment } from '../packages/contracts/src/index.js';
import { Platform } from '../apps/api/src/platform.js';
import { analyze } from '../src/seo.mjs';
const args = process.argv.slice(2), id = args[args.indexOf('--run') + 1];
if (!args.includes('--run') || !/^[a-f0-9-]{36}$/.test(id ?? '')) throw new Error('Supply the exact audit ID using --run. --rerun optionally authorizes one bounded repeat of that audit.');
const db = createDatabase();
try {
 const run = await db.auditRun.findUniqueOrThrow({ where: { id }, include: { project: true } });
 if (!run.result || !['completed','partial','failed'].includes(run.status)) throw new Error('Select a finished audit with captured evidence.');
 const result = run.result as any, input = run.input as any, reanalysis = analyze(result);
 const counts = (issues: any[]) => issues.reduce((out: Record<string,number>, issue) => { out[issue.severity] = (out[issue.severity] ?? 0) + 1; return out; }, {});
 console.log(JSON.stringify({ originalRunId: run.id, domain: run.project.domain, status: run.status, requestedPages: input.pages, collectedPages: result.pages?.length, oldScore: result.score, oldFindings: counts(result.issues ?? []), reanalysisOfSameStoredEvidence: { score: reanalysis.score, scoringVersion: reanalysis.scoringVersion, findings: counts(reanalysis.issues) }, originalPreserved: true }));
 if (args.includes('--rerun')) {
  if (process.env.ALLOW_PAID_AI === 'true' || process.env.ENABLE_GEMINI_GROUNDING === 'true') throw new Error('This diagnostic repeat requires paid providers and grounding to remain off.');
  const member = await db.workspaceMember.findFirstOrThrow({ where: { workspaceId: run.workspaceId, role: 'owner' }, include: { user: true } });
  if (!member.user.emailVerified) throw new Error('The project owner must already be verified.');
  const created = await new Platform(db, environment.parse(process.env)).queue(member.user, run.projectId, { product: 'audit', pages: Math.min(5, Number(input.pages) || 1), ai: input.ai === true, performance: input.performance === true, rendered: false, consent: true });
  console.log(JSON.stringify({ newRunId: created.id, status: created.status, note: 'One bounded repeat queued using normal authorization, plan limits and provider budgets.' }));
  const deadline = Date.now() + 420000; let finished = false;
  while (Date.now() < deadline) {
   const current = await db.auditRun.findUniqueOrThrow({ where: { id: created.id } });
   if (!['queued','running'].includes(current.status)) {
    const data = current.result as any;
    const summary = { originalRunId: run.id, newRunId: current.id, domain: run.project.domain, status: current.status, error: current.error, score: data?.score, scoringVersion: data?.scoringVersion, coverage: data?.coverage, findings: counts(data?.issues ?? []), modules: data?.modules, performance: data?.performance, aiFailure: data?.aiFailure, aiExplanationLength: data?.aiExplanation?.length ?? 0, pages: data?.pages?.map((p: any) => ({ url: p.url, status: p.status })), originalPreserved: true };
    mkdirSync('docs/verification/v1.0.0-rc.1', { recursive: true }); writeFileSync(`docs/verification/v1.0.0-rc.1/search-review-live.json`, JSON.stringify(summary, null, 2) + '\n'); console.log(JSON.stringify(summary)); if (current.status === 'failed') process.exitCode = 1; finished = true; break;
   }
   await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!finished) throw new Error(`Diagnostic wait timed out. Inspect the already queued run ${created.id}; do not submit another run automatically.`);
 }
} finally { await db.$disconnect(); }
