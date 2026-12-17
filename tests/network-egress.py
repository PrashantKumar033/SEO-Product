"""Actual container-network QA: no provider credentials or paid APIs."""
import socket, sys, time, urllib.request, urllib.error, os
sys.path.insert(0, '/engines')
from crawler import public_ip, crawl, fetch
proxy = urllib.request.build_opener(urllib.request.ProxyHandler({'http': 'http://egress:3128', 'https': 'http://egress:3128'}))
for _ in range(40):
    try:
        connection = socket.create_connection(('egress', 3128), timeout=1)
        connection.close()
        break
    except OSError:
        time.sleep(.25)
else:
    raise AssertionError('Egress proxy did not start')
for url in ['http://127.0.0.1/', 'http://localhost/', 'http://169.254.169.254/', 'http://10.0.0.1/', 'http://[::1]/', 'http://2130706433/']:
    try:
        proxy.open(url, timeout=5)
        raise AssertionError('Private destination was reachable')
    except urllib.error.HTTPError as error:
        assert error.code == 403, 'Private destination must be blocked by the proxy'
try:
    direct = socket.create_connection((public_ip('example.com'), 443), timeout=3)
except OSError:
    pass
else:
    direct.close()
    raise AssertionError('Worker network unexpectedly has a direct internet route')
domain = os.getenv('QA_CRAWL_DOMAIN', 'example.com')
try:
    diagnostic = fetch('https://' + domain + '/robots.txt', {domain, 'www.' + domain})
    print('Public robots HTTP status:', diagnostic['status'])
except Exception as error:
    print('Public proxy fetch failed:', type(error).__name__, str(error)[:200])
result = crawl(domain, 1)
if not result['pages']:
    print('Crawl failure evidence:', result['errors'])
assert len(result['pages']) == 1, 'Pinned public crawl through the proxy did not collect a page'
print('PASS: six private/metadata destinations blocked, direct egress blocked, pinned public HTTPS crawl succeeded for ' + domain + '.')
