import { AdminPasswordSetup } from '../../components/admin-password-setup';
export default async function ChangePassword({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  return <AdminPasswordSetup product={query.product === 'visibility' ? 'visibility' : 'audit'} domain={query.domain?.slice(0, 2048)} />;
}
