import {randomBytes,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import {isIP} from 'node:net';
export const secret=()=>randomBytes(32).toString('hex');
export const hash=s=>createHash('sha256').update(s).digest('hex');
export const passwordHash=p=>{const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64).toString('hex')};
export const passwordMatches=(p,h)=>{try{const [s,v]=h.split(':');return timingSafeEqual(Buffer.from(v,'hex'),scryptSync(p,s,64))}catch{return false}};
export const validPassword=p=>typeof p==='string'&&p.length>=12&&p.length<=128;
export const emailOf=v=>String(v||'').trim().toLowerCase();
export const validEmail=v=>v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
export function domainOf(v){const s=String(v||'').trim();if(!s||s.length>2048)throw Error('Enter a valid public website domain.');let u;try{u=new URL(/^[a-z][a-z\d+.-]*:/i.test(s)?s:'https://'+s)}catch{throw Error('Enter a valid website URL.')}const h=u.hostname.toLowerCase().replace(/\.$/,'');if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||isIP(h)||h.includes(':')||!h.includes('.')||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(h)||/\.(localhost|local|internal|test|invalid|onion|lan|home|arpa)$/.test(h))throw Error('Only public HTTP(S) domain names are accepted.');return h}
export const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function cookies(req){return Object.fromEntries((req.headers.cookie||'').split(';').map(x=>x.trim().split('=')).filter(x=>x.length===2))}
