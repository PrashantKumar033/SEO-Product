import { NextRequest, NextResponse } from 'next/server';
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const development = process.env.NODE_ENV === 'development';
  const origins = [process.env.AUDIT_ORIGIN, process.env.VISIBILITY_ORIGIN].filter((x): x is string => !!x);
  const csp = ["default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ''}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'", "object-src 'none'", "base-uri 'none'", `form-action 'self' ${origins.join(' ')}`, "frame-ancestors 'none'", `connect-src 'self'${development ? ' ws:' : ''}`].join('; ');
  const headers = new Headers(request.headers); headers.set('x-nonce', nonce); headers.set('content-security-policy', csp);
  const response = NextResponse.next({ request: { headers } }); response.headers.set('content-security-policy', csp);
  if (!development) response.headers.set('Strict-Transport-Security', 'max-age=31536000');
  return response;
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
