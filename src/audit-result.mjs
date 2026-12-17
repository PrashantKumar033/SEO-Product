/** @returns {{ result: any, status: 'completed' | 'partial' | 'failed' }} */
export function summarizeAudit(result, input) {
 const pages = result.pages ?? [], errors = result.errors ?? [];
 const stop = result.coverage?.stopReason;
 const interrupted = ['time_limit', 'attempt_limit'].includes(stop) || (result.truncated && !stop);
 const crawlStatus = !pages.length ? 'failed' : errors.length || interrupted ? 'partial' : 'completed';
 const crawlNote = `${pages.length} unique HTML pages collected${input.pages ? `; requested limit ${input.pages}` : ''}. ${stop === 'page_limit' ? 'The requested sample limit was reached; other pages remain unvisited.' : stop === 'exhausted' ? 'The discovered queue was exhausted.' : interrupted ? 'The crawl stopped before its requested sample was complete.' : 'This is a bounded sample.'} ${errors.length} crawl errors. Unvisited links were not checked.`;
 const strategies = ['mobile','desktop'].map(s => result.performance?.[s]);
 const measured = strategies.filter(s => s?.scores && ['performance','accessibility','seo','best-practices'].every(k => Number.isFinite(s.scores[k]) && s.scores[k] >= 0 && s.scores[k] <= 100)).length;
 const performanceStatus = !input.performance ? 'skipped' : measured === 2 ? 'completed' : measured ? 'partial' : 'failed';
 const performanceNote = !input.performance ? 'PageSpeed was not selected for this run.' : `${measured}/2 selected strategies returned complete scores. Unavailable results are not scored as zero.`;
 const aiStatus = !input.ai ? 'skipped' : result.aiExplanation ? 'completed' : !result.issues?.length ? 'skipped' : 'failed';
 const aiNote = !input.ai ? 'AI explanation was not selected for this run.' : result.aiExplanation ? 'AI explanation of observed findings; review suggestions before applying them.' : !result.issues?.length ? 'No rule findings to explain; no AI request was sent.' : result.aiNote ?? 'AI returned no usable explanation. Rule-based recommendations remain available.';
 result.modules = { crawl: { status: crawlStatus, note: crawlNote }, performance: { status: performanceStatus, note: performanceNote }, ai: { status: aiStatus, note: aiNote, ...(result.aiFailure ? { failure: result.aiFailure } : {}) } };
 const status = crawlStatus === 'failed' ? 'failed' : [crawlStatus,performanceStatus,aiStatus].some(s => ['failed','partial'].includes(s)) ? 'partial' : 'completed';
 return { result, status };
}
