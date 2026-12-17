import { boundedJSON,providerFailure,safeCitation } from '../../../src/providers.mjs';
export const rankingsConfigured=()=>process.env.ALLOW_PAID_SERP==='true'&&!!process.env.SERPAPI_API_KEY;
function canonical(value:string){try{const u=new URL(value);return u.hostname.replace(/^www\./,'')+u.pathname.replace(/\/$/,'')+u.search;}catch{return '';}}
export function normalizeRankings(json:Record<string,any>,target:string){
 if(json.error||json.search_metadata?.status!=='Success'||!Array.isArray(json.organic_results))throw Error('No complete organic search response');
 const results=json.organic_results.slice(0,100).filter((row:any)=>Number.isInteger(row.position)&&row.position>0&&safeCitation(row.link)).map((row:any)=>({position:row.position,url:safeCitation(row.link),title:String(row.title??'').slice(0,500),snippet:String(row.snippet??'').slice(0,1200)}));
 const hit=results.find((row:any)=>canonical(row.url)===canonical(target));
 const targetHost=new URL(target).hostname.replace(/^www\./,'');
 const domainHits=results.filter((row:any)=>new URL(row.url).hostname.replace(/^www\./,'')===targetHost);
 const overview=json.ai_overview;
 return {status:'completed',position:hit?.position??null,domainPosition:domainHits.length?Math.min(...domainHits.map((x:any)=>x.position)):null,domainHits,checkedResults:results.length,notFound:!hit,organic:results,aiOverview:overview?{available:true,text:String(overview.text??overview.text_blocks?.map((x:any)=>x.snippet??x.text??'').join('\n')??'').slice(0,6000),sources:(Array.isArray(overview.references)?overview.references:[]).map((x:any)=>safeCitation(x.link)).filter(Boolean).slice(0,20)}:null,collectedAt:new Date().toISOString(),provider:'serpapi',method:'Exact-page position matches the path and query; domain position is the best observed position on the same hostname (www equivalent). Subdomains are separate. Positions cover the returned organic sample, not all Google results. Ads, AI Overview citations and AI answer visibility are separate.'};
}
export async function rankKeyword(input:{url:string;keyword:string;country:string;language:string;device:string},fetcher=fetch){
 if(!rankingsConfigured())throw Error('Ranking provider needs an API key and explicit paid-SERP opt-in');
 const endpoint=new URL('https://serpapi.com/search.json');endpoint.search=new URLSearchParams({engine:'google',q:input.keyword,gl:input.country,hl:input.language,device:input.device,api_key:process.env.SERPAPI_API_KEY!}).toString();
 const response=await fetcher(endpoint,{signal:AbortSignal.timeout(45000),redirect:'error'});if(!response.ok){await response.body?.cancel();throw Object.assign(new Error('Ranking provider unavailable'),{httpStatus:response.status});}
 return normalizeRankings(await boundedJSON(response,3000000),input.url);
}
