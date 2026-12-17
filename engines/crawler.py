"""Bounded HTML-only public IPv4 crawler. No scripts, cookies or private network access."""
import sys, json, ssl, socket, ipaddress, http.client, time, re, collections, os, threading
from html.parser import HTMLParser
from urllib.parse import urlsplit, urljoin, urlunsplit, urlencode
from xml.etree import ElementTree as ET
UA='ExpertAuditBot/1.0'
MAX_BYTES=1024*1024

def public_ip(host):
    try:
        ips={x[4][0] for x in socket.getaddrinfo(host, None, socket.AF_INET, socket.SOCK_STREAM)}
    except socket.gaierror:
        if not os.environ.get('CRAWLER_PROXY_URL'):
            raise
        # Internal-only Docker networks cannot forward public DNS. Resolve only A records
        # through one fixed TLS-verified DoH service, then validate and pin every answer.
        connection = http.client.HTTPSConnection('cloudflare-dns.com', timeout=8)
        try:
            connection.sock = ssl.create_default_context().wrap_socket(public_socket('cloudflare-dns.com', 443, 8), server_hostname='cloudflare-dns.com')
            connection.request('GET', '/dns-query?' + urlencode({'name': host, 'type': 'A'}), headers={'Accept': 'application/dns-json'})
            response = connection.getresponse()
            raw = response.read(65537)
            if response.status != 200 or len(raw) > 65536:
                raise ValueError('Public DNS lookup unavailable')
            answer = json.loads(raw)
            ips = {record['data'] for record in answer.get('Answer', []) if record.get('type') == 1}
        finally:
            connection.close()
    if not ips or any(not ipaddress.ip_address(x).is_global or ipaddress.ip_address(x).is_multicast or ipaddress.ip_address(x) in ipaddress.ip_network('192.0.0.0/24') for x in ips):
        raise ValueError('DNS address is not public')
    return sorted(ips)[0]

def normalize(url, hosts):
    try:
        u=urlsplit(url)
        if u.scheme not in ('https','http') or u.hostname not in hosts or u.username or u.password or u.port or len(url)>2048: return None
        return urlunsplit((u.scheme,u.hostname,u.path or '/',u.query,''))
    except ValueError: return None

def public_socket(ip, port, timeout):
    proxy = os.environ.get('CRAWLER_PROXY_URL')
    if not proxy:
        return socket.create_connection((ip, port), timeout)
    u = urlsplit(proxy)
    if u.scheme != 'http' or not u.hostname or not u.port or u.username or u.password or u.path not in ('', '/'):
        raise ValueError('Invalid crawler proxy configuration')
    # Tunnel to the already validated/pinned public IP. TLS still verifies the original hostname.
    connection = http.client.HTTPConnection(u.hostname, u.port, timeout=timeout)
    connection.set_tunnel(ip, port)
    connection.connect()
    return connection.sock

class PinnedHTTPS(http.client.HTTPSConnection):
    def __init__(self,host,ip): super().__init__(host,timeout=8,context=ssl.create_default_context()); self.ip=ip
    def connect(self):
        self.sock=self._context.wrap_socket(public_socket(self.ip,443,self.timeout),server_hostname=self.host)
class PinnedHTTP(http.client.HTTPConnection):
    def __init__(self,host,ip): super().__init__(host,timeout=8); self.ip=ip
    def connect(self): self.sock=public_socket(self.ip,80,self.timeout)

def fetch(url,hosts,check=None):
    start=time.monotonic()
    for _ in range(5):
        if not normalize(url,hosts): raise ValueError('Redirect outside approved host')
        if check and not check(url): raise ValueError('Robots policy blocks redirect target')
        u=urlsplit(url); ip=public_ip(u.hostname); c=(PinnedHTTPS if u.scheme=='https' else PinnedHTTP)(u.hostname,ip)
        try:
            c.request('GET',(u.path or '/')+('?' +u.query if u.query else ''),headers={'User-Agent':UA,'Accept':'text/html,application/xml,text/plain','Accept-Encoding':'identity','Connection':'close'})
            r=c.getresponse(); h={k.lower():v for k,v in r.getheaders()}; status=r.status
            if status in (301,302,303,307,308) and h.get('location'):
                dest=urljoin(url,h['location']);
                if u.scheme=='https' and urlsplit(dest).scheme!='https': raise ValueError('HTTPS downgrade blocked')
                url=dest; continue
            raw=r.read(MAX_BYTES+1)
            if len(raw)>MAX_BYTES: raise ValueError('Response exceeds 1 MiB')
            if h.get('content-encoding','identity').lower()!='identity': raise ValueError('Unsupported encoding')
            charset=re.search(r'charset\s*=\s*([\w-]+)',h.get('content-type',''),re.I)
            try: text=raw.decode(charset.group(1) if charset else 'utf-8',errors='replace')
            except LookupError: text=raw.decode('utf-8',errors='replace')
            return {'url':url,'status':status,'headers':h,'text':text,'bytes':len(raw),'fetchMs':round((time.monotonic()-start)*1000)}
        finally: c.close()
    raise ValueError('Too many redirects')

