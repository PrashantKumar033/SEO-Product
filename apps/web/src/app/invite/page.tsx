import { Invitation } from '../../components/identity';
export default async function InvitePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) { return <Invitation token={(await searchParams).token ?? ''} />; }
