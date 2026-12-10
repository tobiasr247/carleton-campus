"""Tree crowns from the NRCan HRDEM 1 m lidar (DSM - DTM) -> data/canopy.json.

Round 7: the OSM tree layer has 2204 points, far fewer than the real canopy. The lidar first surface (DSM) minus bare
earth (DTM) is vegetation height wherever no building, bridge or rail deck stands. Tree tops = local maxima of the
smoothed height model; crown radius = how far the crown stays above half the top height (clamped). Output:
{"trees": [[x, z, h, r], ...]} in game metres (x east, z south), h = tree height above ground, r = crown radius.
Licence: Open Government Licence - Canada (credited in index.html). Run: python -I tools/canopy.py
"""
import json, math, os, sys

import numpy as np
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from build_data import ORIGIN, KX, KZ  # noqa: E402

DSM = os.path.join(ROOT, "data", "ottawa", "lidar_dsm.tif")
DTM = os.path.join(ROOT, "data", "ottawa", "lidar_dtm.tif")
OUT = os.path.join(ROOT, "data", "canopy.json")
MIN_H, MAX_H = 3.5, 32.0


def main():
    import rasterio
    from rasterio.features import rasterize
    from rasterio.warp import transform
    d = json.load(open(os.path.join(ROOT, "data", "campus.json"), encoding="utf8"))
    with rasterio.open(DSM) as s1, rasterio.open(DTM) as s2:
        dsm, dtm, T, crs, shape = s1.read(1).astype(float), s2.read(1).astype(float), s1.transform, s1.crs, s1.shape
    bad = (dsm < -1000) | (dtm < -1000)
    chm = np.where(bad, 0, dsm - dtm)

    def to_crs(pts):  # game x,z -> raster CRS
        lon = [ORIGIN[1] + x / KX for x, z in pts]
        lat = [ORIGIN[0] - z / KZ for x, z in pts]
        ex, ey = transform("EPSG:4326", crs, lon, lat)
        return list(zip(ex, ey))

    def seg_polys(pts, w):  # buffered polyline as one quad per segment
        out = []
        for (ax, az), (bx, bz) in zip(pts, pts[1:]):
            L = math.hypot(bx - ax, bz - az) or 1
            nx, nz = -(bz - az) / L * w / 2, (bx - ax) / L * w / 2
            out.append([(ax + nx, az + nz), (bx + nx, bz + nz), (bx - nx, bz - nz), (ax - nx, az - nz)])
        return out

    shapes = []
    for b in d["buildings"]:  # buildings + 2 m (eaves, lidar edge smear)
        ring = b["outer"]
        shapes += [{"type": "Polygon", "coordinates": [to_crs(q + [q[0]])]} for q in seg_polys(ring + [ring[0]], 4)]
        shapes.append({"type": "Polygon", "coordinates": [to_crs(ring + [ring[0]])]})
    for r in d["roads"]:  # bridge decks and covered ways read as "tall" in the DSM
        if r.get("bridge") or r.get("covered") or (r.get("layer") or 0) > 0:
            shapes += [{"type": "Polygon", "coordinates": [to_crs(q + [q[0]])]} for q in seg_polys(r["pts"], (r.get("width") or 4) + 6)]
    for r in d["rail"]:
        if r.get("bridge"):
            shapes += [{"type": "Polygon", "coordinates": [to_crs(q + [q[0]])]} for q in seg_polys(r["pts"], 14)]
    mask = rasterize([(s, 1) for s in shapes], out_shape=shape, transform=T, fill=0, dtype="uint8").astype(bool)
    chm[mask] = 0
    chm[(chm < 2.0) | (chm > 40)] = 0
    # remove thin tall things (lamp posts, poles, wires): a crown has >= 6 m2 of canopy around its top
    cover = ndimage.uniform_filter((chm > 2.5).astype(float), 3)
    chm[cover < 0.6] = 0
    sm = ndimage.gaussian_filter(chm, 1.0)
    # tops: local maxima, window grows with height (big crowns hold one top)
    mx5 = ndimage.maximum_filter(sm, 5)
    mx9 = ndimage.maximum_filter(sm, 9)
    tops = (sm >= MIN_H) & (((sm < 12) & (sm == mx5)) | ((sm >= 12) & (sm == mx9)))
    rows, cols = np.nonzero(tops)
    ex, ey = T * (cols + 0.5, rows + 0.5)
    lon, lat = transform(crs, "EPSG:4326", list(ex), list(ey))
    xs = (np.array(lon) - ORIGIN[1]) * KX
    zs = (ORIGIN[0] - np.array(lat)) * KZ
    trees = []
    for r_, c_, x, z in zip(rows, cols, xs, zs):
        h = float(min(sm[r_, c_], MAX_H))
        # crown radius: mean distance (8 rays) until the canopy falls below half the top height
        dist = []
        for dr, dc in ((0, 1), (1, 0), (0, -1), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            k, step = 1, math.hypot(dr, dc)
            while k < 9:
                rr, cc = r_ + dr * k, c_ + dc * k
                if not (0 <= rr < shape[0] and 0 <= cc < shape[1]) or chm[rr, cc] < h * 0.5:
                    break
                k += 1
            dist.append(k * step)
        rad = float(np.clip(np.mean(dist), 1.2, 7.5))
        trees.append([round(float(x), 1), round(float(z), 1), round(h, 1), round(rad, 1)])
    json.dump({"source": "NRCan HRDEM 1 m lidar DSM-DTM (City of Ottawa 2020; Open Government Licence - Canada)",
               "trees": trees}, open(OUT, "w"), separators=(",", ":"))
    hs = np.array([t[2] for t in trees])
    print(f"{len(trees)} crowns; height p10/50/90 {np.percentile(hs, 10):.1f}/{np.percentile(hs, 50):.1f}/{np.percentile(hs, 90):.1f} m; "
          f"{os.path.getsize(OUT) // 1024} KB")
    quad = [t for t in trees if -300 < t[0] < -180 and 370 < t[1] < 470]
    print(f"  quad box (-300..-180, 370..470): {len(quad)} crowns; OSM trees there: "
          f"{sum(1 for x, z in d['trees'] if -300 < x < -180 and 370 < z < 470)}")


if __name__ == "__main__":
    main()
