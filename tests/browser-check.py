"""Optional local browser smoke test. Requires Python Playwright and Chromium."""
import os, tempfile, subprocess, time, json, shutil, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
port=os.getenv('BROWSER_TEST_PORT','3198'); base=f'http://127.0.0.1:{port}'
out=Path(os.getenv('BROWSER_SCREENSHOTS',str(root/'screenshots')));out.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory() as data:
    server=subprocess.Popen(['node','src/server.mjs'],cwd=root,env={**os.environ,'PORT':port,'DATA_DIR':data},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for i in range(50):
            try:
                urllib.request.urlopen(base+'/health',timeout=1).close();break
            except Exception: time.sleep(.1)
        with sync_playwright() as pw:
            exe=os.getenv('CHROMIUM_PATH') or shutil.which('chromium') or shutil.which('google-chrome')
            browser=pw.chromium.launch(executable_path=exe,headless=True,args=['--no-sandbox'])
            context=browser.new_context(viewport={'width':1440,'height':1000},reduced_motion='reduce')
            page=context.new_page();errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
            count=0
            for product in ['audit','visibility']:
                for width in [360,390,768,1024,1440]:
                    page.set_viewport_size({'width':width,'height':1000});page.goto(base+'/'+product);page.locator('h1').wait_for();assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),f'Overflow {product} {width}'
                    if width in [390,1440]:page.screenshot(path=str(out/f'{product}-{width}.png'),full_page=True,animations='disabled')
                    count+=1
            page.set_viewport_size({'width':1440,'height':1000});page.goto(base+'/audit');page.locator('.site-header .switcher summary').click();page.locator('.site-header .switch-menu a[href="/visibility"]').click();assert page.url.endswith('/visibility');page.locator('.site-header .switcher summary').click();page.locator('.site-header .switch-menu a[href="/audit"]').click();assert page.url.endswith('/audit')
            page.locator('#hero-domain').fill('itsoftexpert.com');page.locator('.hero-form button').click();page.locator('input[name=name]').fill('QA tester');page.locator('input[name=email]').fill('qa@example.com');page.locator('input[name=password]').fill('test-password-123');page.locator('.form-stack button').click();assert 'Check your local email' in page.locator('h1').inner_text();mail=json.loads((Path(data)/'mail.jsonl').read_text().splitlines()[-1]);page.goto(mail['url']);page.locator('.form-stack button').click();page.locator('input[name=email]').fill('qa@example.com');page.locator('input[name=password]').fill('test-password-123');page.locator('.form-stack button').click();page.locator('input[name=brand]').fill('iTSoftExpert');page.locator('.form-stack button').click();assert '/projects/' in page.url;original=page.url
            assert 'Not measured yet' in page.locator('main').inner_text();page.screenshot(path=str(out/'audit-dashboard.png'),full_page=True,animations='disabled');page.locator('.dash-heading a').click();assert page.url==original.replace('/audit/','/visibility/');page.reload();assert 'itsoftexpert.com' in page.locator('main').inner_text();page.screenshot(path=str(out/'visibility-dashboard.png'),full_page=True,animations='disabled');page.locator('.dash-heading a').click();assert page.url==original
            for width in [360,390,768,1024,1440]:
                page.set_viewport_size({'width':width,'height':1000});assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),f'Dashboard overflow {width}';count+=1
            page.set_viewport_size({'width':390,'height':844});page.goto(base+'/audit');page.locator('.site-header .mobile-menu').click();page.locator('.mobile-nav a[href="/visibility"]').click();assert page.url.endswith('/visibility');page.goto(original);page.locator('.app-menu').click();assert page.locator('.sidebar').evaluate("el=>el.classList.contains('open')");assert not errors,errors
            print(f'PASS: {count} viewport overflow checks, public and dashboard switching both ways, registration/verification/login/onboarding, refresh persistence, mobile navigation; zero uncaught browser errors.')
            browser.close()
    finally:
        server.terminate();server.wait(timeout=5)
