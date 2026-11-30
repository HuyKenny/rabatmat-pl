# Audit helper (30. 11. 2026): reads credentials from ~/ai/credentials, writes under tmp/. Usage: see header of the script body.
import re,json,os,time,urllib.request,urllib.parse
env={}
for f in ['.kuponmat-credentials.env','.rabatmat-pl-credentials.env']:
    for l in open('/home/kenny/ai/credentials/'+f):
        m=re.match(r'^([A-Z0-9_]+)=(.*)$',l.strip())
        if m: env[m[1]]=m[2].strip('"\'')
def get(u):
    for i in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request(u,headers={'Authorization':'Bearer '+env['CJ_API_KEY']}),timeout=60).read().decode()
        except Exception as e: time.sleep(2)
    return ''
x=open('tmp/cj-adv.xml').read()
advs=[]
for a in re.findall(r'<advertiser>(.*?)</advertiser>',x,re.S):
    g=lambda t:(re.search(f'<{t}>(.*?)</{t}>',a,re.S) or [None,''])[1]
    advs.append(dict(id=g('advertiser-id'),name=g('advertiser-name'),url=g('program-url'),cat=re.sub('<.*?>',' ',g('primary-category')).strip(),actions=re.findall(r'<name>(.*?)</name>',a)))
out=[]
for a in advs:
    pl_actions=[n for n in a['actions'] if re.search(r'\.pl\b|_pl\b|\bpl\b',n,re.I)]
    links=[]
    for p in (1,2,3):
        q=urllib.parse.urlencode({'website-id':env['CJ_WEBSITE_ID_PL'],'advertiser-ids':a['id'],'records-per-page':100,'page-number':p})
        t=get('https://link-search.api.cj.com/v2/link-search?'+q)
        ls=re.findall(r'<link>(.*?)</link>',t,re.S)
        for l in ls:
            g=lambda tg:(re.search(f'<{tg}>(.*?)</{tg}>',l,re.S) or [None,''])[1].strip()
            links.append(dict(click=g('clickUrl'),dest=g('destination').replace('&amp;','&'),tc=g('targeted-countries'),type=g('link-type'),deep=g('allow-deep-linking')=='true',lang=g('language'),rel=g('relationship-status')))
        m=re.search(r'total-matched="(\d+)"',t)
        if not m or int(m[1])<=p*100: break
    pl=[l for l in links if l['rel']=='joined' and l['click'] and (re.search(r'\bPL\b',l['tc']) or re.search(r'^https?://[^/]*\.pl(/|$)',l['dest']))]
    out.append(dict(a,pl_actions=pl_actions,nlinks=len(links),pl_links=pl[:8],tcs=sorted({l['tc'] for l in links})[:6]))
    print(a['id'],a['name'],len(links),len(pl),flush=True)
json.dump(out,open('tmp/cj-audit.json','w'),indent=1)
print('DONE')