class RobotsPolicy:
    def __init__(self, text):
        self.groups=[]; self.maps=[]; agents=[]; rules=[]; delay=0; has_rules=False
        for raw in text.splitlines()[:10000]:
            line=raw.split('#',1)[0].strip(); field,sep,value=line.partition(':')
            if not sep: continue
            field=field.strip().lower(); value=value.strip()
            if field=='sitemap': self.maps.append(value); continue
            if field=='user-agent':
                if has_rules: self.groups.append((agents,rules,delay));agents=[];rules=[];delay=0;has_rules=False
                if value: agents.append(value.lower())
            elif agents and field in ('allow','disallow','crawl-delay'):
                has_rules=True
                if field=='crawl-delay':
                    try: delay=max(delay,float(value))
                    except ValueError: pass
                elif value and len(value)<=2048: rules.append((field=='allow',value))
        if agents: self.groups.append((agents,rules,delay))
    def matching(self,ua):
        best=-1; groups=[]; agent=ua.split('/')[0].lower()
        for agents,rules,delay in self.groups:
            n=max((len(a) if a!='*' else 0 for a in agents if a=='*' or a in agent),default=-1)
            if n<0: continue
            if n>best: best=n;groups=[]
            if n==best:groups.append((rules,delay))
        return groups
    def can_fetch(self,ua,url):
        u=urlsplit(url);path=(u.path or '/')+('?' +u.query if u.query else ''); best=(-1,True)
        for rules,_ in self.matching(ua):
            for allow,rule in rules:
                end=rule.endswith('$'); expr=rule[:-1] if end else rule
                # Collapse wildcard runs; use ordered literal matching rather than backtracking regex.
                pieces=expr.split('*');cursor=0;matched=True
                if pieces[0] and not path.startswith(pieces[0]): continue
                cursor=len(pieces[0]); middle=pieces[1:]
                if end and len(pieces)==1 and path!=expr: continue
                if end and len(pieces)>1:
                    tail=pieces[-1];middle=pieces[1:-1]; boundary=len(path)-len(tail)
                    if not path.endswith(tail) or cursor>boundary: continue
                else: boundary=len(path)
                for part in middle:
                    if not part: continue
                    found=path.find(part,cursor,boundary)
                    if found<0: matched=False;break
                    cursor=found+len(part)
                if matched and (len(expr.replace('*','')),allow)>best: best=(len(expr.replace('*','')),allow)
        return best[1]
    def crawl_delay(self,ua):return max((d for _,d in self.matching(ua)),default=0)
    def site_maps(self):return self.maps

class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True); self.title=''; self.desc=''; self.headings=[]; self.links=[]; self.images=0; self.missing_alt=0; self.canonical=''; self.robots=''; self.lang=''; self.viewport=False; self.schema=0; self.schema_invalid=0; self.words=[]; self.stack=[]; self.h=None; self.script=None; self.script_text=''; self.image_details=[]; self.resources=[]; self.canonical_count=0
    def handle_starttag(self,tag,attrs):
        a=dict(attrs); tag=tag.lower()
        if tag=='html': self.lang=a.get('lang') or ''
        if tag=='meta':
            n=(a.get('name') or '').lower(); content=a.get('content') or ''
            if n=='description': self.desc=content
            if n=='robots': self.robots=content
            if n=='viewport': self.viewport=True
        if tag=='link' and 'canonical' in (a.get('rel') or '').lower().split(): self.canonical=a.get('href') or ''; self.canonical_count+=1
        if tag=='a' and a.get('href'): self.links.append(a['href'])
        if tag=='img':
            self.images+=1; self.missing_alt+=int('alt' not in a)
            if len(self.image_details)<100: self.image_details.append({'src':a.get('src') or '', 'alt':a.get('alt') if 'alt' in a else None, 'width':a.get('width'), 'height':a.get('height'), 'loading':a.get('loading')})
        if len(self.resources)<100 and ((tag in ('img','script','iframe','source','video','audio') and a.get('src')) or (tag=='link' and 'stylesheet' in (a.get('rel') or '').split() and a.get('href'))): self.resources.append({'tag':tag,'url':a.get('src') or a.get('href')})
        if tag in ('title','style','script','noscript','h1','h2','h3','h4','h5','h6'): self.stack.append(tag)
        if tag in ('h1','h2','h3','h4','h5','h6'): self.h=[tag,'']; self.headings.append(self.h)
        if tag=='script': self.script=(a.get('type') or '').lower()=='application/ld+json'; self.script_text=''
    def handle_endtag(self,tag):
        if tag in self.stack: self.stack.remove(tag)
        if self.h and tag==self.h[0]: self.h=None
        if tag=='script' and self.script:
            self.schema+=1
            try: json.loads(self.script_text)
            except ValueError: self.schema_invalid+=1
            self.script=None
    def handle_data(self,data):
        if 'title' in self.stack: self.title+=data
        if self.script: self.script_text+=data
        if not any(x in self.stack for x in ('title','script','style','noscript')):
            self.words.extend(data.split());
            if self.h: self.h[1]+=data

