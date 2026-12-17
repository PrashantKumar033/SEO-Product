"""Render actual SSR templates offline, without server navigation. Optional Python Playwright + Chromium."""
import os, subprocess, shutil, json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
out=Path(os.getenv('BROWSER_SCREENSHOTS',str(root/'screenshots')));out.mkdir(parents=True,exist_ok=True)
css=(root/'public/style.css').read_text();js=(root/'public/app.js').read_text()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium') or shutil.which('google-chrome'),headless=True,args=['--no-sandbox'])
    page=browser.new_page(reduced_motion='reduce');errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
    n=0
    for product in ['audit','visibility']:
        for mode in ['home','dashboard','report']:
            audit_fixture={'pages':[{'url':'https://example.com/','status':200,'title':'Example homepage','words':120,'bytes':5400,'fetchMs':210}],'errors':[],'attempted':1,'truncated':False,'scope':'QA FIXTURE — illustrative, not a live scan','score':83,'issues':[{'severity':'medium','detail':'Missing description','url':'https://example.com/','fix':'Write a unique description.'}],'checks':6,'passed':5,'scoreMethod':'Test fixture'}
            visibility_fixture={'brands':[{'brand':'Example','domain':'example.com','mentions':1,'citations':1,'visibility':50},{'brand':'Other','domain':'other.com','mentions':2,'citations':1,'visibility':100}],'discovery':2,'successful':2,'failed':0,'branded':0,'providerStats':[{'provider':'fixture','samples':2,'mentions':1,'visibility':50}],'responses':[{'provider':'fixture','kind':'discovery','prompt':'Find an example','status':'completed','model':'fixture','text':'Example and Other','citations':['https://example.com/']}],'method':'QA FIXTURE — illustrative, not live provider data'}
            fixture=audit_fixture if product=='audit' else visibility_fixture
            data={'p':product,'user':{'name':'QA tester'},'workspace':{'id':'w','name':'Agency','role':'owner'},'workspaces':[{'id':'w','name':'Agency'}],'projects':[],'project':{'id':'project-1','domain':'example.com','brand':'Example','role':'owner'},'csrf':'example','analysis':{'runs':[{'id':'fixture','status':'completed','created':'2026-12-01','result':fixture}] if mode=='report' else [],'quota':{'plan':'starter','used':0,'limit':30,'pages':10},'tracking':{'prompts':[],'providers':[],'competitors':[],'region':'India','language':'English'},'providers':[]},'section':'reports' if mode=='report' else 'overview'}
            code="import {home,dashboard} from './src/views.mjs'; console.log("+(f"home({product!r},null)" if mode=='home' else 'dashboard('+json.dumps(data)+')')+")"
            html=subprocess.check_output(['node','--input-type=module','-e',code],cwd=root,text=True).replace('<link rel="stylesheet" href="/assets/style.css">','<style>'+css+'</style>').replace('<script src="/assets/app.js" defer></script>','')
            for width in [360,390,768,1024,1440]:
                page.set_viewport_size({'width':width,'height':1000});page.set_content(html,wait_until='load');page.add_script_tag(content=js);assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),f'Overflow {product} {mode} {width}'
                if width==1440 or (width==390 and mode=='home'): page.screenshot(path=str(out/f'{product}-{mode}-{width}.png'),full_page=False,animations='disabled')
                if width==390 and mode=='home':page.locator('.mobile-menu').click();assert page.locator('.mobile-nav').is_visible();page.locator('.mobile-menu').click();assert not page.locator('.mobile-nav').is_visible()
                if width==1440 and mode=='home':page.locator('.site-header .switcher summary').click();assert page.locator('.switch-menu').is_visible();assert page.locator('.switch-menu a').count()==2
                n+=1
    assert not errors,errors
    print(f'PASS: {n} offline rendered viewport checks, mobile menu and product menu interactions; zero uncaught JS errors. Live browser navigation not tested.')
    browser.close()
