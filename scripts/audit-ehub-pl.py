# Audit helper (30. 11. 2026): reads credentials from ~/ai/credentials, writes under tmp/. Usage: see header of the script body.
import json,re,urllib.request,concurrent.futures as cf,ssl
d=json.load(open('tmp/ehub-all.json'))
cand=[]
for c in d:
    if not any(g['status']=='approved' for g in c['commissionGroups']): continue
    if any(r['name']=='Propagace na kupónových webech' for r in c['restrictions']): continue
    if c['country']=='other' and '.pl' in (c.get('web') or ''): continue
    if c.get('web'): cand.append(c)
print(len(cand),flush=True)
ctx=ssl.create_default_context(); ctx.check_hostname=False; ctx.verify_mode=ssl.CERT_NONE
def scan(c):
    try:
        r=urllib.request.urlopen(urllib.request.Request(c['web'],headers={'User-Agent':'Mozilla/5.0 (X11; Linux x86_64) Chrome/120 Safari/537.36','Accept-Language':'pl,cs;q=0.8'}),timeout=15,context=ctx)
        h=r.read(600000).decode('utf8','ignore'); final=r.geturl()
    except Exception as e:
        return dict(id=c['id'],name=c['name'],web=c['web'],err=str(e)[:40])
    hl=re.findall(r'<link[^>]+hreflang=["\']pl(?:-PL)?["\'][^>]*>',h,re.I)
    pls=set(re.findall(r'href=["\'](https?://[^"\']*?\.pl(?:/[^"\']*)?)["\']',h,re.I))
    pls={u for u in pls if not re.search(r'facebook|google|youtube|instagram|heureka|zbozi',u)}
    sw=re.findall(r'href=["\']([^"\']*?(?:/pl/|/pl-pl/|pl\.)[^"\']*)["\']',h,re.I)[:3]
    txt=re.sub(r'<script.*?</script>|<style.*?</style>|<[^>]+>',' ',h,flags=re.S)
    m=re.search(r'.{40}(?:doru[cč]ujeme|doručení|doprava|dod[aá]v[aá]me|rozvoz)[^.]{0,80}(?:Polsk|Poland|PL\b)[^.]{0,40}',txt,re.I)
    m2=re.search(r'.{30}(?:Polsko|Polska|Poland)\b.{30}',txt)
    return dict(id=c['id'],name=c['name'],web=c['web'],country=c['country'],hreflang=hl[:1],pl_links=sorted(pls)[:3],sw=sw,ship=m.group(0) if m else None,mention=m2.group(0) if m2 else None)
with cf.ThreadPoolExecutor(16) as ex: res=list(ex.map(scan,cand))
json.dump(res,open('tmp/ehub-scan.json','w'),ensure_ascii=False,indent=1)
print('DONE')