def parse_page(r,hosts):
    p=PageParser(); p.feed(r['text']); h=r['headers']; links=[]
    for l in p.links:
        u=normalize(urljoin(r['url'],l),hosts)
        if u and u not in links and not urlsplit(u).query and not re.search(r'\.(pdf|png|jpg|jpeg|gif|svg|webp|zip|mp4|css|js|ico|xml)$',urlsplit(u).path,re.I): links.append(u)
    for image in p.image_details: image['src']=urljoin(r['url'],image['src'])[:2048]
    mixed=[{'tag':x['tag'],'url':urljoin(r['url'],x['url'])[:2048]} for x in p.resources if urljoin(r['url'],x['url']).startswith('http:')] if r['url'].startswith('https:') else []
    return {'imageDetails':p.image_details,'mixedContent':mixed,'canonicalCount':p.canonical_count,'textExcerpt':' '.join(p.words)[:12000],'url':r['url'],'status':r['status'],'title':p.title.strip()[:500],'description':p.desc[:1000],'headings':p.headings[:50],'canonical':p.canonical[:2048],'robots':(p.robots+' '+h.get('x-robots-tag',''))[:500],'lang':p.lang[:50],'viewport':p.viewport,'images':p.images,'missingAlt':p.missing_alt,'schema':p.schema,'schemaInvalid':p.schema_invalid,'words':len(p.words),'links':links[:250],'bytes':r['bytes'],'fetchMs':r['fetchMs'],'securityHeaders':{k:bool(h.get(k)) for k in ('strict-transport-security','content-security-policy','x-content-type-options')}}

