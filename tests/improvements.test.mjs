import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePerformance} from '../src/performance-result.mjs';
import {compareAudits} from '../src/audit-comparison.mjs';
import {analyze} from '../src/seo.mjs';
test('speed evidence keeps lab timings, opportunity resources and page/origin field data separate',()=>{
 const fixture={lighthouseResult:{finalUrl:'https://example.com/service',fetchTime:'2026-12-07T01:00:00Z',categories:Object.fromEntries(['performance','accessibility','seo','best-practices'].map(k=>[k,{score:.8}])),audits:{'largest-contentful-paint':{id:'largest-contentful-paint',numericValue:2345,displayValue:'2.3 s'},'total-blocking-time':{id:'total-blocking-time',numericValue:123,displayValue:'123 ms'},'render-blocking-insight':{id:'render-blocking-insight',score:0,title:'Render blocking',description:'Review blocking CSS',details:{type:'opportunity',overallSavingsMs:350,items:[{url:'https://example.com/a.css',wastedMs:150}]}},'cumulative-layout-shift':{numericValue:.02}}},loadingExperience:{id:'https://example.com/service',metrics:{INTERACTION_TO_NEXT_PAINT:{percentile:180}}},originLoadingExperience:{metrics:{LARGEST_CONTENTFUL_PAINT_MS:{percentile:2600}}}};
 const result=normalizePerformance(fixture);assert.equal(result.metrics.find(x=>x.label==='TBT').value,123);assert(!result.metrics.some(x=>x.label==='INP'));assert.equal(result.diagnostics[0].resources[0].url,'https://example.com/a.css');assert.equal(result.diagnostics[0].savingsMs,350);assert.equal(result.testedUrl,'https://example.com/service');assert.equal(result.field.INTERACTION_TO_NEXT_PAINT.percentile,180);assert.equal(result.originField.LARGEST_CONTENTFUL_PAINT_MS.percentile,2600);
});
test('issue comparisons never resolve unvisited pages or mix rule versions/source types',()=>{
 const issue=(code,url)=>({code,url,severity:'medium',detail:'Evidence',fix:'Review'}),before={scoringVersion:'html-v2',pages:[{url:'a'},{url:'b'}],issues:[issue('title','a'),issue('alt','b')]},after={scoringVersion:'html-v2',pages:[{url:'a'},{url:'c'}],issues:[issue('description','a'),issue('h1','c')]};
 const result=compareAudits(after,before);assert.equal(result.sharedPages,1);assert.equal(result.excludedPages,2);assert.deepEqual(result.resolved.map(x=>x.code),['title']);assert.deepEqual(result.new.map(x=>x.code),['description']);assert.equal(compareAudits({...after,scoringVersion:'html-v3'},before).comparable,false);assert.equal(compareAudits({...after,pastedHTML:true},before).comparable,false);
});
test('new image, canonical and mixed-content evidence stays advisory and labels security findings',()=>{
 const page={url:'https://example.com/',title:'Example',description:'Example service',headings:[['h1','Example']],missingAlt:0,viewport:true,lang:'en',schemaInvalid:0,canonical:'https://example.com/'};
 const before=analyze({pages:[page],errors:[]}),after=analyze({pages:[{...page,canonicalCount:2,imageDetails:[{src:'https://example.com/image.png',alt:'',width:null,height:null}],mixedContent:[{tag:'script',url:'http://example.com/a.js'}]}],errors:[]});
 assert.equal(before.score,after.score);assert.equal(after.issues.find(x=>x.code==='mixed-content-review').category,'security');assert(after.issues.filter(x=>x.code.endsWith('review')).every(x=>x.severity==='info'));
});
