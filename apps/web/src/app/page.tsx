import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
export default async function Home() { const host = (await headers()).get('host'); const visibilityHost = process.env.VISIBILITY_ORIGIN ? new URL(process.env.VISIBILITY_ORIGIN).host : null; redirect(host === visibilityHost && process.env.VISIBILITY_ORIGIN !== process.env.AUDIT_ORIGIN ? '/visibility' : '/audit'); }
