'use client';
import { useEffect,useState } from 'react';
import { ArrowRight,ArrowUpRight,Building2,Clock3,History,Play,Plus,ShieldCheck,Users } from 'lucide-react';
import { Alert } from '../../../../packages/ui/src/index';
import { request } from '../lib/client';
import { AdminShell,type AdminUser } from './admin-shell';
import { adminIcons,adminSections } from './admin-nav';
import { StaffManager } from './staff-manager';
import { AdminServices,AdminWorkspaceCatalog,AdminActivityCatalogs } from './admin-services';

type Overview={self:AdminUser;logs:{id:string;action:string;subject:string|null;createdAt:string}[]};
type Totals={users:number;workspaces:number;queued:number;running:number};
const descriptions:Record<string,string>={overview:'A clear view of your people, workspaces and daily operations.',users:'Create customer profiles and help each person get started.',admins:'Give your team the right access. Manage admin credentials in one place.',workspaces:'Manage workspace plans and the services each team can use.',services:'Set clear allowances and create reusable service policies.',activity:'Follow saved jobs, account activity and important changes.'};
const shortcuts:Record<string,string>={users:'Create profiles and manage customer access.',admins:'Manage your trusted platform administrators.',workspaces:'Assign plans and review team permissions.',services:'Configure allowances and access templates.',activity:'Follow jobs and review recorded changes.',connections:'See which services are ready or need setup.'};
function activityName(action:string){return action.replaceAll('_',' ').replace(/\b\w/,letter=>letter.toUpperCase());}
export function Admin({section='overview'}:{section?:string}){
 const [version,setVersion]=useState(0),[data,setData]=useState<Overview|null>(null),[totals,setTotals]=useState<Totals|null>(null),[error,setError]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  void(async()=>{try{
   const options={signal:controller.signal},session=await request<{mustChangePassword:boolean}>('/api/v1/session',undefined,undefined,options);
   if(session.mustChangePassword){window.location.replace('/admin/change-password');return;}
   const result=await request<Overview>('/api/v1/admin',undefined,undefined,options);if(controller.signal.aborted)return;setData(result);
   if(section==='overview'){
    const paths=['users','workspaces','jobs?status=queued','jobs?status=running'];
    const counts=await Promise.all(paths.map(path=>request<{total:number}>(`/api/v1/admin/catalog/${path}${path.includes('?')?'&':'?'}limit=1`,undefined,undefined,options)));
    if(!controller.signal.aborted)setTotals({users:counts[0]!.total,workspaces:counts[1]!.total,queued:counts[2]!.total,running:counts[3]!.total});
   }
  }catch(failure){if(!controller.signal.aborted){if((failure as {status?:number}).status===401){window.location.replace('/admin/login');return;}setError((failure as Error).message);}}})();
  return()=>controller.abort();
 },[section]);
 const superAdmin=data?.self.platformRole==='super_admin',title=section==='overview'?'Overview':adminSections.find(([key])=>key===section)?.[1]??'Administration';
 const shortcutsAvailable=adminSections.filter(([key])=>key!=='overview'&&(superAdmin||!['users','admins','connections'].includes(key)));
 const actions=data&&superAdmin&&['users','admins'].includes(section)?<a className="button" href="#account-create"><Plus size={16}/>{section==='users'?'Create user':'Create admin'}</a>:undefined;
 return <AdminShell user={data?.self??null} section={section} title={title} description={descriptions[section]??''} actions={actions}>
  {error&&<Alert error>{error}</Alert>}
  {!data&&!error&&<div className="admin-loading" role="status"><span className="admin-loading-dot"/>Loading your administration workspace…</div>}
  {data&&<>
   {['users','admins'].includes(section)&&!superAdmin&&<Alert error>Super admin access is required to manage account profiles.</Alert>}
   {section==='overview'&&<>
    <section className="admin-welcome"><div className="admin-welcome-copy"><span className="admin-welcome-label"><ShieldCheck size={15}/>{superAdmin?'YOUR PLATFORM, UNDER CONTROL':'YOUR OPERATIONS WORKSPACE'}</span><h2>Welcome back, {data.self.name.split(' ')[0]}.</h2><p>Give people access. Keep teams moving. See what needs your attention.</p><div className="admin-welcome-actions">{superAdmin&&<a className="button" href="/admin/users"><Plus size={16}/>Create a customer profile</a>}<a href="/admin/workspaces">Manage workspaces <ArrowRight size={16}/></a></div></div><div className="admin-welcome-art" aria-hidden="true"><div className="admin-art-ring"><ShieldCheck size={60}/></div><span className="admin-art-label"><span/>People · Access · Services</span></div></section>
    <div className="admin-stat-grid">{[{label:'Accounts',value:totals?.users,Icon:Users,tone:'blue',href:superAdmin?'/admin/users':'/admin/activity',note:'Customer and staff profiles'},{label:'Workspaces',value:totals?.workspaces,Icon:Building2,tone:'violet',href:'/admin/workspaces',note:'Teams across your platform'},{label:'Waiting scans',value:totals?.queued,Icon:Clock3,tone:'amber',href:'/admin/activity',note:'Website and AI scans in queue'},{label:'Running scans',value:totals?.running,Icon:Play,tone:'green',href:'/admin/activity',note:'Website and AI scans processing'}].map(({label,value,Icon,tone,href,note})=><a href={href} className="admin-stat" key={label}><div><span className={`admin-icon-tile ${tone}`}><Icon size={19}/></span><ArrowUpRight size={16} className="admin-stat-arrow"/></div><strong>{value??'—'}</strong><span>{label}</span><small>{note}</small></a>)}</div>
    <div className="admin-overview-grid"><section className="panel"><div className="admin-section-title"><div><span className="admin-kicker">EVERYDAY ACTIONS</span><h2>Where would you like to go?</h2></div></div><div className="admin-shortcuts">{shortcutsAvailable.map(([key,label])=>{const Icon=adminIcons[key]!;return <a key={key} href={`/admin/${key}`}><span className="admin-shortcut-icon"><Icon size={20}/></span><div><strong>{label}</strong><p>{shortcuts[key]}</p></div><ArrowUpRight size={16}/></a>;})}</div></section>
    <section className="panel admin-activity-preview"><div className="admin-section-title"><div><span className="admin-kicker">LATEST UPDATES</span><h2>Recent activity</h2></div><History size={19}/></div>{data.logs.length?<ol>{data.logs.slice(0,6).map(log=><li key={log.id}><span className="admin-event-dot"/><div><strong>{activityName(log.action)}</strong><time dateTime={log.createdAt}>{new Date(log.createdAt).toLocaleString()}</time></div></li>)}</ol>:<div className="admin-empty"><History size={27}/><h3>No activity recorded yet</h3><p>Account and workspace changes will appear here.</p></div>}<a className="admin-inline-link" href="/admin/activity">View audit trail <ArrowRight size={15}/></a></section></div>
   </>}
   {section==='users'&&superAdmin&&<StaffManager accountType="user" onChanged={()=>setVersion(v=>v+1)}/>}
   {section==='admins'&&superAdmin&&<StaffManager onChanged={()=>setVersion(v=>v+1)}/>}
   {section==='workspaces'&&<AdminWorkspaceCatalog refreshKey={version} superAdmin={!!superAdmin}/>}
   {section==='services'&&<AdminServices onSaved={()=>setVersion(v=>v+1)} superAdmin={!!superAdmin}/>}
   {section==='activity'&&<AdminActivityCatalogs refreshKey={version}/>}
  </>}
 </AdminShell>;
}
