#!/usr/bin/env python3
"""rabatmat.pl: create the Cloudflare API token that lets flyers.yml WRITE leaflet images to R2 (run by Kenny: `! python3 apps/rabatmat-pl/scripts/flyers/r2-token.py`).

The CI token from scripts/static/cf-token.py has only "Workers R2 Storage Read", so sync.py gets HTTP 403 on R2 PUT. This makes a second token with
"Workers R2 Storage Write" (account scope, R2 only), appends it to credentials/.rabatmat-pl-credentials.env as CF_R2_TOKEN_RABATMAT_PL (append, never
overwrite) and sets the GitHub secret CLOUDFLARE_R2_TOKEN of HuyKenny/rabatmat-pl. Nothing is printed except status.
"""
import json
import subprocess
import urllib.request
from pathlib import Path

CRED = Path("/home/kenny/ai/credentials")
REPO = "HuyKenny/rabatmat-pl"
VAR = "CF_R2_TOKEN_RABATMAT_PL"


def env(name):
    return {k: v.strip().strip("\"'") for k, v in (l.split("=", 1) for l in (CRED / name).read_text().splitlines() if "=" in l and not l.startswith("#"))}


cf, p = env(".cloudflare-credentials.env"), env(".rabatmat-pl-credentials.env")
if p.get(VAR):
    raise SystemExit(f"{VAR} already exists — nothing to do")
H = {"X-Auth-Email": cf["CF_EMAIL"], "X-Auth-Key": cf.get("CF_GLOBAL_API_KEY") or cf["CF_API_KEY"], "Content-Type": "application/json"}


def api(method, path, body=None):
    req = urllib.request.Request("https://api.cloudflare.com/client/v4" + path, data=json.dumps(body).encode() if body else None, headers=H, method=method)
    return json.load(urllib.request.urlopen(req, timeout=30))


g = {x["name"]: x["id"] for x in api("GET", "/user/tokens/permission_groups")["result"]}
acc = p["CF_ACCOUNT_ID"]
body = {"name": "rabatmat-pl flyers (R2 write)", "policies": [
    {"effect": "allow", "resources": {f"com.cloudflare.api.account.{acc}": "*"}, "permission_groups": [{"id": g["Workers R2 Storage Write"]}]}]}
r = api("POST", "/user/tokens", body)
if not r.get("success"):
    raise SystemExit(f"token not created: {r.get('errors')}")
tok = r["result"]["value"]
f = CRED / ".rabatmat-pl-credentials.env"
f.write_text(f.read_text().rstrip("\n") + f"\n{VAR}={tok}\n")
subprocess.run(["gh", "secret", "set", "CLOUDFLARE_R2_TOKEN", "-R", REPO], input=tok.encode(), check=True, capture_output=True)
print("ok: R2 write token saved to credentials/.rabatmat-pl-credentials.env and GitHub secret CLOUDFLARE_R2_TOKEN")
