"use client";
import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button } from '../../../../packages/ui/src/index';
import { request } from '../lib/client';
import { PageButtons, type PageData } from './paged-table';

type ManagedAccount = { id: string; name: string; email: string; platformRole: 'user' | 'admin' | 'super_admin'; emailVerified: boolean; accountDisabled: boolean; mustChangePassword: boolean };
function generatePassword() { return `A!${Array.from(crypto.getRandomValues(new Uint8Array(18)), v => v.toString(16).padStart(2, '0')).join('')}`; }
export function StaffManager({ onChanged, accountType = 'admin' }: { onChanged?: () => void; accountType?: 'admin' | 'user' } = {}) {
  const customer = accountType === 'user', noun = customer ? 'user' : 'admin', title = customer ? 'User' : 'Admin';
  const root = `/api/v1/admin/${customer ? 'users' : 'admins'}`;
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]), [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const [password, setPassword] = useState(''), [visible, setVisible] = useState(false), [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null);
  const [resetId, setResetId] = useState(''), [resetPassword, setResetPassword] = useState('');
  const [page, setPage] = useState(1), [total, setTotal] = useState(0), [query, setQuery] = useState(''), [search, setSearch] = useState('');
  async function load(targetPage = page, targetQuery = query) {
    const result = await request<PageData<ManagedAccount>>(`/api/v1/admin/catalog/${customer ? 'customers' : 'staff'}?page=${targetPage}&limit=25&q=${encodeURIComponent(targetQuery)}`);
    setAccounts(result.items); setTotal(result.total);
  }
  useEffect(() => { void load().catch(e => setError((e as Error).message)); }, [page, query]);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget, data = new FormData(form);
    setBusy(true); setError(''); setMessage(''); setCredentials(null); setVisible(false);
    try {
      const email = String(data.get('email')).trim().toLowerCase(), workspaceName = String(data.get('workspaceName') ?? '').trim();
      const result = await request<{ verificationEmailSent: boolean }>(root, {
        name: data.get('name'), email, temporaryPassword: password,
        ...(customer && workspaceName ? { workspaceName, planCode: data.get('planCode') } : {})
      });
      setCredentials({ email, password }); setPassword(''); form.reset();
      setMessage(result.verificationEmailSent ? `${title} created. Verification email sent. Share the temporary password privately with this ${noun}.` : `${title} created, but the verification email could not be sent. Use Resend verification below.`);
      setPage(1); setQuery(''); setSearch(''); await load(1, ''); onChanged?.();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function act(path: string, body: unknown, success: string, method?: string) {
    setBusy(true); setError(''); setMessage('');
    try { await request(path, body, method); setMessage(success); await load(); onChanged?.(); return true; }
    catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const account = accounts.find(u => u.id === resetId); if (!account) return;
    setCredentials(null); setVisible(false);
    if (await act(`${root}/${account.id}/password`, { temporaryPassword: resetPassword }, 'Temporary password reset. Previous sessions and reset links have been revoked.')) {
      setCredentials({ email: account.email, password: resetPassword }); setResetPassword(''); setResetId('');
    }
  }
  return <section className="panel staff-manager" aria-labelledby={`${noun}s-heading`}>
    <h2 id={`${noun}s-heading`}>{title} accounts</h2>
    <p>{customer ? 'Only the super admin creates user profiles and credentials. Public signup is closed. Existing users keep their reports and team access.' : 'Only you, as super admin, can create and manage platform admins. Admins can review operations and assign workspace plans. Team roles apply within a workspace.'}</p>
    <ol className="staff-steps"><li><span>Create an account and share the temporary password privately.</span></li><li><span>The {noun} verifies their email and signs in at <a href={customer ? '/login' : '/admin/login'}>{customer ? 'User sign in' : 'Admin sign in'}</a>.</span></li><li><span>They choose their own password before using the account.</span></li></ol>
    {error && <Alert error>{error}</Alert>}{message && <Alert>{message}</Alert>}
    {credentials && <div className="staff-credentials" role="region" aria-label={`New ${noun} credentials`}>
      <h3>Credentials to share privately</h3><p>{credentials.email}</p><p>Sign in: <a href={customer ? '/login' : '/admin/login'}>{customer ? '/login' : '/admin/login'}</a></p>
      <label>Temporary password<input type={visible ? 'text' : 'password'} readOnly value={credentials.password} autoComplete="off" /></label>
      <div className="actions"><Button type="button" className="secondary" onClick={() => setVisible(!visible)}>{visible ? 'Hide password' : 'Show password'}</Button><Button type="button" className="secondary" onClick={async () => { try { await navigator.clipboard.writeText(credentials.password); setMessage('Temporary password copied. Share it through a private channel.'); } catch { setError('Clipboard unavailable. Use Show password to copy it manually.'); } }}>Copy password</Button><Button type="button" className="secondary" onClick={() => { setCredentials(null); setVisible(false); }}>Dismiss credentials</Button></div>
      <small>The password is shown only during this visit. After dismissing, reset it if you need a new temporary password.</small>
    </div>}
    <form className="form-stack staff-create" id="account-create" onSubmit={create}>
      <h3>Create {customer ? 'a user' : 'an admin'}</h3><label>{title} name<input name="name" required maxLength={100} autoComplete="off" /></label><label>{title} email<input name="email" type="email" required maxLength={254} autoComplete="off" /></label>
      <label>{customer ? 'New user temporary password' : 'New temporary password'}<input aria-label={customer ? 'New user temporary password' : 'New temporary password'} name="temporaryPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /><small>12-128 characters. The {noun} must change it at first sign in.</small></label>
      {customer && <><label>Workspace name (optional)<input name="workspaceName" maxLength={100} autoComplete="off" /></label><label>Workspace plan<select name="planCode" aria-label="Workspace plan" defaultValue="free"><option value="free">Free</option><option value="starter">Starter</option><option value="professional">Professional</option><option value="agency">Agency</option></select></label><small>The plan applies to a workspace created here. Without a workspace, the user can create a free workspace after signing in.</small></>}
      <div className="actions"><Button type="button" className="secondary" disabled={busy} onClick={() => setPassword(generatePassword())}>{customer ? 'Generate user password' : 'Generate password'}</Button><Button disabled={busy}>{busy ? 'Please wait?' : `Create ${noun}`}</Button></div>
    </form>
    <h3>{customer ? 'Existing users' : 'Existing staff'}</h3><p>{customer ? 'Search user profiles, manage access, or issue a new temporary password.' : 'Super admin access is protected. Search and page through all staff accounts.'}</p>
    <form className="collection-toolbar" onSubmit={e => { e.preventDefault(); setPage(1); setQuery(search); setResetId(''); }}><label>Search {customer ? 'user profiles' : 'staff'}<input type="search" value={search} onChange={e => setSearch(e.target.value)} maxLength={100} /></label><Button disabled={busy}>Search {customer ? 'user profiles' : 'staff'}</Button></form>
    <div className="staff-list">{accounts.map(user => <article className="staff-row" key={user.id}>
      <div><strong>{user.name}</strong><p>{user.email}</p><span className="badge">{user.platformRole === 'super_admin' ? 'Super admin' : user.accountDisabled ? `Disabled ${noun}` : !user.emailVerified ? 'Awaiting email verification' : user.mustChangePassword ? 'Password setup required' : `Active ${noun}`}</span></div>
      {user.platformRole === accountType && <div className="actions">
        <Button type="button" className="secondary" disabled={busy} onClick={() => { if (!user.accountDisabled && !window.confirm(`Disable ${user.email}? Their active sessions will end immediately.`)) return; void act(`${root}/${user.id}/status`, { disabled: !user.accountDisabled }, user.accountDisabled ? `${title} enabled. They can sign in again.` : `${title} disabled. Active sessions ended.`, 'PATCH'); }}>{user.accountDisabled ? `Enable ${noun}` : `Disable ${noun}`}</Button>
        <Button type="button" className="secondary" disabled={busy} onClick={() => { setResetId(user.id); setResetPassword(''); setCredentials(null); }}>Reset temporary password</Button>
        {!user.emailVerified && !user.accountDisabled && <Button type="button" className="secondary" disabled={busy} onClick={() => void act(`${root}/${user.id}/verification`, {}, 'Verification email sent.')}>Resend verification</Button>}
      </div>}
    </article>)}</div>
    <PageButtons page={page} total={total} limit={25} busy={busy} onChange={value => { setPage(value); setResetId(''); }} />
    {resetId && <form className="form-stack staff-credentials" onSubmit={reset} aria-label={`Reset ${noun} password`}><h3>Reset password for {accounts.find(u => u.id === resetId)?.email}</h3><p>This signs the {noun} out everywhere. They must choose their own password again.</p><label>Replacement temporary password<input type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={resetPassword} onChange={e => setResetPassword(e.target.value)} /></label><div className="actions"><Button type="button" className="secondary" disabled={busy} onClick={() => setResetPassword(generatePassword())}>Generate replacement</Button><Button disabled={busy}>Save temporary password</Button><Button type="button" className="secondary" disabled={busy} onClick={() => { setResetId(''); setResetPassword(''); }}>Cancel</Button></div></form>}
  </section>;
}
