#!/usr/bin/env python3
"""rabatmat.pl: create the scoped Cloudflare API token for the static build in GitHub Actions
(run by Kenny: `! python3 apps/rabatmat-pl/scripts/static/cf-token.py`).

Scope: Workers Scripts Write + D1 Write (export + push of changed rows) + Workers R2 Storage Read (new flyer images)
+ Account Settings Read on the account, Workers Routes Write on the zone rabatmat.pl. Saved to
credentials/.rabatmat-pl-credentials.env (CF_API_TOKEN_RABATMAT_PL) and to the GitHub secret CLOUDFLARE_API_TOKEN of
HuyKenny/rabatmat-pl. Nothing is printed except status.
"""
import json
import subprocess
import urllib.request
from pathlib import Path

CRED = Path("/home/kenny/ai/credentials")
REPO = "HuyKenny/rabatmat-pl"
VAR = "CF_API_TOKEN_RABATMAT_PL"


def env(name):
    return {k: v.strip().strip("\"'") for k, v in (l.split("=", 1) for l in (CRED / name).read_text().splitlines() if "=" in l and not l.startswith("#"))}


cf, p = env(".cloudflare-credentials.env"), env(".rabatmat-pl-credentials.env")
if p.get(VAR):
    raise SystemExit(f"{VAR} already exists in credentials/.rabatmat-pl-credentials.env — nothing to do")
H = {"X-Auth-Email": cf["CF_EMAIL"], "X-Auth-Key": cf.get("CF_GLOBAL_API_KEY") or cf["CF_API_KEY"], "Content-Type": "application/json"}


def api(method, path, body=None):
    req = urllib.request.Request("https://api.cloudflare.com/client/v4" + path, data=json.dumps(body).encode() if body else None, headers=H, method=method)
    return json.load(urllib.request.urlopen(req, timeout=30))


g = {x["name"]: x["id"] for x in api("GET", "/user/tokens/permission_groups")["result"]}
acc, zone = p["CF_ACCOUNT_ID"], p["CF_ZONE_ID"]
body = {"name": "rabatmat-pl CI (static deploy, D1 export/push, R2 read)", "policies": [
    {"effect": "allow", "resources": {f"com.cloudflare.api.account.{acc}": "*"},
     "permission_groups": [{"id": g[n]} for n in ("Workers Scripts Write", "D1 Write", "Workers R2 Storage Read", "Account Settings Read")]},
    {"effect": "allow", "resources": {f"com.cloudflare.api.account.zone.{zone}": "*"}, "permission_groups": [{"id": g["Workers Routes Write"]}]}]}
r = api("POST", "/user/tokens", body)
if not r.get("success"):
    raise SystemExit(f"token not created: {r.get('errors')}")
tok = r["result"]["value"]
f = CRED / ".rabatmat-pl-credentials.env"
f.write_text(f.read_text().rstrip("\n") + f"\n{VAR}={tok}\n")
subprocess.run(["gh", "secret", "set", "CLOUDFLARE_API_TOKEN", "-R", REPO], input=tok.encode(), check=True, capture_output=True)
print("ok: token created, saved to credentials/.rabatmat-pl-credentials.env and to the GitHub secret CLOUDFLARE_API_TOKEN")
