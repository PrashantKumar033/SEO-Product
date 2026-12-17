import { localLighthouse, renderedEvidence } from '../packages/performance-engine/src/browser.js';
process.env.ENABLE_RENDERED_ANALYSIS = 'true';
process.env.BROWSER_CONTAINER_ISOLATED = 'true';
process.env.RENDER_EGRESS_PROXY_URL = 'http://egress:3128';
const evidence = await renderedEvidence('example.com');
if (!evidence.evidence.title.includes('Example')) throw new Error('Rendered evidence did not match the public fixture website');
const measured = await localLighthouse('example.com');
if (typeof measured.scores.performance !== 'number') throw new Error('No actual Lighthouse measurement');
console.log(JSON.stringify({ status: 'passed', renderedTitleObserved: true, lighthouseScores: measured.scores, source: measured.source }));
