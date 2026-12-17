import { IdentityForm } from '../../components/identity';
export default async function Reset({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) { const q = await searchParams; return <IdentityForm mode="reset" product={q.product === 'visibility' ? 'visibility' : 'audit'} token={q.token} />; }
