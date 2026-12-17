import type { Metadata } from 'next';
import './globals.css';
import { SessionGuard } from '../components/session-guard';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: { default: 'Search Intelligence | By iTSoftExpert', template: '%s | iTSoftExpert' }, description: 'Website and SEO audits, AI visibility and GEO intelligence. Two products, one workspace.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body><a className="skip-link" href="#main">Skip to content</a><SessionGuard />{children}</body></html>; }
