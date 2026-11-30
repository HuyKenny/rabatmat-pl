"""HTTP session with retries for the adapters (plain requests, normal browser UA, no bypass of any block)."""
from __future__ import annotations

import time

import requests

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      "Accept-Language": "pl-PL,pl;q=0.9"}


class Blocked(RuntimeError):
    """The site answered 401/403/429: we stop for this chain (never try to get around it)."""


class Sit:
    def __init__(self):
        self.s = requests.Session()
        self.s.headers.update(UA)

    def get(self, url, tries=3, **kw):
        kw.setdefault("timeout", 90)
        for i in range(tries):
            try:
                r = self.s.get(url, **kw)
            except requests.RequestException:
                if i == tries - 1:
                    raise
                time.sleep(2 * (i + 1))
                continue
            if r.status_code in (401, 403, 429):
                raise Blocked(f"HTTP {r.status_code} {url[:90]}")
            if r.status_code >= 500 and i < tries - 1:
                time.sleep(2 * (i + 1))
                continue
            return r
        return r

    def text(self, url, **kw) -> str:
        r = self.get(url, **kw)
        r.raise_for_status()
        return r.text
