import { pageSpeed } from '../../../src/providers.mjs';
export { pageSpeed, normalizePageSpeed } from '../../../src/providers.mjs';
export async function performanceWithFallback(domain: string,options:{shouldStop?:()=>Promise<boolean>}={}) {
  const result = await pageSpeed(domain,fetch,options) as { status: string; mobile?: { scores?: Record<string, number>; error?: string }; desktop?: { scores?: Record<string, number>; error?: string } };
  if (process.env.ENABLE_RENDERED_ANALYSIS !== 'true') return result;
  if (result.status === 'disabled' || result.mobile?.error) {
    if(await options.shouldStop?.())return result;
    try { const { localLighthouse } = await import('./browser.js'); const measured = await localLighthouse(domain); return { ...result, status: 'attempted', outcome: result.desktop?.scores ? 'completed' : 'partial', mobile: measured, localFallback: true }; }
    catch { return { ...result, localFallbackError: 'Local Lighthouse unavailable or blocked by isolation policy' }; }
  }
  return result;
}
