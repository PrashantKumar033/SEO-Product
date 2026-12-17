import { IdentityForm } from '../../components/identity';
export default async function Forgot({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) { const q = await searchParams; return <IdentityForm mode="forgot" product={q.product === 'visibility' ? 'visibility' : 'audit'} />; }
