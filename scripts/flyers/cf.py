"""Cloudflare REST client for D1 + R2 (rabatmat.pl). Secrets only from the environment (GitHub Actions) or the local credentials file; never printed."""
from __future__ import annotations

import os
import urllib.parse
from pathlib import Path

import requests

D1_ID = "9927a172-25fb-4bcb-8970-8ab1ef0cf3d3"
BUCKET = "rabatmat-pl-media"
CRED_FILE = Path("/home/kenny/ai/credentials/.rabatmat-pl-credentials.env")


def _file_env() -> dict:
    out = {}
    if CRED_FILE.exists():
        for line in CRED_FILE.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.strip().split("=", 1)
                out[k] = v.strip().strip("\"'")
    return out


class Cf:
    def __init__(self):
        f = _file_env()
        pick = lambda *names: next((os.environ[n] for n in names if os.environ.get(n)), None) or next((f[n] for n in names if f.get(n)), None)
        self.acc = pick("CF_ACCOUNT_ID", "CLOUDFLARE_ACCOUNT_ID")
        tok = pick("CF_API_TOKEN", "CLOUDFLARE_API_TOKEN", "CF_API_TOKEN_RABATMAT_PL")
        if not (self.acc and tok):
            raise SystemExit("missing Cloudflare account id / API token (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN)")
        self.db = pick("CF_D1_PRODUCTION_ID") or D1_ID
        r2tok = pick("CLOUDFLARE_R2_TOKEN", "CF_R2_TOKEN_RABATMAT_PL") or tok          # optional separate token with R2 write
        self.h = {"Authorization": f"Bearer {tok}"}
        self.h_r2 = {"Authorization": f"Bearer {r2tok}"}
        self.api = f"https://api.cloudflare.com/client/v4/accounts/{self.acc}"
        self.s = requests.Session()

    def _post(self, body):
        for i in range(3):
            try:
                r = self.s.post(f"{self.api}/d1/database/{self.db}/query", json=body, headers=self.h, timeout=120)
            except requests.RequestException as e:
                if i == 2:
                    raise RuntimeError(f"D1 connection: {type(e).__name__}")
                continue
            if r.status_code == 200 and r.json().get("success"):
                return r.json()["result"]
            if r.status_code < 500 and r.status_code != 429:
                break
        raise RuntimeError(f"D1: HTTP {r.status_code} {r.text[:300]}")

    def d1(self, sql, params=None):
        return self._post({"sql": sql, "params": params or []})[0].get("results", [])

    def d1_batch(self, stmts):
        self._post({"batch": [{"sql": s, "params": p} for s, p in stmts]})

    def r2_put(self, key: str, data: bytes):
        url = f"{self.api}/r2/buckets/{BUCKET}/objects/{urllib.parse.quote(key, safe='/')}"
        for i in range(3):
            try:
                r = self.s.put(url, data=data, headers={**self.h_r2, "Content-Type": "image/webp",
                               "Cache-Control": "public, max-age=31536000, immutable"}, timeout=120)
            except requests.RequestException:
                if i == 2:
                    raise
                continue
            if r.status_code < 300:
                return
            if r.status_code < 500 and r.status_code != 429:
                break
        raise RuntimeError(f"R2 PUT {key}: HTTP {r.status_code} {r.text[:160]}")

    def r2_delete(self, key: str):
        r = self.s.delete(f"{self.api}/r2/buckets/{BUCKET}/objects/{urllib.parse.quote(key, safe='/')}", headers=self.h_r2, timeout=60)
        return r.status_code
