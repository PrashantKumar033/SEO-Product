import {DatabaseSync,backup} from 'node:sqlite';
import {existsSync,mkdirSync,chmodSync,rmSync,openSync,closeSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {dataDir} from '../src/config.mjs';
const source=join(dataDir,'platform.sqlite'),target=resolve(process.argv[2]||join(dataDir,'backups','platform-'+new Date().toISOString().replace(/[:.]/g,'-')+'.sqlite'));
if(!existsSync(source))throw Error('No source database. Start the local application first.');
if(existsSync(target)||target===source)throw Error('Backup destination must be a new file.');
mkdirSync(resolve(target,'..'),{recursive:true,mode:0o700});
const fd=openSync(target,'wx',0o600);closeSync(fd);const db=new DatabaseSync(source,{readOnly:true});
try{await backup(db,target);chmodSync(target,0o600);const copy=new DatabaseSync(target,{readOnly:true});try{if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||copy.prepare('PRAGMA foreign_key_check').all().length)throw Error('Backup integrity check failed');console.log('Verified database backup created. Contains private account and project data; do not share publicly.');}finally{copy.close();}}catch(e){rmSync(target,{force:true});throw e;}finally{db.close();}
