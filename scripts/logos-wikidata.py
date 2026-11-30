# Audit helper (30. 11. 2026): reads credentials from ~/ai/credentials, writes under tmp/. Usage: see header of the script body.
import json,urllib.request,urllib.parse,io,re,os
from PIL import Image,ImageDraw
UA={'User-Agent':'RabatmatLogoBot/1.0 (https://rabatmat.pl)'}
def j(u): return json.load(urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=20))
names={'apollostore':'Apollo Store','brainmarket':'Brainmarket','byrokko':'Byrokko','carvertical':'carVertical','dedoles':'Dedoles','ekouaer':'Ekouaer','esky':'eSky','expondo':'Expondo','factcool':'Factcool','heliumking':'Heliumking','hp':'HP','lelosi':'Lelosi','libristo':'Libristo','noblepanacea':'Noble Panacea','oneplus':'OnePlus','siksilk':'SikSilk','thestreets':'The Streets','tous':'TOUS','vitapur-home':'Vitapur','booking':'Booking.com'}
os.makedirs('tmp/wd',exist_ok=True); got={}
for k,n in names.items():
    for lang in ('en','pl','cs'):
        try:
            r=j('https://www.wikidata.org/w/api.php?'+urllib.parse.urlencode(dict(action='wbsearchentities',search=n,language=lang,limit=5,format='json')))
            for e in r['search']:
                c=j('https://www.wikidata.org/w/api.php?'+urllib.parse.urlencode(dict(action='wbgetclaims',entity=e['id'],property='P154',format='json')))
                cl=c.get('claims',{}).get('P154')
                if not cl: continue
                fn=cl[0]['mainsnak']['datavalue']['value']
                u='https://commons.wikimedia.org/wiki/Special:FilePath/'+urllib.parse.quote(fn)+'?width=500'
                b=urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=25).read()
                im=Image.open(io.BytesIO(b)); im.load(); im=im.convert('RGBA')
                im.save(f'tmp/wd/{k}.png'); got[k]=(e['id'],e.get('description'),fn,im.size); raise StopIteration
        except StopIteration: break
        except Exception as ex: pass
for k,v in got.items(): print(k,v)
print('missing',[k for k in names if k not in got])
W,H=230,130; ks=list(got)
sheet=Image.new('RGB',(W*4,H*((len(ks)+3)//4)),'white')
for i,k in enumerate(ks):
    im=Image.open(f'tmp/wd/{k}.png'); im.thumbnail((W-10,H-24)); bg=Image.new('RGBA',(W,H),'#e8e8e8'); bg.paste(im,(5,3),im)
    ImageDraw.Draw(bg).text((4,H-16),f'{k} {got[k][1] or ""}'[:40],fill='black'); sheet.paste(bg.convert('RGB'),((i%4)*W,(i//4)*H))
sheet.save('/tmp/claude-1000/-home-kenny-ai/30b3ca13-4b04-45b1-8ece-5735807d2e41/scratchpad/wd.png')
