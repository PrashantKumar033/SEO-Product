import { chromium } from 'playwright';
import lighthouse from 'lighthouse';
import { launch } from 'chrome-launcher';
import { domainSchema, publicUrlSchema } from '../../contracts/src/index.js';
import { crawlerEnv } from '../../../src/crawl-runner.mjs';
import { normalizePageSpeed } from './index.js';
function proxy() {
  if (process.env.ENABLE_RENDERED_ANALYSIS !== 'true' || !process.env.RENDER_EGRESS_PROXY_URL) throw new Error('Rendered analysis requires an explicitly enabled isolated worker and a public-only egress proxy');
  const url = new URL(process.env.RENDER_EGRESS_PROXY_URL);
  if (url.protocol !== 'http:' || url.username || url.password || url.pathname !== '/' || !url.port) throw new Error('Invalid browser egress proxy configuration');
  return url.origin;
}
export async function renderedEvidence(domain: string) {
  const website = `https://${domainSchema.parse(domain)}/`, server = proxy();
  const browser = await chromium.launch({ headless: true, chromiumSandbox: process.env.BROWSER_CONTAINER_ISOLATED !== 'true', env: crawlerEnv(), proxy: { server, bypass: '<-loopback>' }, args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-dev-shm-usage'] });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
    await context.route('**/*', async route => { const request = route.request(); try { const url = new URL(request.url()); if (!['http:', 'https:'].includes(url.protocol) || request.method() !== 'GET') { await route.abort(); return; } domainSchema.parse(url.href); await route.continue(); } catch { await route.abort(); } });
    const page = await context.newPage(); await page.goto(website, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const result = await page.evaluate(() => ({ title: document.title.slice(0, 500), headings: [...document.querySelectorAll('h1,h2,h3')].slice(0, 50).map(h => ({ tag: h.tagName, text: h.textContent?.trim().slice(0, 500) })), links: document.querySelectorAll('a[href]').length, images: document.images.length, missingAlt: [...document.images].filter(i => !i.hasAttribute('alt')).length }));
    return { source: 'playwright', url: page.url(), evidence: result };
  } finally { await browser.close(); }
}
export async function localLighthouse(domain: string) {
  const url = /^https?:\/\//.test(domain)?publicUrlSchema.parse(domain):`https://${domainSchema.parse(domain)}/`, server = proxy();
  const chrome = await launch({ chromePath: chromium.executablePath(), handleSIGINT: false, envVars: crawlerEnv(), logLevel: 'silent', chromeFlags: ['--headless', '--disable-dev-shm-usage', ...(process.env.BROWSER_CONTAINER_ISOLATED === 'true' ? ['--no-sandbox'] : []), `--proxy-server=${server}`, '--proxy-bypass-list=<-loopback>', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] });
  try {
    const output = await lighthouse(url, { port: chrome.port, output: 'json', logLevel: 'silent', onlyCategories: ['performance', 'accessibility', 'seo', 'best-practices'], maxWaitForLoad: 30000 });
    if (!output) throw new Error('Lighthouse produced no result');
    return { status:'completed',source: 'lighthouse',strategy:'mobile', ...normalizePageSpeed({ lighthouseResult: output.lhr }) };
  } finally { chrome.kill(); }
}
