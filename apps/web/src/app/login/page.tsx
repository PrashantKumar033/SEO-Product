import { IdentityForm } from '../../components/identity';
export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) { const q = await searchParams; return <IdentityForm mode="login" product={q.product === 'visibility' ? 'visibility' : 'audit'} sessionExpired={q.session==='expired'} domain={q.domain} />; }
