import { redirect } from 'next/navigation';
export default async function Register({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const query = new URLSearchParams({ product: q.product === 'visibility' ? 'visibility' : 'audit', access: 'managed' });
  if (q.domain) query.set('domain', q.domain.slice(0, 2048));
  redirect(`/login?${query}`);
}
