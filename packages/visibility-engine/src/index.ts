import { mentions, domainCited, executePrompt, providerFailure } from '../../ai-providers/src/index.js';
import { rate } from '../../scoring-engine/src/index.js';
import { createHash } from 'node:crypto';
export type Prompt = { kind: string; text: string };
export type Brand = { brand: string; domain: string };
export type Tracking = { providers: string[]; prompts: Prompt[]; competitors: Brand[]; region: string; language: string };
export type Sample = { status: string; kind: string; prompt: string; provider: string; model?: string; text?: string; citations: string[]; error?: string };
export function summarize(rows: Sample[], brand: string, domain: string, competitors: Brand[]) {
  const successful = rows.filter(r => r.status === 'completed'), discovery = successful.filter(r => r.kind === 'discovery');
  return { responses: rows, successful: successful.length, failed: rows.length - successful.length, discovery: discovery.length, branded: successful.length - discovery.length,
    brands: [{ brand, domain }, ...competitors].map(b => { const count = discovery.filter(r => mentions(r.text ?? '', b.brand)).length; return { ...b, mentions: count, citations: discovery.filter(r => domainCited(r.citations, b.domain)).length, visibility: rate(count, discovery.length) }; }),
    providerStats: [...new Set(rows.map(r => r.provider))].map(provider => { const samples = discovery.filter(r => r.provider === provider); const count = samples.filter(r => mentions(r.text ?? '', brand)).length; return { provider, samples: samples.length, mentions: count, visibility: rate(count, samples.length) }; }),
    method: 'Successful unbranded discovery API samples only; exact normalized brand phrases and direct citation hosts. These samples do not represent consumer search rankings.' };
}
export async function runVisibility(project: Brand, input: Tracking, execute = executePrompt) {
  const rows: Sample[] = [];
  for (const provider of input.providers) for (const prompt of input.prompts) {
    try { const response = await execute(provider, `Answer this customer question in ${input.language} for the market ${input.region}. ${prompt.text}`); rows.push({ status: 'completed', kind: prompt.kind, prompt: prompt.text, ...response }); }
    catch (error) { rows.push({ status: 'failed', kind: prompt.kind, prompt: prompt.text, provider, citations: [], ...providerFailure(error, 'AI visibility') }); }
  }
  const models=[...new Set(rows.map(row=>row.model).filter(Boolean))].sort();
  const definition={version:'visibility-v1',brand:project.brand,domain:project.domain,providers:[...input.providers].sort(),prompts:input.prompts.map(({kind,text})=>({kind,text})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))),competitors:input.competitors,region:input.region,language:input.language,models};
  return {...summarize(rows, project.brand, project.domain, input.competitors),measurement:{version:'visibility-v1',collectedAt:new Date().toISOString(),region:input.region,language:input.language,questionCount:input.prompts.length,providerCount:input.providers.length,models,signature:createHash('sha256').update(JSON.stringify(definition)).digest('hex'),regionMethod:'Region/language are prompt instructions, not a geographically controlled Google SERP measurement.'}};
}
