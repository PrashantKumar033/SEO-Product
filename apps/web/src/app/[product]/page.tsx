import { notFound } from 'next/navigation';
import { Homepage } from '../../components/homepage';
export async function generateMetadata({ params }: { params: Promise<{ product: string }> }) { const { product } = await params; return { title: product === 'audit' ? 'ExpertAudit AI — Website & SEO Intelligence' : 'ExpertVisibility AI — AI Search & GEO Intelligence' }; }
export default async function ProductPage({ params }: { params: Promise<{ product: string }> }) { const { product } = await params; if (product !== 'audit' && product !== 'visibility') notFound(); return <Homepage product={product} origins={{ audit: process.env.AUDIT_ORIGIN ?? '', visibility: process.env.VISIBILITY_ORIGIN ?? '' }} />; }
