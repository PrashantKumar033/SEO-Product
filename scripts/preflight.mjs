import {spawnSync} from 'node:child_process';
import {Resolver} from 'node:dns/promises';
import {existsSync} from 'node:fs';
import {dataDir} from '../src/config.mjs';
import {join} from 'node:path';
const rows=[];const add=(name,status,detail)=>rows.push({name,status,detail});
function command(name,cmd,args){const r=spawnSync(cmd,args,{encoding:'utf8',timeout:5000,windowsHide:true});add(name,r.status===0?'PASS':'BLOCKED',r.status===0?'Executable check succeeded':'Unavailable or failed');}
const [major,minor]=process.versions.node.split('.').map(Number);add('Node.js',major>22||major===22&&minor>=13?'PASS':'BLOCKED',process.versions.node);
command('Python',process.env.PYTHON_BIN||(process.platform==='win32'?'python':'python3'),['--version']);command('Docker',['win32'].includes(process.platform)?'docker.exe':'docker',['--version']);command('Docker Compose','docker',['compose','version']);
add('Local database',existsSync(join(dataDir,'platform.sqlite'))?'PASS':'NOT_INITIALIZED','Existing database presence only');
for(const [name,keys] of Object.entries({OpenAI:['OPENAI_API_KEY','OPENAI_MODEL'],Gemini:['GEMINI_API_KEY','GEMINI_MODEL'],Perplexity:['PERPLEXITY_API_KEY','PERPLEXITY_MODEL'],PageSpeed:['PAGESPEED_API_KEY'],Stripe:['STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','STRIPE_PRICE_STARTER','STRIPE_PRICE_PROFESSIONAL','STRIPE_PRICE_AGENCY']})){const missing=keys.filter(k=>!process.env[k]);const invalid=name==='Stripe'&&process.env.STRIPE_SECRET_KEY&&!/^sk_test_/.test(process.env.STRIPE_SECRET_KEY);add(name,invalid?'BLOCKED':missing.length?'NOT_CONFIGURED':'CONFIGURED',invalid?'Only a test-mode key is permitted':missing.length?(name==='PageSpeed'?'Key optional; live quota check required':'Missing: '+missing.join(', ')):'Presence only; not live verified');}
for(const name of ['MAX_DAILY_AI_REQUESTS','MAX_DAILY_PAGESPEED_REQUESTS']){const n=Number(process.env[name]??10);add(name,Number.isSafeInteger(n)&&n>=0&&n<=10000?'PASS':'BLOCKED','Local request count limit, not monetary cap');}
if(process.argv.includes('--dns')){const resolver=new Resolver({timeout:2000,tries:1});for(const host of ['registry.npmjs.org','api.openai.com','generativelanguage.googleapis.com','api.perplexity.ai','www.googleapis.com','api.stripe.com'])try{await resolver.resolve4(host);add('DNS '+host,'PASS','DNS lookup only')}catch{add('DNS '+host,'BLOCKED','DNS failed');}}
add('Public deployment','BLOCKED','Local beta retains loopback and production guard; target stack and production acceptance outstanding');console.log(JSON.stringify({time:new Date().toISOString(),checks:rows},null,2));if(rows.some(r=>r.status==='BLOCKED'))process.exitCode=1;
