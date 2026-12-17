import { VerifyEmail } from '../../components/verify-email';
export default async function VerificationPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  return <VerifyEmail token={typeof q.token === 'string' && q.token.length <= 4096 ? q.token : ''} product={q.product === 'visibility' ? 'visibility' : 'audit'} domain={typeof q.domain === 'string' && q.domain.length <= 2048 ? q.domain : undefined} staff={q.staff === 'true'} />;
}
