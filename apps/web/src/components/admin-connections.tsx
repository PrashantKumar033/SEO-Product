'use client';
import { useEffect,useRef,useState } from 'react';
import { Activity,ArrowUpRight,Bot,Check,CheckCircle2,ChevronDown,CircleHelp,Clock3,Database,ExternalLink,Gauge,Globe2,Info,Layers3,Pause,RefreshCw,Search,Server,Settings2,Sparkles,Zap,type LucideIcon } from 'lucide-react';
import { Alert,Button } from '../../../../packages/ui/src/index';
import { request } from '../lib/client';
import { AdminServiceSetup } from './admin-service-setup';
import { AdminShell,type AdminUser } from './admin-shell';

type Attempt={status:string;operation:string;provider:string;code:string|null;startedAt:string;finishedAt:string|null};
type Service={id:string;name:string;configured:boolean;enabled:boolean;ready:boolean;settings:{name:string;present:boolean}[];steps:string[];helpUrl:string;lastAttempt:Attempt|null;lastSuccess:Attempt|null};
type Settings={checkedAt:string;health:Record<string,string>;services:Service[];budgets:{kind:string;name:string;limit:number;admitted:number;execution:number}[];resetsAt:string;callbackURL:string;scope:string};
type Filter='all'|'ready'|'setup'|'paused';
const serviceUI:Record<string,{Icon:LucideIcon;tone:string;description:string}>={
 'gemini-text':{Icon:Sparkles,tone:'violet',description:'Explain audit findings and improve page content.'},
 'gemini-visibility':{Icon:Globe2,tone:'blue',description:'Find your brand in AI answers with web sources.'},
 pagespeed:{Icon:Zap,tone:'amber',description:'Measure website speed on mobile and desktop.'},
 'search-console':{Icon:Gauge,tone:'green',description:'Read recorded search performance and indexing data.'},
 rankings:{Icon:Search,tone:'blue',description:'Check page and domain positions in organic results.'},
 openai:{Icon:Bot,tone:'green',description:'Optional AI explanations and answer visibility.'},
 perplexity:{Icon:Layers3,tone:'violet',description:'Optional AI answers with citation evidence.'}
};
const date=(value:string)=>new Date(value).toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
function state(service:Service):Filter{return !service.enabled?'paused':service.ready?'ready':'setup';}
function BudgetMeter({used,limit,label}:{used:number;limit:number;label:string}){return <div className="admin-budget-meter"><div><span>{used.toLocaleString()} <small>/ {limit.toLocaleString()}</small></span><small>{limit===0?'Disabled':used>=limit?'Limit reached':'Reserved'}</small></div><progress aria-label={label} value={Math.min(used,Math.max(limit,1))} max={Math.max(limit,1)}/></div>;}
export function AdminConnections(){
 const [data,setData]=useState<Settings|null>(null),[user,setUser]=useState<AdminUser|null>(null),[filter,setFilter]=useState<Filter>('all'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const active=useRef<AbortController|null>(null);
 const [setupService,setSetupService]=useState<Service|null>(null);
 async function load(){
  active.current?.abort();const controller=new AbortController();active.current=controller;setBusy(true);setError('');
  try{
   const options={signal:controller.signal},session=await request<AdminUser&{mustChangePassword:boolean}>('/api/v1/session',undefined,undefined,options);
   if(controller.signal.aborted)return;setUser(session);
   if(session.mustChangePassword){window.location.replace('/admin/change-password');return;}
   if(session.platformRole!=='super_admin'){setData(null);setError('Only the super admin can view connection settings.');return;}
   const result=await request<Settings>('/api/v1/admin/connections',undefined,undefined,options);if(!controller.signal.aborted)setData(result);
  }catch(failure){if(!controller.signal.aborted){if([401,403].includes((failure as {status?:number}).status??0))setData(null);setError((failure as Error).message);}}finally{if(!controller.signal.aborted)setBusy(false);}
 }
 useEffect(()=>{void load();return()=>active.current?.abort();},[]);
 const services=data?.services??[],ready=services.filter(s=>state(s)==='ready').length,setup=services.filter(s=>state(s)==='setup').length,paused=services.filter(s=>state(s)==='paused').length;
 const healthy=Object.values(data?.health??{}).filter(value=>value==='ok').length,healthCount=Object.keys(data?.health??{}).length;
 const visible=services.filter(service=>filter==='all'||state(service)===filter);
 return <AdminShell user={user} section="connections" title="Connections & service setup" description="Connect your tools. Know what’s ready and what needs attention." actions={<Button type="button" className="secondary" disabled={busy} onClick={()=>void load()}><RefreshCw size={16} className={busy?'is-spinning':''}/>{busy?'Checking local status...':'Refresh setup status'}</Button>}>
  {error&&<Alert error>{error}</Alert>}
  {!data&&busy&&<div className="admin-loading" role="status"><span className="admin-loading-dot"/>Reading configuration and saved service history…</div>}
  {data&&<>
   <div className="admin-stat-grid" aria-label="Connection summary">{[{label:'Ready to request',value:ready,Icon:CheckCircle2,tone:'green',note:'Configured and enabled',key:'ready'},{label:'Needs setup',value:setup,Icon:Settings2,tone:'amber',note:'Review missing settings',key:'setup'},{label:'Opt-in disabled',value:paused,Icon:Pause,tone:'slate',note:'Optional services paused',key:'paused'}].map(({label,value,Icon,tone,note,key})=><button type="button" className="admin-stat" key={key} onClick={()=>setFilter(key as Filter)} aria-label={`Show ${label.toLowerCase()} services`}><div><span className={`admin-icon-tile ${tone}`}><Icon size={19}/></span><ArrowUpRight size={16} className="admin-stat-arrow"/></div><strong>{value}</strong><span>{label}</span><small>{note}</small></button>)}<div className="admin-stat"><div><span className="admin-icon-tile blue"><Server size={19}/></span><span className={`admin-status-dot ${healthy===healthCount?'green':'amber'}`}/></div><strong>{healthy}<small> / {healthCount}</small></strong><span>Application services</span><small>{healthy===healthCount?'All local services available':'Review service health below'}</small></div></div>
   <section className="admin-health-strip" aria-label="Application services"><div className="admin-health-title"><Activity size={17}/><strong>System health</strong></div><div className="admin-health-items">{Object.entries(data.health).map(([name,status])=>{const Icon=name==='database'?Database:name==='redis'?Layers3:Server;return <span key={name}><Icon size={15}/>{name==='redis'?'Queue':name==='worker'?'Worker':'Database'}<span className={`admin-status-dot ${status==='ok'?'green':'red'}`}/><strong>{status==='ok'?'Available':'Unavailable'}</strong></span>;})}</div><span className="admin-last-refresh"><Clock3 size={13}/>Read {date(data.checkedAt)}</span></section>
   <section className="admin-service-section"><div className="admin-section-title"><div><h2>Connected services</h2><p>Configuration and recorded outcomes at a glance.</p></div><span className="admin-count-pill">{services.length} services</span></div><div className="admin-service-filters" role="group" aria-label="Filter connections">{([{id:'all',label:'All services',count:services.length},{id:'ready',label:'Ready',count:ready},{id:'setup',label:'Needs setup',count:setup},{id:'paused',label:'Paused',count:paused}] as const).map(item=><button type="button" key={item.id} aria-pressed={filter===item.id} onClick={()=>setFilter(item.id)}>{item.label}<span>{item.count}</span></button>)}</div>
    <div className="admin-connection-grid">{visible.map(service=>{
     const meta=serviceUI[service.id]??{Icon:Bot,tone:'slate',description:'Review configuration and saved service outcomes.'},Icon=meta.Icon,status=state(service),missing=service.settings.filter(s=>!s.present).length;
     return <section className="admin-provider-card" key={service.id} aria-labelledby={`connection-${service.id}`}><div className="admin-provider-top"><span className={`admin-icon-tile ${meta.tone}`}><Icon size={22}/></span><span className={`admin-status-pill ${status}`}><span/>{status==='ready'?'Ready to request':status==='paused'?'Opt-in disabled':'Setup needed'}</span></div><h3 id={`connection-${service.id}`}>{service.name}</h3><p className="admin-provider-description">{meta.description}</p><div className={`admin-config-line ${missing?'needs-attention':''}`}>{missing?<CircleHelp size={14}/>:<Check size={14}/>}<span>Configuration: {service.configured?'Present':'Incomplete'} · {missing?`${missing} setting${missing===1?'':'s'} missing`:`${service.settings.length} settings present`}</span></div><dl className="admin-provider-history"><div><dt>Last attempt</dt><dd>{service.lastAttempt?<><span className={`admin-attempt-state ${service.lastAttempt.status}`}>{service.lastAttempt.status}</span><time dateTime={service.lastAttempt.startedAt}>{date(service.lastAttempt.startedAt)}</time></>:<span className="admin-muted">No tracked attempt recorded</span>}</dd></div><div><dt>Last recorded success</dt><dd>{service.lastSuccess?<time dateTime={service.lastSuccess.finishedAt??service.lastSuccess.startedAt}>{date(service.lastSuccess.finishedAt??service.lastSuccess.startedAt)}</time>:<span className="admin-muted">Not verified</span>}</dd></div></dl>
      <div className="admin-provider-actions"><button type="button" aria-haspopup="dialog" onClick={()=>setSetupService(service)}>Setup instructions <ArrowUpRight size={14}/></button><a className="admin-provider-docs" href={service.helpUrl} target="_blank" rel="noopener noreferrer" aria-label={`${service.name}: official provider instructions`}><ExternalLink size={14}/></a></div>
     </section>;
    })}</div>{!visible.length&&<div className="panel admin-empty"><CheckCircle2 size={28}/><h3>No services in this group</h3><p>Choose another filter to review your connections.</p><Button className="secondary" onClick={()=>setFilter('all')}>Show all services</Button></div>}<div className="admin-context-note"><Info size={16}/><p>“Ready” means configured and enabled. Live provider quota is confirmed only by an actual request; recorded successes are historical.</p></div>
   </section>
   <section className="panel admin-budgets"><div className="admin-section-title"><div><span className="admin-kicker">USAGE CONTROLS</span><h2>Shared daily request limits</h2><p>Admission and processing counters are separate. They are not added together.</p></div><a className="admin-inline-link" href="/admin/services#plan-limits">Manage allowances <ArrowUpRight size={15}/></a></div><div className="admin-budget-table"><table><thead><tr><th scope="col">Service</th><th scope="col">At admission</th><th scope="col">Before processing</th></tr></thead><tbody>{data.budgets.map(budget=><tr key={budget.kind}><th scope="row">{budget.kind==='ai'?'AI services':budget.kind==='pagespeed'?'Website speed':budget.kind==='rankings'?'Keyword positions':'Search Console'}<small>{budget.limit.toLocaleString()} requests per day</small></th>{budget.kind==='searchconsole'?<td colSpan={2} data-label="API request time"><BudgetMeter used={budget.admitted} limit={budget.limit} label="Search Console API request reservations"/><span className="admin-single-counter">One shared counter at API-request time</span></td>:<><td data-label="At admission"><BudgetMeter used={budget.admitted} limit={budget.limit} label={`${budget.name}: at admission`}/></td><td data-label="Before processing"><BudgetMeter used={budget.execution} limit={budget.limit} label={`${budget.name}: before processing`}/></td></>}</tr>)}</tbody></table></div><div className="admin-budget-footer"><span><Clock3 size={14}/>Resets {new Date(data.resetsAt).toLocaleString('en-IN',{timeZone:'UTC',timeZoneName:'short'})}</span><span>Workspace credits and provider account quotas are separate.</span></div></section>
   <details className="admin-status-method"><summary><Info size={15}/>How this status is checked <ChevronDown size={14}/></summary><p>{data.scope}</p></details>
  </>}{setupService&&data&&<AdminServiceSetup service={setupService} callbackURL={data.callbackURL} onClose={()=>setSetupService(null)}/>}
 </AdminShell>;
}
