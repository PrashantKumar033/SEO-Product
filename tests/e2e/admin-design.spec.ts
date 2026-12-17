import { test,expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { hashPassword } from 'better-auth/crypto';
import { createDatabase } from '../../packages/database/src/index.js';
import { Platform } from '../../apps/api/src/platform.js';
import { environment } from '../../packages/contracts/src/index.js';
import { expectCompactSpacing } from './ui-helpers';
const origin=process.env.AUDIT_ORIGIN!;
test.use({actionTimeout:15000});

test('admin design supports every section, connection filters, mobile keyboard navigation and compact spacing',async({page})=>{
 const db=createDatabase(),suffix=randomBytes(6).toString('hex'),password='Admin-design-fixture-123',errors:string[]=[];
 let rootId='';
 try{
  const user=await db.user.create({data:{email:`design-${suffix}@example.com`,name:'Alex Morgan',emailVerified:true,platformRole:'super_admin',platformAdmin:true}});rootId=user.id;
  await db.account.create({data:{userId:user.id,accountId:user.id,providerId:'credential',password:await hashPassword(password)}});
  const platform=new Platform(db,environment.parse(process.env)),workspace=await platform.createWorkspace(user,{name:'Design review team'});await platform.createProject(user,{workspaceId:workspace.id,domain:'example.com',brand:'Example'});
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${origin}/admin/login`);
  const signedIn=await page.evaluate(async({email,password})=>{const csrf=await fetch('/api/v1/csrf');const response=await fetch('/api/auth/sign-in/email',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':(await csrf.json()).token},body:JSON.stringify({email,password})});return response.status;},{email:user.email,password});expect(signedIn).toBe(200);
  mkdirSync('screenshots/admin-redesign',{recursive:true});
  const checks=[['','Overview'],['connections','Connections & service setup'],['users','Customer profiles'],['admins','Admin accounts'],['workspaces','Workspaces & plans'],['services','Limits & services'],['activity','Jobs & audit trail']];
  for(const [section,title] of checks){
   await page.setViewportSize({width:1440,height:1000});await page.goto(`${origin}/admin${section?`/${section}`:''}`);await expect(page.getByRole('heading',{name:title!,exact:true,level:1})).toBeVisible();await expect(page.locator('.admin-person strong')).toHaveText('Alex Morgan');
   if(section==='services')await page.locator('.admin-plan').first().locator('summary').click();
   if(section==='workspaces'){const row=page.getByRole('row').filter({hasText:'Design review team'});await row.locator('summary').click();}
   if(section==='connections'){await expect(page.locator('.admin-provider-card')).toHaveCount(7);await page.locator('.admin-provider-card').filter({has:page.getByRole('heading',{name:'Website speed',exact:true})}).getByRole('button',{name:'Setup instructions',exact:true}).click();await expect(page.getByRole('dialog',{name:'Website speed setup',exact:true})).toContainText('PAGESPEED_API_KEY');await expectCompactSpacing(page);await page.getByRole('button',{name:'Close service setup',exact:true}).click();}
   for(const width of [360,390,768,1024,1440,1920]){
    await page.setViewportSize({width,height:1000});await expectCompactSpacing(page);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(await page.locator('h1').evaluate(element=>parseFloat(getComputedStyle(element).fontSize))).toBeLessThanOrEqual(32);
    if((width===1440||width===390)&&['','connections','users'].includes(section!))await page.screenshot({path:`screenshots/admin-redesign/${section||'overview'}-${width}.png`,fullPage:true,animations:'disabled'});
   }
  }
  await page.setViewportSize({width:390,height:900});await page.getByRole('button',{name:'Open navigation',exact:true}).click();await expect(page.getByRole('dialog',{name:'Administration navigation'})).toBeVisible();await expectCompactSpacing(page);await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Open navigation',exact:true})).toBeFocused();
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.getByRole('navigation',{name:'Administration sections'}).getByRole('link',{name:'Connections & setup',exact:true}).click();await expect(page.getByRole('heading',{name:'Connections & service setup',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Open navigation'})).toHaveAttribute('aria-expanded','false');
  const attempts=await db.providerAttempt.count(),budgets=await db.providerBudgetReservation.count();
  const data=await page.evaluate(async()=>await(await fetch('/api/v1/admin/connections')).json());
  await page.getByRole('button',{name:'Show ready to request services',exact:true}).click();expect(await page.locator('.admin-provider-card').count()).toBe(data.services.filter((s:any)=>s.enabled&&s.ready).length);
  await page.getByRole('group',{name:'Filter connections'}).getByRole('button',{name:/All services/}).click();await expect(page.locator('.admin-provider-card')).toHaveCount(7);
  await page.locator('.admin-provider-card').filter({has:page.getByRole('heading',{name:'Google Search Console',exact:true})}).getByRole('button',{name:'Setup instructions',exact:true}).click();await expectCompactSpacing(page);await expect(page.getByRole('dialog')).toContainText('Google OAuth callback URL');await page.screenshot({path:'screenshots/admin-redesign/setup-drawer-390.png',fullPage:false});await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await page.getByRole('button',{name:'Refresh setup status',exact:true}).click();await expect(page.getByRole('button',{name:'Refresh setup status',exact:true})).toBeEnabled();expect(await db.providerAttempt.count()).toBe(attempts);expect(await db.providerBudgetReservation.count()).toBe(budgets);expect(errors).toEqual([]);
 }finally{
  // The test database is discarded by the harness; remove the staff role before later bootstrap tests.
  if(rootId)await db.user.update({where:{id:rootId},data:{platformRole:'user',platformAdmin:false}});await db.$disconnect();
 }
});
