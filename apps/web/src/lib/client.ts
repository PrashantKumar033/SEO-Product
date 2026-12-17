import { sha256 } from '@noble/hashes/sha2.js';
export type RequestOptions = { signal?: AbortSignal; timeoutMs?: number };
export class RequestError extends Error {
  constructor(message: string, readonly status = 0, readonly code = 'REQUEST_FAILED', readonly retryAfterSeconds: number | null = null) { super(message); this.name = 'RequestError'; }
}
type Pending = { signature: string; key: string; createdAt: number };
const storageKey = 'expert-pending-admissions-v1';
const pending = new Map<string, Pending>();
let restored = false;
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).filter(key => object[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${stable(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
function persist() {
  const now = Date.now();
  for (const [key, value] of pending) if (now - value.createdAt > 86400000) pending.delete(key);
  while (pending.size > 64) pending.delete(pending.keys().next().value!);
  try { if (typeof window !== 'undefined') window.sessionStorage.setItem(storageKey, JSON.stringify([...pending.values()])); } catch { /* Memory fallback for restricted browser storage. */ }
}
function restore() {
  if (restored) return; restored = true;
  try {
    if (typeof window === 'undefined') return;
    const rows: unknown = JSON.parse(window.sessionStorage.getItem(storageKey) ?? '[]');
    if (Array.isArray(rows)) for (const row of rows.slice(-64)) {
      if (row && /^[a-f0-9]{64}$/.test(row.signature) && /^[a-f0-9-]{36}$/i.test(row.key) && Number.isFinite(row.createdAt) && row.createdAt <= Date.now() && Date.now() - row.createdAt < 86400000) pending.set(row.signature, row);
    }
  } catch { /* Corrupt/private storage cannot prevent a check. */ }
}
export function clearPendingSubmissions() {
  pending.clear();
  try { if (typeof window !== 'undefined') window.sessionStorage.removeItem(storageKey); } catch { /* Storage may be unavailable. */ }
}
export function retryAfterSeconds(value: string | null, now = Date.now()) {
  if (!value) return null;
  const seconds = /^\d+$/.test(value.trim()) ? Number(value) : Math.ceil((Date.parse(value) - now) / 1000);
  return Number.isFinite(seconds) ? Math.max(1, Math.min(3600, seconds)) : null;
}
const isAdmission = (path: string) => /^\/api\/v1\/projects\/[^/]+\/(?:runs|tools\/runs|search-console\/(?:analytics|sitemaps|inspect))$/.test(path);
function requestId(){
  if(crypto.randomUUID)return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]!&15)|64;bytes[8]=(bytes[8]!&63)|128;
  const hex=Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export async function request<T = unknown>(path: string, body?: unknown, method?: string, options: RequestOptions = {}): Promise<T> {
  if (!path.startsWith('/') || path.startsWith('//')) throw new RequestError('Use an application API path.', 0, 'INVALID_PATH');
  const verb = (method ?? (body === undefined ? 'GET' : 'POST')).toUpperCase();
  const pathname = new URL(path, 'http://localhost').pathname;
  const admission = verb === 'POST' && isAdmission(pathname);
  let signature: string | undefined;
  if (admission && body && typeof body === 'object' && !Array.isArray(body) && !('idempotencyKey' in body)) {
    restore();
    const bytes = new TextEncoder().encode(stable({ path: pathname, body }));
    const digest=crypto.subtle?new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)):sha256(bytes);
    signature = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
    let entry = pending.get(signature);
    if (!entry || Date.now() - entry.createdAt > 86400000) { entry = { signature, key: requestId(), createdAt: Date.now() }; pending.set(signature, entry); }
    body = { ...body, idempotencyKey: entry.key }; persist();
  }
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  const timeout = Math.max(1, Math.min(120000, options.timeoutMs ?? (pathname.includes('/search-console/') ? 120000 : 20000)));
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);
  const headers: Record<string, string> = {};
  try {
    if (signal.aborted) throw new DOMException('Request cancelled', 'AbortError');
    if (!['GET', 'HEAD'].includes(verb)) {
      const response = await fetch('/api/v1/csrf', { credentials: 'same-origin', cache: 'no-store', signal });
      if (!response.ok) { const wait=retryAfterSeconds(response.headers.get('retry-after'));throw new RequestError(response.status===429?`Too many requests. Try again in ${wait??60} seconds.`:'Could not initialize a secure form. Reload and try again.', response.status, 'FORM_UNAVAILABLE', wait); }
      const csrf = await response.json() as { token: string };
      if (typeof csrf.token !== 'string') throw new RequestError('Could not initialize a secure form. Reload and try again.', 0, 'INVALID_RESPONSE');
      headers['x-csrf-token'] = csrf.token; headers['content-type'] = 'application/json';
    }
    const response = await fetch(path, { method: verb, headers, credentials: 'same-origin', cache: 'no-store', signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    let result: T & { error?: string | { message?: string }; message?: string; code?: string };
    try { result = response.status === 204 ? {} as typeof result : await response.json(); }
    catch { throw new RequestError('The server returned an unreadable response. Retry the same settings to recover a saved check.', response.status, 'INVALID_RESPONSE'); }
    if (!response.ok) {
      const wait = retryAfterSeconds(response.headers.get('retry-after'));
      const details = result && typeof result === 'object' ? result : {} as typeof result;
      if (response.status === 401 && pathname.startsWith('/api/v1/') && !['/api/v1/csrf', '/api/v1/catalog/plans'].includes(pathname)) {
        clearPendingSubmissions();
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('expert-session-expired'));
      }
      const message = response.status === 429 ? `Too many requests. Try again in ${wait ?? 60} seconds.` : typeof details.error === 'string' ? details.error : typeof details.error?.message === 'string' ? details.error.message : typeof details.message === 'string' ? details.message : (response.status === 401 ? 'Your session expired. Sign in again.' : 'The request could not be completed.');
      if (signature && (details.code === 'GSC_CHECK_FAILED' || (response.status < 500 && response.status !== 429 && details.code !== 'REQUEST_IN_PROGRESS'))) { pending.delete(signature); persist(); }
      throw new RequestError(message.slice(0, 1200), response.status, details.code ?? 'REQUEST_FAILED', wait);
    }
    if (signature) { pending.delete(signature); persist(); }
    if (pathname === '/api/auth/sign-out') clearPendingSubmissions();
    return result;
  } catch (error) {
    if (timedOut) throw new RequestError(admission ? 'This check took too long to respond. It may already be saved or processing. Retry the same settings to recover it without creating another check.' : 'The request took too long. Please try again.', 0, 'REQUEST_TIMEOUT');
    if (options.signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
    if (error instanceof RequestError) throw error;
    throw new RequestError(admission ? 'Connection lost. Retry the same settings to recover the saved check safely.' : 'Connection failed. Check your connection and try again.', 0, 'NETWORK_UNAVAILABLE');
  } finally { clearTimeout(timer); }
}
export async function switchProduct(product: 'audit' | 'visibility', projectId?: string, workspaceId?: string) {
  const result = await request<{ url?: string; action?: string; token?: string }>('/api/v1/switch/prepare', { product, ...(projectId ? { projectId } : {}), ...(workspaceId ? { workspaceId } : {}) });
  if (result.url) { window.location.assign(result.url); return; }
  if (!result.action || !result.token) throw new Error('Product switch could not be prepared');
  const form = document.createElement('form'); form.method = 'POST'; form.action = result.action;
  const input = document.createElement('input'); input.type = 'hidden'; input.name = 'token'; input.value = result.token; form.append(input); document.body.append(form); form.submit();
}
