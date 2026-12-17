const key=issue=>`${issue.code}|${issue.url}`;
export function auditScopesMatch(left,right){if(!left?.scoringVersion||left.scoringVersion!==right?.scoringVersion||Boolean(left.pastedHTML)!==Boolean(right.pastedHTML))return false;const urls=value=>[...new Set((value.pages??[]).map(page=>page.url))].sort();const a=urls(left),b=urls(right);return a.length>0&&JSON.stringify(a)===JSON.stringify(b);}
export function compareAudits(current,previous){
 if(!previous)return {comparable:false,reason:'Run another compatible scan to compare findings.',new:[],resolved:[],recurring:[]};
 if(!current?.scoringVersion||current.scoringVersion!==previous.scoringVersion)return {comparable:false,reason:'Rule versions differ; these results are not compared.',new:[],resolved:[],recurring:[]};
 if(Boolean(current.pastedHTML)!==Boolean(previous.pastedHTML))return {comparable:false,reason:'Pasted HTML and live-page results have different evidence sources.',new:[],resolved:[],recurring:[]};
 const now=new Set((current.pages??[]).map(p=>p.url)),before=new Set((previous.pages??[]).map(p=>p.url)),common=new Set([...now].filter(url=>before.has(url)));
 if(!common.size)return {comparable:false,reason:'No pages were checked in both samples.',new:[],resolved:[],recurring:[]};
 const left=new Map((current.issues??[]).filter(x=>common.has(x.url)).map(x=>[key(x),x])),right=new Map((previous.issues??[]).filter(x=>common.has(x.url)).map(x=>[key(x),x]));
 return {comparable:true,reason:'Compares issue code and page URL only on pages observed in both samples. Text/count changes within the same issue are recurring.',sharedPages:common.size,excludedPages:new Set([...now,...before].filter(url=>!common.has(url))).size,new:[...left].filter(([id])=>!right.has(id)).map(([,x])=>x),resolved:[...right].filter(([id])=>!left.has(id)).map(([,x])=>x),recurring:[...left].filter(([id])=>right.has(id)).map(([,x])=>x)};
}
