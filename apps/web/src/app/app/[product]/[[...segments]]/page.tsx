import { notFound } from 'next/navigation';
import { Dashboard } from '../../../../components/dashboard';
export default async function AppPage({ params, searchParams }: { params: Promise<{ product: string; segments?: string[] }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { product, segments } = await params, q = await searchParams;
  if (product !== 'audit' && product !== 'visibility') notFound();
  if (segments && (segments[0] !== 'projects' || !segments[1] || segments.length > 3)) notFound();
  const section = segments?.[2] ?? 'overview';
  if (!['overview','page-audit','content-optimizer','search-console','keyword-rankings', 'website-audit', 'technical-seo', 'crawl-results', 'performance', 'ai-recommendations', 'brand-visibility', 'prompt-tracker', 'competitors', 'citations', 'monitoring', 'reports', 'billing', 'settings'].includes(section)) notFound();
  return <Dashboard product={product} projectId={segments?.[1]} section={section} workspaceId={q.workspace} pending={q.pending} />;
}
