'use client';
import { useState } from 'react';
import { Alert, Brand, Button, type Product } from '../../../../packages/ui/src/index';
import { request } from '../lib/client';
export function VerifyEmail({ token, product, domain, staff = false }: { token: string; product: Product; domain?: string; staff?: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const login = staff ? '/admin/login' : `/login?product=${product}${domain ? `&domain=${encodeURIComponent(domain)}` : ''}`;
  async function confirm() {
    setBusy(true); setError('');
    try { await request('/api/v1/account/verify-email', { token }); window.location.assign(login); }
    catch (e) { setError(e instanceof Error ? e.message : 'Verification could not be completed. Please try again.'); }
    finally { setBusy(false); }
  }
  return <div data-product={product}><header className="container simple-header"><Brand product={product} /><a href={login}>Sign in</a></header><main id="main" className="identity-layout"><section className="identity-card"><div className="eyebrow">YOUR SHARED ACCOUNT</div><h1>Verify your email.</h1><p>{staff ? 'Verify your email, then sign in with the temporary password from your super admin and choose your own password.' : 'Select Verify email to activate your account. You can then sign in and add your website.'}</p>{error && <Alert error>{error}</Alert>}{!token && <Alert error>This link is missing its verification token. Request a new email from the sign-in page.</Alert>}<Button disabled={busy || !token} onClick={() => void confirm()}>{busy ? 'Verifying…' : 'Verify email'}</Button><div className="identity-links"><a href={login}>Request a new verification email</a></div></section></main></div>;
}
