/** Only login context is retained; email links can never become open redirects. */
export function verificationPreview(url: string, origin: string) {
  const source = new URL(url, origin), preview = new URL('/verify', origin);
  preview.searchParams.set('token', source.searchParams.get('token') ?? '');
  const callback = source.searchParams.get('callbackURL');
  if (callback) {
    try {
      const target = new URL(callback, origin);
      if (target.origin === origin && target.pathname === '/admin/login') preview.searchParams.set('staff', 'true');
      if (target.origin === origin && target.pathname === '/login') {
        preview.searchParams.set('product', target.searchParams.get('product') === 'visibility' ? 'visibility' : 'audit');
        const domain = target.searchParams.get('domain'); if (domain && domain.length <= 2048) preview.searchParams.set('domain', domain);
      }
    } catch { /* Use the default safe sign-in destination. */ }
  }
  return preview;
}
