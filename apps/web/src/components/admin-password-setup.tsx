'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Brand, Button, type Product } from '../../../../packages/ui/src/index';
import { request } from '../lib/client';
export function AdminPasswordSetup({ product = 'audit', domain = '' }: { product?: Product; domain?: string } = {}) {
  const [ready, setReady] = useState(false), [complete, setComplete] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [staff, setStaff] = useState(false);
  const customerLogin = product === 'audit' && !domain ? '/login' : `/login?product=${product}${domain ? `&domain=${encodeURIComponent(domain)}` : ''}`;
  useEffect(() => {
    void request<{ mustChangePassword: boolean; platformRole: string }>('/api/v1/session').then(user => {
      const isStaff = ['admin', 'super_admin'].includes(user.platformRole);
      setStaff(isStaff);
      if (!user.mustChangePassword) { window.location.replace(isStaff ? '/admin' : `/app/${product}${domain ? `?pending=${encodeURIComponent(domain)}` : ''}`); return; }
      setReady(true);
    }).catch(() => window.location.replace(customerLogin));
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); const form = event.currentTarget, data = new FormData(form);
    const currentPassword = String(data.get('currentPassword')), newPassword = String(data.get('newPassword'));
    if (newPassword === currentPassword) { setError('Choose a different password from your temporary password.'); return; }
    if (newPassword !== data.get('confirmPassword')) { setError('New passwords do not match.'); return; }
    setBusy(true);
    try { await request('/api/auth/change-password', { currentPassword, newPassword, revokeOtherSessions: true }); form.reset(); setComplete(true); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div data-product="audit"><header className="container simple-header"><Brand product="audit" /></header><main id="main" className="container section"><div className="panel form-stack staff-setup"><div className="eyebrow">ACCOUNT SETUP</div><h1>Choose your own password.</h1><p>Replace the temporary password your super admin gave you. Complete this step before using your account.</p>{error && <Alert error>{error}</Alert>}
    {complete ? <><Alert>Password saved. Previous sessions have ended. Sign in again with your new password.</Alert><a className="button" href={staff ? '/admin/login' : customerLogin}>{staff ? 'Sign in to admin panel' : 'Sign in to your account'}</a></> : ready ? <><form className="form-stack" onSubmit={submit}><label>Temporary password<input name="currentPassword" type="password" required maxLength={128} autoComplete="current-password" /></label><label>Your new password<input name="newPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label><label>Confirm new password<input name="confirmPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label><small>Use 12–128 characters. Choose a password only you know.</small><Button disabled={busy}>{busy ? 'Saving…' : 'Save my password'}</Button></form><Button type="button" className="secondary" disabled={busy} onClick={async () => { try { await request('/api/auth/sign-out', {}); window.location.assign(staff ? '/admin/login' : customerLogin); } catch (e) { setError((e as Error).message); } }}>Log out</Button></> : <p role="status">Checking your account…</p>}
  </div></main></div>;
}
