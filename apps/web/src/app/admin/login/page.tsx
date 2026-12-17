import { IdentityForm } from '../../../components/identity';
export default async function AdminLogin({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}) {const q=await searchParams;return <IdentityForm mode="login" product="audit" staff sessionExpired={q.session==='expired'} />;}
