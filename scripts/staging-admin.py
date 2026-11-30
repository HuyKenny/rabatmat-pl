"""Admin actions (staging, or production with KSK_ENV=production) through Cloudflare Access with the service token (no secrets printed).
Usage: python3 scripts/staging-admin.py import <source>...   |   python3 scripts/staging-admin.py get <path>"""
import re, sys, socket, urllib.request, urllib.parse, http.cookiejar
import os as _os
if _os.environ.get('KSK_RESOLVE'):  # pin rabatmat.pl to a Cloudflare edge IP (local resolver may cache NXDOMAIN after a DNS change)
    _orig = socket.getaddrinfo
    socket.getaddrinfo = lambda host, *a, **k: _orig(_os.environ['KSK_RESOLVE'] if host == 'rabatmat.pl' else host, *a, **k)
env = dict(l.strip().split('=', 1) for l in open('/home/kenny/ai/credentials/.rabatmat-pl-credentials.env') if '=' in l and not l.startswith('#'))
import os
B = 'https://rabatmat.pl' if os.environ.get('KSK_ENV') == 'production' else 'https://rabatmat-pl-staging.huy-kenny.workers.dev'
H = {'CF-Access-Client-Id': env['ACCESS_CLIENT_ID_STAGING'], 'CF-Access-Client-Secret': env['ACCESS_CLIENT_SECRET_STAGING'], 'User-Agent': 'rabatmat-pl-ops'}
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def get(p):
    return op.open(urllib.request.Request(B + p, headers=H), timeout=120).read().decode()
cmd = sys.argv[1]
if cmd == 'get':
    print(get(sys.argv[2]))
elif cmd == 'import':
    tok = re.search(r'name="_csrf" value="([^"]+)"', get('/admin/importy/')).group(1)
    for src in sys.argv[2:]:
        data = urllib.parse.urlencode({'_csrf': tok, 'source': src, 'action': 'run'}).encode()
        r = op.open(urllib.request.Request(B + '/admin/importy/', data=data, headers={**H, 'Origin': B, 'Content-Type': 'application/x-www-form-urlencoded'}), timeout=300).read().decode()
        m = re.search(r'class="(adm-ok|adm-errbox)">([^<]+)<', r)
        print(src, '->', m.group(2) if m else 'no message')
