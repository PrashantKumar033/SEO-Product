import { notFound } from 'next/navigation';
import { Brand } from '../../../../../../packages/ui/src/index';
import { PublicPlans } from '../../../components/public-plans';
export default async function Pricing({ params }: { params: Promise<{ product: string }> }) {
 const { product } = await params;
 if (product !== 'audit' && product !== 'visibility') notFound();
 return <div data-product={product}><header className="container simple-header"><Brand product={product} /><a href={`/${product}`}>Product overview</a></header><main id="main" className="container section"><div className="eyebrow">PLANS &amp; USAGE</div><h1>Choose the allowance your team needs.</h1><p className="lead">Current allowances are managed by your administrator. Website slots, scan credits and optional service access are separate. Contact your administrator to change a plan; online checkout is not available.</p><PublicPlans product={product}/></main></div>;
}
