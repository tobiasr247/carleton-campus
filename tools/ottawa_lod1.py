"""City of Ottawa "3D Buildings LOD1" (Carleton University neighbourhood, DXF) -> data/ottawa_lod1.json.

Source: https://open.ottawa.ca  dataset "3D Buildings LOD1", neighbourhood CARLETON UNIVERSITY
(heights = max height from 2020 LiDAR). Open Data Licence v2.0, City of Ottawa.
Download the zip to data/ottawa/carleton_lod1.zip and unzip it there, then:
    python -I tools/ottawa_lod1.py
Output: [{"outer": [[x, z], ...], "base": m, "top": m, "h": m}] in game coordinates (see build_data.py).
"""
import json, math, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from build_data import proj, orient  # noqa: E402

SRC = os.path.join(ROOT, "data", "ottawa", "CARLETON UNIVERSITY.dxf")
OUT = os.path.join(ROOT, "data", "ottawa_lod1.json")

# MTM zone 9 (NAD83): transverse Mercator, lon0 -76.5, k0 0.9999, false easting 304800.
A, F = 6378137.0, 1 / 298.257222101
E2 = F * (2 - F)
EP2 = E2 / (1 - E2)
LON0, K0, FE = math.radians(-76.5), 0.9999, 304800.0


def mtm9_to_latlon(x, y):
    m = y / K0
    mu = m / (A * (1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256))
    e1 = (1 - math.sqrt(1 - E2)) / (1 + math.sqrt(1 - E2))
    p = (mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * math.sin(2 * mu)
         + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * math.sin(4 * mu)
         + (151 * e1 ** 3 / 96) * math.sin(6 * mu))
    c1 = EP2 * math.cos(p) ** 2
    t1 = math.tan(p) ** 2
    n1 = A / math.sqrt(1 - E2 * math.sin(p) ** 2)
    r1 = A * (1 - E2) / (1 - E2 * math.sin(p) ** 2) ** 1.5
    d = (x - FE) / (n1 * K0)
    lat = p - (n1 * math.tan(p) / r1) * (d ** 2 / 2 - (5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * EP2) * d ** 4 / 24
                                         + (61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * EP2 - 3 * c1 ** 2) * d ** 6 / 720)
    lon = LON0 + (d - (1 + 2 * t1 + c1) * d ** 3 / 6
                  + (5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * EP2 + 24 * t1 ** 2) * d ** 5 / 120) / math.cos(p)
    return math.degrees(lat), math.degrees(lon)


def read_meshes(path):
    L = open(path, encoding="latin1").read().replace("\r", "").split("\n")
    k = L.index("ENTITIES") - 1
    meshes, cur, v = [], None, None
    while k < len(L) - 1:
        c, val = L[k].strip(), L[k + 1].strip()
        k += 2
        if c == "0":
            if v is not None and cur is not None:
                cur.append(v)
            v = None
            if val == "POLYLINE":
                cur = []
                meshes.append(cur)
            elif val == "VERTEX":
                v = {}
            elif val == "SEQEND":
                cur = None
            elif val == "ENDSEC":
                break
        elif v is not None and c in ("10", "20", "30", "70", "71", "72", "73", "74"):
            v[c] = float(val)
    out = []
    for m in meshes:
        pts = [p for p in m if int(p.get("70", 0)) == 192]  # 192 = polyface vertex; 128 = face record
        faces = [[abs(int(p[c])) for c in ("71", "72", "73", "74") if int(p.get(c, 0))]
                 for p in m if int(p.get("70", 0)) == 128]
        out.append((pts, faces))
    return out


def outline(pts, faces):
    """Footprint ring = boundary edges of the top faces (faces whose vertices are all at max z)."""
    top = max(p["30"] for p in pts)
    tops = [f for f in faces if all(abs(pts[i - 1]["30"] - top) < 0.05 for i in f)]
    edges = {}
    for f in tops:
        for a, b in zip(f, f[1:] + f[:1]):
            key = (min(a, b), max(a, b))
            edges[key] = edges.get(key, 0) + 1
    bnd = [k for k, n in edges.items() if n == 1]
    if not bnd:
        return None
    adj = {}
    for a, b in bnd:
        adj.setdefault(a, []).append(b)
        adj.setdefault(b, []).append(a)
    start = bnd[0][0]
    ring, prev, cur = [start], None, start
    while True:
        nxt = [n for n in adj[cur] if n != prev]
        if not nxt or nxt[0] == start:
            break
        prev, cur = cur, nxt[0]
        ring.append(cur)
        if len(ring) > len(pts):
            break
    return [pts[i - 1] for i in ring]


def main():
    res = []
    for pts, faces in read_meshes(SRC):
        if len(pts) < 3:
            continue
        ring = outline(pts, faces) or pts
        base, top = min(p["30"] for p in pts), max(p["30"] for p in pts)
        xz = [proj(*mtm9_to_latlon(p["10"], p["20"])) for p in ring]
        res.append({"outer": orient(xz, True), "base": round(base, 2), "top": round(top, 2), "h": round(top - base, 1)})
    json.dump(res, open(OUT, "w", encoding="utf8"), separators=(",", ":"))
    hs = sorted(r["h"] for r in res)
    print(f"{len(res)} LOD1 blocks -> {OUT}; heights min {hs[0]} median {hs[len(hs)//2]} max {hs[-1]}")


if __name__ == "__main__":
    main()
