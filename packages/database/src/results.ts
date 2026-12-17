import type { Transaction, Prisma } from './index.js';
type Row = Record<string, any>;
export async function persistAuditDetails(tx: Transaction, workspaceId: string, auditRunId: string, result: Row) {
  for (const page of result.pages ?? []) await tx.crawledPage.create({ data: { workspaceId, auditRunId, url: String(page.url), title: typeof page.title === 'string' ? page.title : null, status: typeof page.status === 'number' ? page.status : null, evidence: page } });
  for (const issue of result.issues ?? []) await tx.auditIssue.create({ data: { workspaceId, auditRunId, code: String(issue.code), severity: String(issue.severity), url: String(issue.url), detail: String(issue.detail), fix: String(issue.fix) } });
  for (const strategy of ['mobile', 'desktop']) if (result.performance?.[strategy]) await tx.performanceResult.create({ data: { workspaceId, auditRunId, strategy, source: result.performance[strategy].source === 'lighthouse' ? 'lighthouse' : 'pagespeed', result: result.performance[strategy] } });
}
export async function persistVisibilityDetails(tx: Transaction, workspaceId: string, visibilityRunId: string, result: Row) {
  for (const row of result.responses ?? []) {
    const response = await tx.providerResponse.create({ data: { workspaceId, visibilityRunId, provider: String(row.provider), model: row.model ? String(row.model) : null, kind: String(row.kind), prompt: String(row.prompt), status: String(row.status), text: row.text ? String(row.text) : null, error: row.error ? String(row.error) : null, ...(row.usage ? { usage: row.usage as Prisma.InputJsonValue } : {}) } });
    for (const url of row.citations ?? []) await tx.citation.create({ data: { workspaceId, responseId: response.id, url: String(url) } });
    // Reuse the exact normalized phrase definition used by the measured summary.
    for (const brand of result.brands ?? []) {
      const normalized = String(brand.brand).normalize('NFKC').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (normalized && new RegExp(`(^|[^\\p{L}\\p{N}])${normalized}($|[^\\p{L}\\p{N}])`, 'u').test(String(row.text ?? '').normalize('NFKC').toLowerCase())) await tx.brandMention.create({ data: { workspaceId, responseId: response.id, brand: String(brand.brand), domain: String(brand.domain) } });
    }
  }
}
