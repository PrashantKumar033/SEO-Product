import { notFound } from 'next/navigation';
import { Admin } from '../../../components/admin';
export default async function AdminSection({params}:{params:Promise<{section:string}>}){const {section}=await params;if(!['users','admins','workspaces','services','activity'].includes(section))notFound();return <Admin section={section}/>;}
