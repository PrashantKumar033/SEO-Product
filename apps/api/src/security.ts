import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { Environment } from '../../../packages/contracts/src/index.js';
export function constantEqual(a: unknown, b: unknown): boolean {
  return typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
export function originAllowed(origin: string | undefined, fetchSite: string | undefined, expected: string) {
  return (fetchSite === undefined || fetchSite === 'same-origin') && (origin === expected || ((!origin || origin === 'null') && fetchSite === 'same-origin'));
}
export function cookieValue(req: Request, name: string) {
  return (req.headers.cookie ?? '').split(';').map(s => s.trim()).find(s => s.startsWith(`${name}=`))?.slice(name.length + 1);
}
export function externalOrigin(req: Request, env: Environment) {
  const forwarded = req.get('x-expert-origin');
  if (forwarded && constantEqual(req.get('x-expert-proxy-key'), env.INTERNAL_PROXY_SECRET) && [env.AUDIT_ORIGIN, env.VISIBILITY_ORIGIN].includes(forwarded)) return forwarded;
  // Direct access is limited to the API loopback listener; production uses the BFF.
  if (env.NODE_ENV !== 'production' && req.get('host') === `127.0.0.1:${env.API_PORT}`) return env.AUDIT_ORIGIN;
  return null;
}
export function security(env: Environment) {
  const secure = env.NODE_ENV === 'production';
  const cookieName = secure ? '__Host-expert.csrf' : 'expert.csrf';
  const sign = (nonce: string) => createHmac('sha256', env.BETTER_AUTH_SECRET).update(`csrf:${nonce}`).digest('hex');
  const valid = (value?: string) => { const [nonce, sig] = (value ?? '').split('.'); return !!nonce && /^[a-f0-9]{64}$/.test(nonce) && constantEqual(sign(nonce), sig); };
  return (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    const expected = externalOrigin(req, env);
    if (!expected) { res.status(400).json({ error: 'Invalid request host' }); return; }
    res.locals.externalOrigin = expected;
    if (req.method === 'GET' && req.path === '/api/v1/csrf') {
      let csrf = cookieValue(req, cookieName);
      if (!valid(csrf)) { const nonce = randomBytes(32).toString('hex'); csrf = `${nonce}.${sign(nonce)}`; }
      res.cookie(cookieName, csrf, { httpOnly: true, secure, sameSite: 'strict', path: '/', maxAge: 3600000 });
      res.json({ token: csrf }); return;
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) { next(); return; }
    if (req.path === '/api/v1/switch/consume') {
      if (![env.AUDIT_ORIGIN, env.VISIBILITY_ORIGIN].includes(req.get('origin') ?? '') || req.get('sec-fetch-site') === 'cross-site') { res.status(403).json({ error: 'Request origin rejected' }); return; }
      next(); return;
    }
    if (!originAllowed(req.get('origin'), req.get('sec-fetch-site'), expected)) { res.status(403).json({ error: 'Request origin rejected' }); return; }
    const csrf = cookieValue(req, cookieName);
    if (!valid(csrf) || !constantEqual(csrf, req.get('x-csrf-token'))) { res.status(403).json({ error: 'Invalid or expired form' }); return; }
    next();
  };
}
