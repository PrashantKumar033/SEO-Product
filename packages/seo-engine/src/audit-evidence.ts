const categories=['metadata','headings','accessibility','indexing','links','structured-data','security'] as const;
const category=(code:string)=>['https','hsts','nosniff'].includes(code)?'security':code==='h1'?'headings':code==='alt'?'accessibility':code==='canonical'?'indexing':code==='broken-link'?'links':code==='schema-json'?'structured-data':'metadata';
export function auditEvidence(result:Record<string,any>){
 return (result.pages??[]).map((page:any)=>({url:page.url,categories:categories.map(name=>{
  const measured=(result.ruleResults??[]).filter((check:any)=>check.url===page.url&&category(check.code)===name);
  const warnings=(result.issues??[]).filter((issue:any)=>issue.url===page.url&&issue.category===name);
  return {category:name,status:warnings.length?'warning':measured.length?'pass':'not_checked',passed:measured.filter((check:any)=>check.pass).length,checked:measured.length,warnings:warnings.length,checks:measured.map((check:any)=>({code:check.code,status:check.pass?'pass':'warning'})),notes:warnings.map((issue:any)=>({code:issue.code,detail:issue.detail})),scope:name==='indexing'?'Canonical/directive evidence only; Google indexing is not established.':name==='links'?'Only links to URLs visited in this sample can be checked.':name==='structured-data'?'JSON syntax only; rich result eligibility is not checked.':'Observed HTML/response evidence only.'};
 })}));
}
