import unittest, sys, pathlib, socket, os
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'engines'))
from crawler import crawl, parse_page, normalize, public_ip, fetch, public_socket

def response(url,text,status=200,ctype='text/html'):
    return {'url':url,'status':status,'headers':{'content-type':ctype},'text':text,'bytes':len(text.encode()),'fetchMs':4}
class CrawlerTests(unittest.TestCase):
    def test_cooperative_stop_keeps_only_observed_pages_and_reports_progress(self):
        calls=[]; stopped=False; snapshots=[]
        def fixture(url,hosts):
            calls.append(url)
            if url.endswith('/robots.txt'): return response(url,'',ctype='text/plain')
            if url=='https://example.com/': return response(url,'<h1>Home</h1><a href="/next">Next</a>')
            self.fail('No page may be fetched after the stop request')
        def progress(snapshot):
            nonlocal stopped
            snapshots.append(snapshot); stopped=True
        with patch('crawler.time.sleep'): result=crawl('example.com',5,fixture,max_depth=1,cancelled=lambda:stopped,on_progress=progress)
        self.assertEqual(result['coverage']['stopReason'],'cancelled')
        self.assertEqual(len(result['pages']),1)
        self.assertEqual(len(snapshots),1)
        self.assertNotIn('https://example.com/next',calls)
        self.assertNotIn('sourceHTML',result['pages'][0])

    def test_content_source_capture_is_explicit_and_bounded(self):
        source='<h1>Service</h1><p>Observed facts</p>'
        def fixture(url,hosts):
            return response(url,'',ctype='text/plain') if url.endswith('/robots.txt') else response(url,source)
        with patch('crawler.time.sleep'): result=crawl('example.com',1,fixture,max_depth=0,capture_source=True)
        self.assertEqual(result['pages'][0]['sourceHTML'],source)
        source='<p>'+('x'*200001)+'</p>'
        with patch('crawler.time.sleep'): result=crawl('example.com',1,fixture,max_depth=0,capture_source=True)
        self.assertNotIn('sourceHTML',result['pages'][0])

    def test_h6_images_and_mixed_content_have_concrete_evidence(self):
        page=parse_page(response('https://example.com/service','<h4>Deep</h4><h6>Detail</h6><img src="/hero.png" width="640" height="480"><img src="http://example.com/a.png" alt=""><script src="http://example.com/app.js"></script>'),{'example.com'})
        self.assertEqual(page['headings'],[['h4','Deep'],['h6','Detail']]);self.assertIsNone(page['imageDetails'][0]['alt']);self.assertEqual(page['imageDetails'][0]['width'],'640');self.assertEqual(page['imageDetails'][1]['alt'],'');self.assertEqual(len(page['mixedContent']),2)
    def test_single_page_depth_zero_does_not_fetch_homepage_sitemaps_or_links(self):
        calls=[]
        def fixture(url,hosts):
            calls.append(url)
            if url.endswith('/robots.txt'): return response(url,'',ctype='text/plain')
            if url=='https://example.com/service':return response(url,'<h1>Service</h1><a href="/other">Other</a>')
            self.fail('Unexpected out-of-scope request '+url)
        with patch('crawler.time.sleep'):result=crawl('example.com',1,fixture,start_url='https://example.com/service',max_depth=0)
        self.assertEqual(calls,['https://example.com/robots.txt','https://example.com/service']);self.assertEqual(result['pages'][0]['url'],'https://example.com/service');self.assertTrue(result['depthLimited'])
    def test_sitemap_index_traversal_is_bounded_and_rejects_entity_documents(self):
        sitemap_calls=[]
        def fixture(url,hosts):
            if url.endswith('/robots.txt'):return response(url,'',ctype='text/plain')
            if url.endswith('.xml'):
                sitemap_calls.append(url)
                if url.endswith('/sitemap.xml'):return response(url,'<sitemapindex>'+''.join('<sitemap><loc>https://example.com/child'+str(i)+'.xml</loc></sitemap>' for i in range(20))+'</sitemapindex>',ctype='application/xml')
                if url.endswith('/child0.xml'):return response(url,'<!DOCTYPE x [<!ENTITY e SYSTEM "file:///secret">]><urlset/>',ctype='application/xml')
                return response(url,'<urlset><url><loc>https://example.com/article</loc></url></urlset>',ctype='application/xml')
            return response(url,'<h1>Page</h1>')
        with patch('crawler.time.sleep'):result=crawl('example.com',2,fixture)
        self.assertEqual(len(sitemap_calls),5);self.assertEqual(result['sitemapUrls'],1);self.assertEqual(len(result['sitemaps']['errors']),1);self.assertEqual(result['coverage']['collectedPages'],2)
    def test_page_limit_counts_unique_pages_after_www_redirect_and_prefers_navigation(self):
        calls=[]
        def fixture(url,hosts):
            calls.append(url)
            if url.endswith('/robots.txt'): return response(url,'User-agent: *\nAllow: /',ctype='text/plain')
            if url.endswith('/sitemap.xml'): return response(url,'<urlset><url><loc>https://www.example.com/blog</loc></url></urlset>',ctype='application/xml')
            if url=='https://example.com/': return response('https://www.example.com/','<a href="https://www.example.com/">Home</a><a href="/service">Service</a>')
            if url=='https://www.example.com/service': return response(url,'<title>Service</title>')
            self.fail('Unexpected duplicate or sitemap fetch '+url)
        with patch('crawler.time.sleep'): result=crawl('example.com',2,fixture)
        self.assertEqual([p['url'] for p in result['pages']],['https://www.example.com/','https://www.example.com/service'])
        self.assertEqual(result['attempted'],2); self.assertEqual(result['coverage']['stopReason'],'page_limit'); self.assertEqual(result['coverage']['collectedPages'],2)
    def test_failed_url_does_not_consume_successful_page_limit(self):
        def fixture(url,hosts):
            if url.endswith('/robots.txt'): return response(url,'',ctype='text/plain')
            if url.endswith('/sitemap.xml'): return response(url,'',404)
            if url=='https://example.com/': return response(url,'<a href="/missing">Missing</a><a href="/good">Good</a>')
            return response(url,'<title>Good</title>',404 if url.endswith('/missing') else 200)
        with patch('crawler.time.sleep'): result=crawl('example.com',2,fixture)
        self.assertEqual(len(result['pages']),2); self.assertEqual(result['attempted'],3); self.assertEqual(len(result['errors']),1)
    def test_attempt_budget_bounds_all_failing_urls(self):
        def fixture(url,hosts):
            if url.endswith('/robots.txt'): return response(url,'',ctype='text/plain')
            if url.endswith('/sitemap.xml'): return response(url,'<urlset>'+''.join('<url><loc>https://example.com/p'+str(i)+'</loc></url>' for i in range(30))+'</urlset>',ctype='application/xml')
            return response(url,'',404)
        with patch('crawler.time.sleep'): result=crawl('example.com',2,fixture)
        self.assertEqual(result['attempted'],10); self.assertEqual(result['coverage']['stopReason'],'attempt_limit'); self.assertTrue(result['truncated'])
    def test_parser_extracts_evidence(self):
        p=parse_page(response('https://example.com/','<html lang="en"><title> Example </title><meta name="description" content="A page"><h1>Welcome <b>home</b></h1><img src="a"><img alt="" src="b"><a href="/next">Next</a><a href="https://outside.com/">Offsite</a><script type="application/ld+json">{bad}</script>'),{'example.com'})
        self.assertEqual(p['title'],'Example'); self.assertEqual(p['missingAlt'],1);self.assertEqual(p['schemaInvalid'],1);self.assertEqual(p['links'],['https://example.com/next']);self.assertEqual(p['headings'],[['h1','Welcome home']])
    def test_scope_and_dns(self):
        for u in ['file:///etc/passwd','https://user@example.com/','https://example.com:123/','https://127.0.0.1/','https://outside.com/']:
            self.assertIsNone(normalize(u,{'example.com'}))
        for ip in ['127.0.0.1','169.254.169.254','10.1.2.3','192.168.1.2','100.64.1.1','224.0.0.1','192.0.2.1','192.0.0.9']:
            with patch('crawler.socket.getaddrinfo',return_value=[(2,1,6,'',(ip,0))]):
                with self.assertRaises(ValueError): public_ip('example.com')
        with patch('crawler.socket.getaddrinfo',return_value=[(2,1,6,'',('8.8.8.8',0)),(2,1,6,'',('127.0.0.1',0))]):
            with self.assertRaises(ValueError):public_ip('example.com')
        with patch('crawler.socket.getaddrinfo',return_value=[(2,1,6,'',('8.8.8.8',0))]):self.assertEqual(public_ip('example.com'),'8.8.8.8')
    def test_crawl_robots_and_missing_link(self):
        calls=[]
        def fixture(url,hosts):
            calls.append(url)
            if url.endswith('/robots.txt'):return response(url,'User-agent: *\nDisallow: /private*\n',ctype='text/plain')
            if url.endswith('/sitemap.xml'):return response(url,'<urlset><url><loc>https://example.com/missing</loc></url></urlset>',ctype='application/xml')
            if url.endswith('/missing'):return response(url,'',404)
            if url=='https://example.com/':return response(url,'<title>Home</title><h1>Home</h1><a href="/missing">Broken</a><a href="/private-area">Private</a>')
            self.fail('unexpected fetch '+url)
        with patch('crawler.time.sleep'): result=crawl('example.com',5,fixture)
        self.assertEqual(len(result['pages']),1);self.assertEqual(result['attempted'],3);self.assertEqual(result['errors'][0]['status'],404);self.assertNotIn('https://example.com/private-area',calls)
    def test_robots_unavailable_fails_closed(self):
        def fixture(url,hosts): return response(url,'',503)
        result=crawl('example.com',1,fixture);self.assertEqual(result['pages'],[]);self.assertIn('Robots',result['errors'][0]['reason'])
    def test_redirect_precheck(self):
        with patch('crawler.public_ip') as dns:
            with self.assertRaises(ValueError):fetch('https://example.com/',{'example.com'},lambda url:False)
            dns.assert_not_called()
    def test_proxy_dns_rejects_mixed_public_private_answers(self):
        with patch.dict(os.environ, {'CRAWLER_PROXY_URL':'http://egress:3128'}), patch('crawler.socket.getaddrinfo', side_effect=socket.gaierror()), patch('crawler.public_socket'), patch('crawler.ssl.create_default_context'), patch('crawler.http.client.HTTPSConnection') as connection:
            response=connection.return_value.getresponse.return_value
            response.status=200
            response.read.return_value=b'{"Answer":[{"type":1,"data":"8.8.8.8"},{"type":1,"data":"127.0.0.1"}]}'
            with self.assertRaises(ValueError): public_ip('example.com')
            self.assertEqual(connection.call_args.args[0], 'cloudflare-dns.com')
    def test_invalid_proxy_fails_before_any_socket(self):
        with patch.dict(os.environ, {'CRAWLER_PROXY_URL':'ftp://proxy.example:3128'}), patch('crawler.socket.create_connection') as connect:
            with self.assertRaises(ValueError): public_socket('8.8.8.8',443,1)
            connect.assert_not_called()
