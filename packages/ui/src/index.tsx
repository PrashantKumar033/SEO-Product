import type { ReactNode, ButtonHTMLAttributes } from 'react';
import { ScanLine, Orbit } from 'lucide-react';
export type Product = 'audit' | 'visibility';
export const names = { audit: 'ExpertAudit', visibility: 'ExpertVisibility' };
export const other = (product: Product): Product => product === 'audit' ? 'visibility' : 'audit';
export function Brand({ product }: { product: Product }) { const Icon = product === 'audit' ? ScanLine : Orbit; return <a className="brand" href={`/${product}`} aria-label={`${names[product]} AI home`}><span className="brand-mark"><Icon size={25} aria-hidden="true" /></span><span>{names[product]} <em>AI</em><small>By iTSoftExpert</small></span></a>; }
export function Button({ children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) { return <button className={`button ${className}`} {...props}>{children}</button>; }
export function Alert({ children, error = false }: { children: ReactNode; error?: boolean }) { return <div className={`alert ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}>{children}</div>; }
export function Empty({ title, children }: { title: string; children: ReactNode }) { return <div className="empty"><ScanLine aria-hidden="true" /><h3>{title}</h3><p>{children}</p></div>; }
