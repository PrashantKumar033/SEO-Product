'use client';
import { useEffect } from 'react';
export function SessionGuard() {
  useEffect(() => {
    let leaving = false;
    const expired = () => {
      const path = window.location.pathname;
      if (leaving || !/^\/(?:app(?:\/|$)|admin(?:\/|$)|account$|change-password$)/.test(path) || path === '/admin/login') return;
      leaving = true;
      const product = path.startsWith('/app/visibility') ? 'visibility' : 'audit';
      window.location.replace(path.startsWith('/admin') ? '/admin/login?session=expired' : `/login?product=${product}&session=expired`);
    };
    window.addEventListener('expert-session-expired', expired);
    return () => window.removeEventListener('expert-session-expired', expired);
  }, []);
  return null;
}
