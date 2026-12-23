"""Download Wikimedia Commons reference photos (reference only, into gitignored ref/). python -I tools/fetch_refs.py"""
import json, os, re, sys, time, urllib.parse, urllib.request
UA = {'User-Agent': 'campus-reference-tool/1.0'}
def api(**k):
    u = 'https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode(dict(k, format='json'))
    for i in range(4):
        try:
            r = json.load(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=40))
            if 'error' not in r: return r
        except Exception as e: r = {'error': str(e)}
        time.sleep(4 * (i + 1))
    print('api failed', k, r.get('error')); return {}
def cats(prefix):
    return [c['*'] for c in api(action='query', list='allcategories', acprefix=prefix, aclimit=50).get('query', {}).get('allcategories', [])]
def members(cat):
    r = api(action='query', generator='categorymembers', gcmtitle='Category:' + cat, gcmtype='file', gcmlimit=80,
            prop='imageinfo', iiprop='url|extmetadata', iiurlwidth=1280)
    return list(r.get('query', {}).get('pages', {}).values())
if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    cf = os.path.join(out, 'credits.json')
    credits = json.load(open(cf, encoding='utf8')) if os.path.exists(cf) else {}
    for cat in sys.argv[2:]:
        ms = members(cat); print(cat, len(ms))
        for p in ms:
            ii = p['imageinfo'][0]; m = ii['extmetadata']; u = ii.get('thumburl') or ii['url']
            n = re.sub(r'[^\w.-]+', '_', p['title'][5:])[-90:]
            if not n.lower().endswith(('.jpg', '.jpeg', '.png')) or n in credits: continue
            try:
                b = urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read()
                open(os.path.join(out, n), 'wb').write(b)
                credits[n] = {'page': ii.get('descriptionurl'), 'licence': m.get('LicenseShortName', {}).get('value'), 'date': m.get('DateTimeOriginal', {}).get('value', '')[:20], 'cat': cat}
                print('  ', n, credits[n]['licence'], credits[n]['date'])
            except Exception as e: print('   fail', n, e)
            time.sleep(.5)
        json.dump(credits, open(cf, 'w', encoding='utf8'), indent=1)
