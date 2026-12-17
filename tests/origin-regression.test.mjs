import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import http from 'node:http';
test('browser form origin handling preserves CSRF and denies cross-origin submissions',async()=>{
 const data=mkdtempSync(join(tmpdir(),'origin-regression-'));const port=32197,base=`http://127.0.0.1:${port}`;
 const child=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,PORT:String(port),DATA_DIR:data,NODE_ENV:'test'},stdio:'ignore'});
 try{
  let ready=false;for(let i=0;i<60;i++){try{if((await fetch(base+'/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,100))}assert(ready,'server ready');
  function request(method,path,headers={},body=''){return new Promise((resolve,reject)=>{const req=http.request(base+path,{method,headers},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:text}));});req.on('error',reject);req.end(body)})}
  const page=await request('GET','/register');assert.equal(page.status,200);assert.equal(page.headers['referrer-policy'],'same-origin');const cookie=page.headers['set-cookie'][0].split(';')[0];const csrf=page.body.match(/name="csrf" value="([a-f0-9]+)"/)[1];let n=0;
  const post=(headers={},token=csrf)=>request('POST','/register',{'content-type':'application/x-www-form-urlencoded',cookie,...headers},new URLSearchParams({csrf:token,product:'audit',name:'QA user',email:`qa${++n}@example.com`,password:'long-password-123'}).toString());
  for(const h of [{origin:base},{origin:base,'sec-fetch-site':'same-origin'},{origin:'null','sec-fetch-site':'same-origin'},{'sec-fetch-site':'same-origin'},{host:`localhost:${port}`,origin:`http://localhost:${port}`,'sec-fetch-site':'same-origin'}])assert.equal((await post(h)).status,200,JSON.stringify(h));
  for(const h of [{origin:'https://evil.example','sec-fetch-site':'cross-site'},{origin:'null','sec-fetch-site':'cross-site'},{origin:'null','sec-fetch-site':'same-site'},{origin:'null'},{},{origin:`http://localhost:${port}`},{origin:base,'sec-fetch-site':'cross-site'},{origin:'https://evil.example','sec-fetch-site':'same-origin'}]){const r=await post(h);assert.equal(r.status,403,JSON.stringify(h));assert.match(r.body,/Request origin rejected/)}
  const invalid=await post({origin:'null','sec-fetch-site':'same-origin'},'invalid');assert.equal(invalid.status,403);assert.match(invalid.body,/Invalid or expired form/);
 }finally{child.kill();await new Promise(r=>child.once('exit',r));rmSync(data,{recursive:true,force:true})}
});
