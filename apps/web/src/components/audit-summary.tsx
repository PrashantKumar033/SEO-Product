import { AuditEvidenceTable } from './audit-evidence';
import { CheckCircle2, Clock3, CircleHelp, Zap, Sparkles, Globe2 } from 'lucide-react';
import { providerHelp, statusLabel } from '../lib/ui-copy';
export type AuditStage = { status: string; note: string; failure?: { code?: string; error?: string } };
export type AuditEvidence = {
  pageEvidence?:Parameters<typeof AuditEvidenceTable>[0]['pages'];
  score?: number | null; scoreMethod?: string; scoringVersion?: string; checks?: number; passed?: number; scope?: string;
  pages?: { url: string; title: string; status: number; words: number }[];
  issues?: { severity: string; code: string; url: string; detail: string; fix: string }[];
  errors?: { url?: string; error?: string; reason?: string; status?: number }[];
  coverage?: { requestedPages: number; collectedPages: number; attemptedUrls: number; remainingUrls: number; stopReason: string };
  modules?: { crawl: AuditStage; performance: AuditStage; ai: AuditStage };
};
export function AuditSummary({ result, status, error, base = '', compact = false }: { result: AuditEvidence | null | undefined; status?: string; error?: string | null; base?: string; compact?: boolean }) {
  if (!status) return null;
  const failures = result?.issues?.filter(i => i.severity !== 'info').length ?? 0;
  const reviews = result?.issues?.filter(i => i.severity === 'info').length ?? 0;
  const active = ['queued', 'running'].includes(status);
  return <section className={`panel scan-summary ${active ? 'scan-active' : ''}`} data-testid="audit-run-summary">
    <div className="panel-heading"><div className="summary-title">{active ? <Clock3 aria-hidden="true" /> : result?.pages?.length ? <CheckCircle2 aria-hidden="true" /> : <CircleHelp aria-hidden="true" />}<h2>{active ? 'Your website check is in progress' : status==='cancelled'?(result?.pages?.length?'Check stopped; partial results retained':'Check stopped'):result?.pages?.length ? 'Your website results are ready' : 'This check could not finish'}</h2></div><span className={`badge ${status}`}>{statusLabel(status)}</span></div>
    {active && <><p role="status">{status === 'queued' ? 'Your check is in the queue and will start automatically.' : 'We are checking the selected pages and saving your results.'} This page updates automatically.</p><div className="scan-progress" aria-hidden="true"><span /></div><p className="fineprint">Optional speed and AI checks can take longer. You can return to this website later.</p></>}
    {error && <p role="alert">{error}</p>}
    {result && <>
      {status === 'partial' && <p>Website findings are saved. Some requested checks were unavailable; see their status below.</p>}
      {!result.scoringVersion && <p>This report uses the earlier basic checks. Start a new scan for expanded findings; scores from different rule versions are not directly comparable.</p>}
      {result.modules && <details className="stage-details" open><summary>Check status and what to do next</summary><div className="audit-stages">{(['crawl', 'performance', 'ai'] as const).map(key => {
        const stage = result.modules![key], Icon = key === 'crawl' ? Globe2 : key === 'performance' ? Zap : Sparkles;
        const note = key === 'crawl' ? `${result.pages?.length ?? 0} website pages checked.${result.errors?.length ? ` ${result.errors.length} pages could not be checked.` : ''}` : stage.status === 'skipped' ? `This optional ${key === 'performance' ? 'speed test' : 'AI explanation'} was not included.` : stage.status === 'completed' ? key === 'performance' ? 'Mobile and desktop speed results are available.' : 'An explanation of your findings is available.' : providerHelp(stage.failure?.error ?? stage.note, stage.failure?.code);
        return <article key={key}><div className="audit-stage-heading"><h3><Icon size={16} aria-hidden="true" /> {key === 'crawl' ? 'Website check' : key === 'performance' ? 'Speed test' : 'AI explanation'}</h3><span className={`badge ${stage.status}`}>{stage.status === 'failed' ? 'Unavailable' : statusLabel(stage.status)}</span></div><p>{note}</p>{base && <a href={`${base}/${key === 'crawl' ? 'crawl-results' : key === 'performance' ? 'performance' : 'ai-recommendations'}`}>View {key === 'crawl' ? 'checked pages' : key === 'performance' ? 'speed details' : 'suggestions'}</a>}</article>;
      })}</div></details>}
      <AuditEvidenceTable pages={result.pageEvidence}/><details className="technical-details"><summary>How this result was calculated</summary><p>{result.passed ?? '—'} of {result.checks ?? '—'} HTML checks passed. {failures} scored findings and {reviews} advisory reviews in the observed sample.</p><p>{result.scoreMethod ?? 'Only the recorded HTML sample was checked.'}</p>{result.coverage && <p>{result.coverage.collectedPages}/{result.coverage.requestedPages} requested unique pages collected; {result.coverage.attemptedUrls} URL attempts. {result.coverage.stopReason === 'page_limit' ? 'Sample limit reached.' : result.coverage.stopReason === 'exhausted' ? 'Discovered queue exhausted.' : 'The crawl stopped before the full requested sample was collected.'} {result.coverage.remainingUrls} discovered URLs remain unvisited.</p>}{result.modules && Object.entries(result.modules).map(([key, stage]) => <p key={key}>{key}: {stage.note}</p>)}{result.scope && <p>{result.scope}</p>}{!!result.errors?.length && <><h3>Pages that could not be collected</h3><ul>{result.errors.slice(0, 20).map((failure, i) => <li key={i}>{failure.url ?? 'Requested page'}{failure.status ? ` (HTTP ${failure.status})` : ''}: {failure.reason ?? failure.error ?? 'Unavailable'}</li>)}</ul></>}</details>
    </>}
  </section>;
}
