"""City of Ottawa Tree Inventory (OGL-Ottawa) -> data/city_trees.json {trees:[[x,z,speciesIdx,dbh_cm]],species:[..]}"""
import json, os, sys, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
from build_data import ORIGIN, KX, KZ
U='https://maps.ottawa.ca/arcgis/rest/services/Forestry/MapServer/0/'
g=lambda p,**k: json.load(urllib.request.urlopen(U+p+'?'+urllib.parse.urlencode(dict(k,f='json')),timeout=40))
b=json.load(open('data/campus.json',encoding='utf8'))['bounds']; print('bounds',b,'origin',ORIGIN,KX,KZ)
print([f['name'] for f in g('')['fields']])
lat0,lon0=ORIGIN; feats=[]; off=0
while True:
    r=g('query',where='1=1',geometry=f'{lon0-1500/KX},{lat0-1500/abs(KZ)},{lon0+1500/KX},{lat0+1500/abs(KZ)}',geometryType='esriGeometryEnvelope',inSR=4326,outSR=4326,outFields='*',resultOffset=off,resultRecordCount=1000)
    fs=r.get('features',[]); feats+=fs; off+=len(fs)
    if not fs or not r.get('exceededTransferLimit'): break
sp=[]; out=[]
for f in feats:
    a,g0=f['attributes'],f.get('geometry')
    if not g0 or a.get('STATUS')!='Active' or not a.get('SPECIES'): continue
    n=a['SPECIES'].strip()
    if n not in sp: sp.append(n)
    out.append([round((g0['x']-lon0)*KX,1),round(-(g0['y']-lat0)*KZ,1),sp.index(n),a.get('DBH') or 0])
json.dump({'source':'City of Ottawa Tree Inventory (OGL-Ottawa)','species':sp,'trees':out},open('data/city_trees.json','w'),separators=(',',':'))
from collections import Counter
print(len(out),Counter(sp[t[2]] for t in out).most_common(40))
print('within campus box',sum(-450<t[0]<350 and -500<t[1]<800 for t in out))
