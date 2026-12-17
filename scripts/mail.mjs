import {readFileSync} from 'node:fs';import {join} from 'node:path';import {dataDir} from '../src/config.mjs';
try{console.log(readFileSync(join(dataDir,'mail.jsonl'),'utf8').trim().split('\n').slice(-20).map(s=>{const m=JSON.parse(s);return `${m.time} | ${m.email} | ${m.subject}\n${m.url}`}).join('\n\n'))}catch{console.log('No local email yet. Register first.')}
