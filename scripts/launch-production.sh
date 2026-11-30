#!/usr/bin/env bash
# Launch rabatmat.pl to production (idempotent — safe to re-run).
#   KSK_PRODUCTION_APPROVED=yes bash scripts/launch-production.sh
# Steps: DNS backup → D1 + R2 → Access for /admin → secrets → remove parking A/AAAA on apex → deploy both Workers
# (custom domain rabatmat.pl) → redirect www → apex → imports → categories/brands/logos → smoke test.
# Secrets are never printed. Rollback: docs/DEPLOYMENT.md (DNS backup in ~/ai/backups/rabatmat-pl/).
set -euo pipefail
[ "${KSK_PRODUCTION_APPROVED:-}" = "yes" ] || { echo "Set KSK_PRODUCTION_APPROVED=yes (Kenny's explicit approval) to launch."; exit 1; }
# 23. 11. 2026: production is a static site (scripts/static/build.sh, Cloudflare Free plan); this SSR launch is retired.
[ "${KSK_SSR_LAUNCH_ANYWAY:-}" = "yes" ] || { echo "Retired: production is static since 23. 11. 2026 — use scripts/static/build.sh."; exit 1; }
cd "$(dirname "$0")/.."
export PATH=/home/kenny/.nvm/versions/node/v22.23.1/bin:$PATH
CRED=/home/kenny/ai/credentials
SKF=$CRED/.rabatmat-pl-credentials.env
set -a; . $CRED/.cloudflare-credentials.env; set +a
export CLOUDFLARE_EMAIL=$CF_EMAIL CLOUDFLARE_API_KEY=${CF_GLOBAL_API_KEY:-$CF_API_KEY}
export CLOUDFLARE_ACCOUNT_ID=$(grep '^CF_ACCOUNT_ID=' $SKF | cut -d= -f2)
ZONE=$(grep '^CF_ZONE_ID=' $SKF | cut -d= -f2)
umask 077

echo "== 1/10 DNS backup"
mkdir -p /home/kenny/ai/backups/rabatmat-pl
curl -s "https://api.cloudflare.com/client/v4/zones/$ZONE/dns_records?per_page=100" -H "X-Auth-Email: $CF_EMAIL" -H "X-Auth-Key: $CLOUDFLARE_API_KEY" \
  > "/home/kenny/ai/backups/rabatmat-pl/dns-$(date +%Y%m%d-%H%M%S).json"

echo "== 2/10 D1 + R2"
DBID=$(npx wrangler d1 list --json 2>/dev/null | python3 -c "import sys,json;print(next((d['uuid'] for d in json.load(sys.stdin) if d['name']=='rabatmat-pl-production'),''))")
if [ -z "$DBID" ]; then
  npx wrangler d1 create rabatmat-pl-production --location weur >/dev/null
  DBID=$(npx wrangler d1 list --json 2>/dev/null | python3 -c "import sys,json;print(next(d['uuid'] for d in json.load(sys.stdin) if d['name']=='rabatmat-pl-production'))")
fi
sed -i "s/\"database_id\": \"REPLACE_AT_LAUNCH\"/\"database_id\": \"$DBID\"/" wrangler.jsonc workers/import/wrangler.jsonc
grep -q "^D1_PRODUCTION_ID=" $SKF || echo "D1_PRODUCTION_ID=$DBID" >> $SKF
npx wrangler r2 bucket list 2>/dev/null | grep -q "rabatmat-pl-media$" || npx wrangler r2 bucket create rabatmat-pl-media >/dev/null
echo "D1 $DBID, R2 rabatmat-pl-media"

echo "== 3/10 Access for /admin + secrets"
for k in CSRF_SECRET_PRODUCTION IP_HASH_SALT_PRODUCTION IMPORT_SHARED_SECRET_PRODUCTION; do grep -q "^$k=" $SKF || echo "$k=$(openssl rand -hex 32)" >> $SKF; done
python3 - "$SKF" <<'PY'
import json, os, sys, urllib.request
F = sys.argv[1]
env = dict(l.strip().split('=', 1) for l in open(F) if '=' in l and not l.startswith('#'))
acc = env['CF_ACCOUNT_ID']
H = {'X-Auth-Email': os.environ['CF_EMAIL'], 'X-Auth-Key': os.environ['CLOUDFLARE_API_KEY'], 'Content-Type': 'application/json'}
B = f'https://api.cloudflare.com/client/v4/accounts/{acc}/access'
def call(m, p, body=None):
    r = urllib.request.Request(B + p, data=json.dumps(body).encode() if body is not None else None, headers=H, method=m)
    return json.load(urllib.request.urlopen(r))
