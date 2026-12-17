import * as cheerio from 'cheerio';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { crawlerEnv } from '../../../src/crawl-runner.mjs';
import { domainSchema } from '../../contracts/src/index.js';
export type CrawlOptions={startUrl?:string;maxDepth?:number;captureSource?:boolean;signal?:AbortSignal;onProgress?:(snapshot:Record<string,any>)=>void|Promise<void>};
export function crawlDomain(domain: string, limit: number, options:CrawlOptions={}): Promise<Record<string, any>> {
  domainSchema.parse(domain);
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('Invalid crawl limit');
  const start=options.startUrl??`https://${domain}/`,depth=options.maxDepth??5;
  if(!Number.isInteger(depth)||depth<0||depth>5||new URL(start).hostname.replace(/^www\./,'')!==domain.replace(/^www\./,''))throw new Error('Invalid crawl scope');
  domainSchema.parse(start);
  return new Promise((resolveResult, reject) => {
    const child = spawn(process.env.PYTHON_BIN ?? (process.platform === 'win32' ? 'python' : 'python3'), [resolve(process.env.CRAWLER_ENGINE_PATH ?? 'engines/crawler.py'), domain, String(limit),start,String(depth),options.captureSource?'source':'progress'], { env: { ...crawlerEnv(), ...(process.env.CRAWLER_PROXY_URL ? { CRAWLER_PROXY_URL: process.env.CRAWLER_PROXY_URL } : {}) }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const cancel=()=>{if(child.stdin.writable)child.stdin.write('cancel\n');};
    child.stdin.on('error',()=>{});options.signal?.addEventListener('abort',cancel,{once:true});if(options.signal?.aborted)cancel();
    let progressBuffer='',progressBytes=0,progress=Promise.resolve();
    child.stderr.on('data',(chunk:Buffer)=>{progressBytes+=chunk.length;if(progressBytes>8_000_000)return;progressBuffer+=chunk.toString();let newline;while((newline=progressBuffer.indexOf('\n'))>=0){const line=progressBuffer.slice(0,newline);progressBuffer=progressBuffer.slice(newline+1);try{const value=JSON.parse(line);if(value.type==='progress'&&Array.isArray(value.snapshot?.pages))progress=progress.then(async()=>{await options.onProgress?.(value.snapshot);}).catch(()=>{});}catch{/* Ignore non-protocol diagnostics, never expose them. */}}});
    let output = '', bytes = 0;
    const timer = setTimeout(() => { child.kill(); reject(new Error('Crawl timeout')); }, 120000);
    child.on('error', () => { clearTimeout(timer); options.signal?.removeEventListener('abort',cancel); reject(new Error('Crawler unavailable')); });
    child.stdout.on('data', (chunk: Buffer) => { bytes += chunk.length; if (bytes > 8_000_000) { child.kill(); reject(new Error('Crawl result exceeds limit')); } else output += chunk.toString(); });
    child.once('close', async code => { clearTimeout(timer); options.signal?.removeEventListener('abort',cancel);await progress;try { if (code !== 0 || bytes > 8_000_000) throw new Error(); const data = JSON.parse(output); if (!Array.isArray(data.pages) || !Array.isArray(data.errors)) throw new Error(); resolveResult(data); } catch { reject(new Error('Crawl failed')); } });
  });
}
export function parseHtml(html: string, url: string) {
  if (Buffer.byteLength(html) > 2_000_000) throw new Error('HTML exceeds analysis limit');
  const $ = cheerio.load(html);
  const resolveURL=(value:string|undefined)=>{try{const target=new URL(value??'',url);return ['http:','https:'].includes(target.protocol)?target.href:'';}catch{return '';}};
  const imageDetails=$('img').toArray().slice(0,100).map(el=>{const image=$(el);return {src:resolveURL(image.attr('src')),alt:image.attr('alt')??null,width:image.attr('width')??null,height:image.attr('height')??null,loading:image.attr('loading')??null};});
  const resources=$('img[src],script[src],iframe[src],source[src],video[src],audio[src],link[rel="stylesheet"][href]').toArray().slice(0,100).map(el=>({tag:$(el).prop('tagName')?.toLowerCase(),url:resolveURL($(el).attr('src')??$(el).attr('href'))}));
  const text=$.root().clone();text.find('script,style,noscript').remove();
  return { url, title: $('title').first().text().trim(), description: $('meta[name="description"]').attr('content') ?? '', headings: $('h1,h2,h3,h4,h5,h6').toArray().slice(0,50).map(el=>[$(el).prop('tagName')?.toLowerCase(),$(el).text().trim().slice(0,1000)]),images:$('img').length,imageDetails,mixedContent:url.startsWith('https:')?resources.filter(x=>x.url.startsWith('http:')):[],textExcerpt:text.text().replace(/\s+/g,' ').trim().slice(0,12000), missingAlt: $('img:not([alt])').length, viewport: !!$('meta[name="viewport"]').length, lang: $('html').attr('lang') ?? '', canonical: $('link[rel="canonical"]').attr('href') ?? '',canonicalCount:$('link[rel="canonical"]').length, robots: $('meta[name="robots"]').attr('content') ?? '', schema:$('script[type="application/ld+json"]').length,schemaInvalid: $('script[type="application/ld+json"]').toArray().filter(el => { try { JSON.parse($(el).text()); return false; } catch { return true; } }).length, links: $('a[href]').toArray().slice(0,250).map(el => resolveURL($(el).attr('href'))).filter(Boolean) };
}