def crawl(domain,limit,fetcher=fetch,start_url=None,max_depth=5,cancelled=lambda:False,on_progress=None,capture_source=False):
    root='https://'+domain; hosts={domain,domain[4:] if domain.startswith('www.') else 'www.'+domain}; queue=collections.deque([start_url or root+'/']); queued={start_url or root+'/'}; depths={start_url or root+'/':0}; depth_limited=False; seen=set(); pages=[]; errors=[]; robots={}; sitemap_count=0; sitemap_urls=[]; deadline=time.monotonic()+100; attempted=0; max_attempts=min(60,max(10,limit*3))
    if not normalize(start_url or root+'/',hosts) or not isinstance(max_depth,int) or not 0<=max_depth<=5: raise ValueError('Invalid crawl scope')
    def enqueue(urls,depth=1):
        nonlocal depth_limited
        if depth>max_depth:
            if urls: depth_limited=True
            return
        for candidate in urls:
            if candidate not in queued and candidate not in seen:
                queue.append(candidate); queued.add(candidate); depths[candidate]=depth
    def policy(url):
        u=urlsplit(url); origin=u.scheme+'://'+u.hostname
        if origin in robots: return robots[origin]
        try:
            r=fetcher(origin+'/robots.txt',hosts)
            if r['status'] in (404,410): rp=RobotsPolicy('')
            elif r['status']==200: rp=RobotsPolicy(r['text'])
            else: raise ValueError('robots.txt unavailable')
            robots[origin]=rp; return rp
        except Exception: robots[origin]=None; return None
    rp=policy(root)
    sitemap_seen=set(); sitemap_errors=[]
    if rp and max_depth>0:
        pending=collections.deque((url,0) for url in (rp.site_maps() or [root+'/sitemap.xml'])[:2])
        while pending and len(sitemap_seen)<5 and time.monotonic()<deadline and sitemap_count<100 and not cancelled():
            sitemap,level=pending.popleft(); sitemap=normalize(sitemap,hosts)
            if not sitemap or sitemap in sitemap_seen: continue
            sitemap_seen.add(sitemap)
            try:
                r=fetcher(sitemap,hosts)
                if r['status']!=200 or '<!DOCTYPE' in r['text'].upper() or '<!ENTITY' in r['text'].upper(): raise ValueError('Sitemap unavailable or unsafe XML')
                tree=ET.fromstring(r['text']); kind=tree.tag.split('}')[-1]
                for loc in tree.iter():
                    if loc.tag.split('}')[-1]!='loc': continue
                    candidate=normalize((loc.text or '').strip(),hosts)
                    if not candidate: continue
                    if kind=='sitemapindex' and level<2 and len(pending)<10: pending.append((candidate,level+1))
                    elif kind=='urlset' and not urlsplit(candidate).query and candidate not in sitemap_urls:
                        sitemap_urls.append(candidate); sitemap_count+=1
                        if sitemap_count>=100: break
            except Exception: sitemap_errors.append({'url':sitemap,'reason':'Sitemap unavailable, invalid or outside the bounded XML policy'})
    # Prefer homepage navigation before sitemap entries, rather than a sitemap-only blog sample.
    while (queue or sitemap_urls) and len(pages)<limit and attempted<max_attempts and time.monotonic()<deadline and not cancelled():
        if not queue: enqueue(sitemap_urls); sitemap_urls=[]
        if not queue: break
        url=queue.popleft()
        if url in seen: continue
        seen.add(url); attempted+=1; rp=policy(url)
        if rp is None or not rp.can_fetch(UA,url): errors.append({'url':url,'reason':'Robots policy unavailable or disallowed'}); continue
        delay=rp.crawl_delay(UA) or 0.25
        if delay>10: errors.append({'url':url,'reason':'Crawl delay exceeds local run budget'}); continue
        time.sleep(max(.25,delay))
        try:
            # Redirect targets are checked for robots too by restricting page redirects below.
            r=fetch(url,hosts,lambda target: bool(policy(target) and policy(target).can_fetch(UA,target))) if fetcher is fetch else fetcher(url,hosts)
            target_policy=policy(r['url'])
            if not target_policy or not target_policy.can_fetch(UA,r['url']): raise ValueError('Redirect target robots disallows content')
            if r['status']>=400: errors.append({'url':url,'status':r['status'],'reason':'HTTP error'}); continue
            if r['status']!=200 or 'html' not in r['headers'].get('content-type','').lower(): errors.append({'url':url,'reason':'Not a successful HTML page'}); continue
            page=parse_page(r,hosts)
            if capture_source and len(r['text'])<=200000: page['sourceHTML']=r['text']
            seen.add(page['url'])
            if any(x['url']==page['url'] for x in pages): continue
            pages.append(page); enqueue(page['links'],depths.get(url,0)+1); enqueue(sitemap_urls); sitemap_urls=[]
            if on_progress: on_progress({'pages':pages,'errors':errors,'attempted':attempted,'scope':'Observed pages collected so far; crawl is still running.'})
        except Exception as exc: errors.append({'url':url,'reason':str(exc)[:200] if isinstance(exc,ValueError) else 'Network or TLS request failed'})
    remaining=len({url for url in list(queue)+sitemap_urls if url not in seen})
    stop='cancelled' if cancelled() else 'page_limit' if len(pages)>=limit and remaining else 'time_limit' if remaining and time.monotonic()>=deadline else 'attempt_limit' if remaining and attempted>=max_attempts else 'exhausted'
    return {'pages':pages,'errors':errors,'attempted':attempted,'sitemapUrls':sitemap_count,'truncated':bool(remaining),'coverage':{'requestedPages':limit,'collectedPages':len(pages),'attemptedUrls':attempted,'remainingUrls':remaining,'stopReason':stop},'sitemaps':{'checked':len(sitemap_seen),'errors':sitemap_errors,'limit':5},'maxDepth':max_depth,'startUrl':start_url or root+'/', 'depthLimited':depth_limited,'scope':'HTML source only; IPv4; bounded same-site sample; no JavaScript rendering; unvisited links are not validated'}

if __name__=='__main__':
    try:
        d=sys.argv[1]; limit=int(sys.argv[2]);
        if not re.fullmatch(r'[a-z0-9.-]{1,253}',d) or not 1<=limit<=20: raise ValueError('Invalid crawl parameters')
        cancel_event=threading.Event()
        def read_cancel():
            try:
                while True:
                    line=os.read(sys.stdin.fileno(),1024)
                    if not line: return
                    if b'cancel' in line: cancel_event.set(); return
            except Exception: pass
        threading.Thread(target=read_cancel,daemon=True).start()
        def progress(snapshot):
            print(json.dumps({'type':'progress','snapshot':snapshot},ensure_ascii=True),file=sys.stderr,flush=True)
        print(json.dumps(crawl(d,limit,start_url=sys.argv[3] if len(sys.argv)>3 else None,max_depth=int(sys.argv[4]) if len(sys.argv)>4 else 5,cancelled=cancel_event.is_set,on_progress=progress,capture_source=len(sys.argv)>5 and sys.argv[5]=='source'),ensure_ascii=True))
    except Exception: print(json.dumps({'pages':[],'errors':[{'reason':'Crawler failed'}],'attempted':0,'sitemapUrls':0,'truncated':False})); sys.exit(1)