apps = call('GET', '/apps')['result']
app = next((a for a in apps if a.get('domain') == 'rabatmat.pl/admin'), None)
if not app:
    app = call('POST', '/apps', {
        'name': 'rabatmat.pl admin', 'type': 'self_hosted', 'domain': 'rabatmat.pl/admin',
        'self_hosted_domains': ['rabatmat.pl/admin', 'rabatmat.pl/api/admin'], 'session_duration': '24h', 'app_launcher_visible': False,
        'policies': [
            {'name': 'Kenny', 'decision': 'allow', 'include': [{'email': {'email': 'admin@example.test'}}, {'email': {'email': 'admin2@example.test'}}], 'precedence': 1},
            {'name': 'Automated checks (service token)', 'decision': 'non_identity', 'include': [{'service_token': {'token_id': env['ACCESS_SERVICE_TOKEN_ID_STAGING']}}], 'precedence': 2},
        ]})['result']
    print('Access app created')
if 'ACCESS_AUD_PRODUCTION=' not in open(F).read():
    open(F, 'a').write(f"ACCESS_AUD_PRODUCTION={app['aud']}\n")
print('Access app', app['domain'])
PY
chmod 600 $SKF

echo "== 4/10 remove WEDOS parking A/AAAA on apex (www and wildcard stay)"
python3 - "$ZONE" <<'PY'
import json, os, sys, urllib.request
z = sys.argv[1]
H = {'X-Auth-Email': os.environ['CF_EMAIL'], 'X-Auth-Key': os.environ['CLOUDFLARE_API_KEY']}
B = f'https://api.cloudflare.com/client/v4/zones/{z}/dns_records'
recs = json.load(urllib.request.urlopen(urllib.request.Request(B + '?per_page=100', headers=H)))['result']
for r in recs:
    if r['name'] == 'rabatmat.pl' and r['type'] in ('A', 'AAAA') and r['content'] in ('185.8.237.22', '2a0e:acc0::d22'):
        urllib.request.urlopen(urllib.request.Request(f"{B}/{r['id']}", headers=H, method='DELETE'))
        print('deleted', r['type'], r['content'])
PY

echo "== 5/10 deploy (migrations, secrets, import Worker, web Worker on rabatmat.pl)"
KSK_PRODUCTION_APPROVED=yes npx tsx scripts/deploy.ts --env production --secrets || echo "!! deploy smoke test failed (TLS for the custom domain can take a few minutes) — continuing, re-check at step 9"

echo "== 6/10 redirect www.rabatmat.pl → rabatmat.pl (301)"
python3 - "$ZONE" <<'PY'
import json, os, sys, urllib.request
z = sys.argv[1]
H = {'X-Auth-Email': os.environ['CF_EMAIL'], 'X-Auth-Key': os.environ['CLOUDFLARE_API_KEY'], 'Content-Type': 'application/json'}
B = f'https://api.cloudflare.com/client/v4/zones/{z}/rulesets/phases/http_request_dynamic_redirect/entrypoint'
rule = {'description': 'www -> apex', 'expression': '(http.host eq "www.rabatmat.pl")', 'action': 'redirect',
        'action_parameters': {'from_value': {'status_code': 301, 'preserve_query_string': True, 'target_url': {'expression': 'concat("https://rabatmat.pl", http.request.uri.path)'}}}}
try:
    cur = json.load(urllib.request.urlopen(urllib.request.Request(B, headers=H)))['result'].get('rules', [])
except urllib.error.HTTPError:
    cur = []
if not any(r.get('description') == 'www -> apex' for r in cur):
    keep = [{k: r[k] for k in ('description', 'expression', 'action', 'action_parameters', 'enabled') if k in r} for r in cur]
    urllib.request.urlopen(urllib.request.Request(B, data=json.dumps({'rules': keep + [rule]}).encode(), headers=H, method='PUT'))
    print('redirect rule added')
else:
    print('redirect rule exists')
PY

echo "== 7/10 imports (live APIs) via admin + service token"
sleep 20
KSK_ENV=production python3 scripts/staging-admin.py import ehub-sk cj-sk affiliateport-sk affial-sk

echo "== 8/10 categories, brands, logos from CZ basics"
npx tsx scripts/migrate-from-wp.ts --target production --apply --logos
npx tsx scripts/assign-categories.ts --target production --apply | tail -1

echo "== 9/10 smoke test"
for p in / /robots.txt /sitemap.xml /sklepy/ /kody-rabatowe/; do echo "$(curl -s -o /dev/null -w '%{http_code}' https://rabatmat.pl$p) $p"; done
echo "$(curl -s -o /dev/null -w '%{http_code} -> %{redirect_url}' https://www.rabatmat.pl/sklepy/) www redirect"
echo "$(curl -s -o /dev/null -w '%{http_code}' https://rabatmat.pl/admin/) /admin/ (expect 302 to Access)"
curl -s https://rabatmat.pl/robots.txt | head -3
curl -s https://rabatmat.pl/ | grep -o '<meta name="robots"[^>]*>'

echo "== 10/10 done — rabatmat.pl is live"
