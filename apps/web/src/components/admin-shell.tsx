'use client';
import { useEffect,useRef,useState,type ReactNode } from 'react';
import { ArrowUpRight,ChevronRight,LogOut,Menu,ShieldCheck,UserRound,X } from 'lucide-react';
import { Alert,Brand } from '../../../../packages/ui/src/index';
import { AdminNav,adminSections } from './admin-nav';
import { request } from '../lib/client';
import './admin-console.css';

export type AdminUser={name:string;platformRole:string};
export function AdminShell({section,title,description,user,actions,children}:{section:string;title:string;description:string;user:AdminUser|null;actions?:ReactNode;children:ReactNode}){
 const [open,setOpen]=useState(false),[leaving,setLeaving]=useState(false),[error,setError]=useState('');
 const menu=useRef<HTMLButtonElement>(null),drawer=useRef<HTMLElement>(null),superAdmin=user?.platformRole==='super_admin';
 const sectionName=adminSections.find(([key])=>key===section)?.[1]??'Overview';
 useEffect(()=>{
  if(!open)return;const previous=document.body.style.overflow;document.body.style.overflow='hidden';
  drawer.current?.querySelector<HTMLButtonElement>('button')?.focus();
  const resize=()=>{if(window.innerWidth>1023)setOpen(false);};window.addEventListener('resize',resize);
  return()=>{document.body.style.overflow=previous;window.removeEventListener('resize',resize);menu.current?.focus();};
 },[open]);
 async function signOut(){setLeaving(true);setError('');try{await request('/api/auth/sign-out',{});window.location.assign('/admin/login');}catch(failure){setError((failure as Error).message);setLeaving(false);}}
 return <div className="admin-console" data-product="audit">
  {open&&<button className="admin-scrim" aria-label="Dismiss navigation" onClick={()=>setOpen(false)}/>}
  <aside className="admin-sidebar" id="admin-navigation" data-open={open} ref={drawer} role={open?'dialog':undefined} aria-modal={open?true:undefined} aria-label="Administration navigation" onKeyDown={event=>{
   if(event.key==='Escape'){setOpen(false);return;}if(!open||event.key!=='Tab')return;
   const focusable=drawer.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled])');if(!focusable?.length)return;const first=focusable[0],last=focusable[focusable.length-1];
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }}>
   <div className="admin-sidebar-brand"><Brand product="audit"/><button className="admin-icon-button admin-mobile-close" onClick={()=>setOpen(false)} aria-label="Close navigation"><X size={20}/></button><span className="admin-console-tag"><ShieldCheck size={12}/> ADMIN CONSOLE</span></div>
   <div className="admin-sidebar-scroll"><AdminNav section={section} superAdmin={!!superAdmin} onNavigate={()=>setOpen(false)}/><div className="admin-sidebar-note"><ShieldCheck size={19}/><div><strong>Access you control</strong><p>{superAdmin?'Manage people, permissions and connected services.':'Review operations and workspace plans.'}</p></div></div></div>
   <div className="admin-sidebar-footer"><div className="admin-person"><span className="admin-avatar">{user?.name?.slice(0,1).toUpperCase()??'A'}</span><div><strong>{user?.name??'Administration'}</strong><span>{superAdmin?'Super admin':user?'Platform admin':'Checking session…'}</span></div><a className="admin-account-link" href="/account" aria-label="Account settings"><UserRound size={17}/></a></div><button className="admin-signout" disabled={leaving} onClick={()=>void signOut()}><LogOut size={16}/>{leaving?'Signing out…':'Log out'}</button></div>
  </aside>
  <div className="admin-main-column"><header className="admin-topbar"><div className="admin-breadcrumb"><button ref={menu} type="button" className="admin-icon-button admin-mobile-menu" aria-label="Open navigation" aria-controls="admin-navigation" aria-expanded={open} onClick={()=>setOpen(true)}><Menu size={21}/></button><span>Administration</span><ChevronRight size={14}/><strong>{sectionName}</strong></div><div className="admin-topbar-actions">{user&&<span className="admin-role-pill"><ShieldCheck size={13}/>{superAdmin?'Super admin':'Platform admin'}</span>}<a href="/app/audit" className="admin-workspace-link">Open workspace <ArrowUpRight size={15}/></a></div></header>
   <main id="main" className="admin-content"><div className="admin-page-heading"><div><div className="admin-kicker">WORKSPACE CONTROL</div><h1>{title}</h1><p>{description}</p></div>{actions&&<div className="admin-heading-actions">{actions}</div>}</div>{error&&<Alert error>{error}</Alert>}{children}<footer className="admin-page-footer"><span>iTSoftExpert · Search Intelligence</span><span>People. Permissions. Performance.</span></footer></main>
  </div>
 </div>;
}
