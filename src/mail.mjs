import {appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {dataDir,origin} from './config.mjs';
export function sendLocal(email,subject,path){appendFileSync(join(dataDir,'mail.jsonl'),JSON.stringify({email,subject,url:origin+path,time:new Date().toISOString()})+'\n',{mode:0o600});}
