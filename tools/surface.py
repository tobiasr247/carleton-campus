"""Lidar first-surface heights along bridges -> data/surface.json (round 6).

Reads data/ottawa/lidar_dsm.tif (tools/fetch_lidar.py; NRCan HRDEM 1 m DSM, City of Ottawa 2020 lidar,
Open Government Licence - Canada) and data/campus.json. For every bridge way (roads[] with bridge, rail[] with bridge)
samples the DSM every 2 m along the centreline: at each sample the median of 5 points across the deck (+-30% of the
width), which rejects railings, lamp posts and cars. Heights use the same datum/shift as data/terrain.json.
Output: {"bridges": {"<id>": {"kind", "s": [arc length..], "y": [deck surface y..]}}, "shift": m}
Run: python -I tools/surface.py   (after tools/terrain.py)
"""
import json, math, os, sys

import numpy as np
import rasterio
from rasterio.warp import transform

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from build_data import ORIGIN, KX, KZ  # noqa: E402

SHIFT = 0.41  # tools/terrain.py lidar datum shift (CGVD2013 -> the contour terrain); printed by terrain.py
OUT = os.path.join(ROOT, "data", "surface.json")


def main():
    data = json.load(open(os.path.join(ROOT, "data", "campus.json"), encoding="utf8"))
    datum = json.load(open(os.path.join(ROOT, "data", "terrain.json")))["datum"]
    ways = [(r, "road") for r in data["roads"] if r.get("bridge")] + [(r, "rail") for r in data["rail"] if r.get("bridge")]
    with rasterio.open(os.path.join(ROOT, "data", "ottawa", "lidar_dsm.tif")) as src:
        dsm = src.read(1).astype(float)
        inv, crs = ~src.transform, src.crs
    out = {}
    for r, kind in ways:
        pts = r["pts"]
        acc = [0.0]
        for a, b in zip(pts, pts[1:]):
            acc.append(acc[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        total = acc[-1]
        if total < 2:
            continue
        n = max(2, int(total / 2) + 1)
        w = r.get("width") or (8 if kind == "rail" else 3)
        xs, zs, ss = [], [], []
        for k in range(n):
            s = total * k / (n - 1)
            a = 0
            while a < len(pts) - 2 and acc[a + 1] < s:
                a += 1
            t = (s - acc[a]) / ((acc[a + 1] - acc[a]) or 1)
            (ax, az), (bx, bz) = pts[a], pts[a + 1]
            L = math.hypot(bx - ax, bz - az) or 1
            nx_, nz_ = -(bz - az) / L, (bx - ax) / L
            for o in (-0.3, -0.15, 0, 0.15, 0.3):
                xs.append(ax + (bx - ax) * t + nx_ * w * o)
                zs.append(az + (bz - az) * t + nz_ * w * o)
            ss.append(round(s, 2))
        lat = [ORIGIN[0] - z / KZ for z in zs]
        lon = [ORIGIN[1] + x / KX for x in xs]
        ex, ey = transform("EPSG:4326", crs, lon, lat)
        cols, rows = inv * (np.array(ex), np.array(ey))
        ci = np.clip(np.floor(cols).astype(int), 0, dsm.shape[1] - 1)
        ri = np.clip(np.floor(rows).astype(int), 0, dsm.shape[0] - 1)
        v = dsm[ri, ci].reshape(n, 5)
        y = np.median(v, axis=1) + SHIFT - datum
        rid = str(r.get("id", ""))
        out[rid or f"{kind}{len(out)}"] = {"kind": kind, "name": r.get("name"), "s": ss, "y": [round(float(q), 2) for q in y]}
    json.dump({"source": "NRCan HRDEM 1 m DSM (City of Ottawa 2020 lidar; Open Government Licence - Canada)",
               "shift": SHIFT, "bridges": out}, open(OUT, "w"), separators=(",", ":"))
    print(f"{len(out)} bridges -> {OUT} ({os.path.getsize(OUT) // 1024} KB)")
    for k, b in list(out.items())[:40]:
        print(f"  {k:>12} {b['kind']:4} {str(b['name'])[:34]:34} len {b['s'][-1]:6.1f}  y {min(b['y']):5.1f}..{max(b['y']):5.1f}")


if __name__ == "__main__":
    main()
