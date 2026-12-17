'use client';
import { useEffect,useRef } from 'react';
import { ExternalLink,ShieldCheck,X } from 'lucide-react';
type Service={id:string;name:string;settings:{name:string;present:boolean}[];steps:string[];helpUrl:string;lastAttempt:{code:string|null}|null};
export function AdminServiceSetup({service,callbackURL,onClose}:{service:Service;callbackURL:string;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const node=dialog.current;if(node&&!node.open)node.showModal();const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous;};},[]);
 return <dialog ref={dialog} className="admin-setup-dialog" aria-labelledby="admin-setup-title" onClose={onClose} onClick={event=>{if(event.target===dialog.current){const rect=dialog.current.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right)dialog.current.close();}}}>
  <header><div><span className="admin-kicker">CONNECTION SETUP</span><h2 id="admin-setup-title">{service.name} setup</h2></div><button type="button" className="admin-icon-button" aria-label="Close service setup" onClick={()=>dialog.current?.close()}><X size={19}/></button></header>
  <div className="admin-setup-body"><div className="admin-setup-note"><ShieldCheck size={18}/><p>Configure credentials in your private server environment. This screen shows presence only.</p></div><h3>Required server settings</h3><ul className="admin-setting-list">{service.settings.map(setting=><li key={setting.name}><code>{setting.name}</code><span className={setting.present?'present':'missing'}>{setting.present?'Present':'Missing'}</span></li>)}</ul>{service.lastAttempt?.code&&<p className="admin-inline-error">Latest outcome: <code>{service.lastAttempt.code}</code></p>}<h3>Complete the setup</h3><ol className="admin-setup-steps">{service.steps.map((step,index)=><li key={step}><span>{index+1}</span><p>{step}</p></li>)}</ol>{service.id==='search-console'&&<div className="admin-callback"><strong>Google OAuth callback URL</strong><code>{callbackURL}</code></div>}<p className="admin-setup-reminder">Local configuration file: <code>.env.production.local</code>. Restart the relevant services after changing settings.</p></div>
  <footer><a className="button secondary" href={service.helpUrl} target="_blank" rel="noopener noreferrer">Official provider instructions <ExternalLink size={14}/></a><button type="button" className="button" onClick={()=>dialog.current?.close()}>Done</button></footer>
 </dialog>;
}
