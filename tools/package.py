"""Build dist/campus-drive.zip for itch.io (HTML5, index.html at the root). Three.js is bundled, so the zip needs no CDN.
python -I tools/package.py"""
import os, re, urllib.request, zipfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/'; CACHE = 'dist/vendor'
def get(path):  # path inside the three package, cached on disk
    f = os.path.join(CACHE, path)
    if not os.path.exists(f):
        os.makedirs(os.path.dirname(f), exist_ok=True)
        open(f, 'wb').write(urllib.request.urlopen(CDN + path, timeout=60).read())
    return f
need, seen = ['build/three.module.js'], set()
src = [os.path.join(d, f) for d, _, fs in os.walk('src') for f in fs if f.endswith('.js')]
for f in src: need += ['examples/jsm/' + m for m in re.findall(r"['\"]three/addons/([^'\"]+)['\"]", open(f, encoding='utf8').read())]
while need:  # follow relative imports
    p = need.pop()
    if p in seen: continue
    seen.add(p)
    for m in re.findall(r"from\s*['\"](\.{1,2}/[^'\"]+)['\"]", open(get(p), encoding='utf8').read()):
        need.append(os.path.normpath(os.path.join(os.path.dirname(p), m)).replace('\\', '/'))
html = open('index.html', encoding='utf8').read().replace(CDN, './vendor/')
DATA = sorted(set(re.findall(r"['\"`](data/[\w.-]+\.json)", ''.join(open(f, encoding='utf8').read() for f in src))))
files = src + DATA + [os.path.join(d, f) for d, _, fs in os.walk('assets') for f in fs]
with zipfile.ZipFile('dist/campus-drive.zip', 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    z.writestr('index.html', html)
    for f in files: z.write(f, f.replace('\\', '/'))
    for p in seen: z.write(get(p), 'vendor/' + p)
    n = len(z.namelist()); raw = sum(i.file_size for i in z.infolist())
print('data:', DATA); print(f'{n} files, {raw/1e6:.1f} MB unpacked, {os.path.getsize("dist/campus-drive.zip")/1e6:.1f} MB zip (itch.io limits: 1000 files, 500 MB)')
