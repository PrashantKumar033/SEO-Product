import { NextRequest } from 'next/server';
import { isIP } from 'node:net';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
async function forward(req: NextRequest) {
  const allowed = [process.env.AUDIT_ORIGIN, process.env.VISIBILITY_ORIGIN];
  const origin = allowed.find(value => value && new URL(value).host === req.headers.get('host'));
  // Host validation happens before forwarding any cookies or credentials.
  if (!origin) return Response.json({ error: 'Invalid request host' }, { status: 400 });
  if (!process.env.INTERNAL_PROXY_SECRET) return Response.json({ error: 'Service configuration unavailable' }, { status: 503 });
  const headers = new Headers();
  for (const name of ['cookie', 'origin', 'content-type', 'x-csrf-token', 'sec-fetch-site', 'user-agent', 'accept']) { const value = req.headers.get(name); if (value) headers.set(name, value); }
  headers.set('x-expert-origin', origin); headers.set('x-expert-proxy-key', process.env.INTERNAL_PROXY_SECRET);
  const clientIp = process.env.TRUST_PROXY === 'true' ? req.headers.get('x-forwarded-for') : '127.0.0.1';
  headers.set('x-expert-client-ip', clientIp && isIP(clientIp) ? clientIp : '127.0.0.1');
  const url = new URL(req.nextUrl.pathname + req.nextUrl.search, process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4100');
  let body: ArrayBuffer | undefined;
  const bodyLimit=/\/api\/v1\/projects\/[^/]+\/tools\/runs$/.test(req.nextUrl.pathname)?262144:32768;
  if (!['GET', 'HEAD'].includes(req.method)) {
    if (Number(req.headers.get('content-length') ?? 0) > bodyLimit) return Response.json({ error: 'Request too large' }, { status: 413 });
    const reader = req.body?.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    if (reader) { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > bodyLimit) { await reader.cancel(); return Response.json({ error: 'Request too large' }, { status: 413 }); } chunks.push(part.value); } }
    body = new Uint8Array(chunks.flatMap(c => Array.from(c))).buffer;
  }
  try {
    const upstream = await fetch(url, { method: req.method, headers, body, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(req.nextUrl.pathname.includes('/search-console')?120000:30000) });
    const responseHeaders = new Headers({ 'cache-control': 'no-store' });
    for (const name of ['content-type', 'content-disposition', 'location', 'retry-after']) { const value = upstream.headers.get(name); if (value) responseHeaders.set(name, value); }
    for (const cookie of upstream.headers.getSetCookie()) responseHeaders.append('set-cookie', cookie);
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch { return Response.json({ error: 'The service is temporarily unavailable. Please try again.' }, { status: 503 }); }
}
export { forward as GET, forward as POST, forward as PATCH, forward as DELETE, forward as PUT, forward as OPTIONS };
