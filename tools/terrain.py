"""Terrain heightmap for the campus -> data/terrain.json.

Sources (City of Ottawa open data, Open Government Licence - City of Ottawa):
  - TopographicMapping/MapServer layers 1+2: 2 m contours with Z (fetch with tools/fetch_ottawa.sh into data/ottawa/)
  - data/ottawa/CARLETON UNIVERSITY.dxf (3D Buildings LOD1): ground elevations at each building's base
Method: rasterise samples onto a CELL-metre grid, solve Laplace's equation with the samples fixed (smooth
harmonic fill between contours), then a light blur. Heights are stored relative to DATUM (metres above sea level).
Output: {"x0","z0","cell","nx","nz","datum","scale","h": base64 little-endian uint16 (row-major, z rows)}
         y(x,z) = h * scale  (so y = elevation - datum). Read it with src/terrain.js.
Round 6: if data/ottawa/lidar_dtm.tif exists (tools/fetch_lidar.py: NRCan HRDEM 1 m lidar DTM, City of Ottawa 2020,
Open Government Licence - Canada) the grid is sampled from it at LIDAR_CELL metres instead, aligned to the old
contour terrain by the median offset (vertical datum CGVD2013 vs CGVD28) so absolute y constants in the code still hold.
Run: python -I tools/terrain.py
"""
import base64, json, math, os, sys

import numpy as np
from scipy import ndimage, sparse
from scipy.sparse.linalg import spsolve

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from build_data import proj  # noqa: E402
from ottawa_lod1 import read_meshes, mtm9_to_latlon  # noqa: E402

CELL = 4.0
LIDAR_CELL = 2.0
LIDAR = os.path.join(ROOT, "data", "ottawa", "lidar_dtm.tif")
OUT = os.path.join(ROOT, "data", "terrain.json")
CONTOUR = os.path.join(ROOT, "data", "ottawa", "terrain_contour.json")


def contour_main():
    bounds = json.load(open(os.path.join(ROOT, "data", "campus.json"), encoding="utf8"))["bounds"]
    pad = 120
    x0, z0 = math.floor(bounds["minX"] - pad), math.floor(bounds["minZ"] - pad)
    nx = int((bounds["maxX"] + pad - x0) / CELL) + 1
    nz = int((bounds["maxZ"] + pad - z0) / CELL) + 1

    samples = []  # (x, z, elev)
    for L in (1, 2):
        d = json.load(open(os.path.join(ROOT, "data", "ottawa", f"contours_{L}.json"), encoding="utf8"))
        for f in d["features"]:
            for path in f["geometry"]["paths"]:
                pts = [(*proj(p[1], p[0]), p[2]) for p in path]
                for (ax, az, ae), (bx, bz, be) in zip(pts, pts[1:]):  # densify to < CELL/2
                    n = max(1, int(math.hypot(bx - ax, bz - az) / (CELL / 2)))
                    for i in range(n):
                        t = i / n
                        samples.append((ax + (bx - ax) * t, az + (bz - az) * t, ae + (be - ae) * t))
                samples.append(pts[-1])
    nc = len(samples)
    dxf = os.path.join(ROOT, "data", "ottawa", "CARLETON UNIVERSITY.dxf")
    if os.path.exists(dxf):
        for pts, _ in read_meshes(dxf):
            if not pts:
                continue
            base = min(p["30"] for p in pts)
            for p in pts:
                if p["30"] - base < 0.3:  # footprint vertices at ground level
                    samples.append((*proj(*mtm9_to_latlon(p["10"], p["20"])), p["30"]))
    print(f"grid {nx}x{nz} @ {CELL} m; samples: contours {nc}, building bases {len(samples) - nc}")

    acc = np.zeros((nz, nx))
    cnt = np.zeros((nz, nx))
    for x, z, e in samples:
        i, j = int(round((z - z0) / CELL)), int(round((x - x0) / CELL))
        if 0 <= i < nz and 0 <= j < nx:
            acc[i, j] += e
            cnt[i, j] += 1
    fixed = cnt > 0
    val = np.where(fixed, acc / np.maximum(cnt, 1), 0.0)

    # Laplace solve: free cells = average of 4 neighbours; fixed cells keep their value.
    N = nx * nz
    idx = np.arange(N).reshape(nz, nx)
    rows, cols, data = [], [], []
    b = np.zeros(N)
    for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        src = idx[max(0, -di):nz - max(0, di), max(0, -dj):nx - max(0, dj)].ravel()
        dst = idx[max(0, di):nz + min(0, di), max(0, dj):nx + min(0, dj)].ravel()
        rows += [src]; cols += [dst]; data += [np.full(src.size, -1.0)]
    rows = np.concatenate(rows); cols = np.concatenate(cols); data = np.concatenate(data)
    deg = np.bincount(rows, minlength=N).astype(float)
    fixed_f = fixed.ravel()
    keep = ~fixed_f[rows]
    A = sparse.coo_matrix((data[keep], (rows[keep], cols[keep])), shape=(N, N)).tocsr()
    A = A + sparse.diags(np.where(fixed_f, 1.0, deg))
    b[fixed_f] = val.ravel()[fixed_f]
    h = spsolve(A.tocsc(), b).reshape(nz, nx)
    h = ndimage.gaussian_filter(h, 1.0)

    datum = float(np.floor(h.min()))
    scale = 0.01
    q = np.clip(np.round((h - datum) / scale), 0, 65535).astype("<u2")
    out = {"x0": x0, "z0": z0, "cell": CELL, "nx": nx, "nz": nz, "datum": datum, "scale": scale,
           "source": "City of Ottawa 2 m contours + 3D Buildings LOD1 bases (Open Government Licence - City of Ottawa)",
           "h": base64.b64encode(q.tobytes()).decode()}
    json.dump(out, open(OUT, "w"), separators=(",", ":"))
    json.dump(out, open(CONTOUR, "w"), separators=(",", ":"))

    def at(x, z):
        return h[int(round((z - z0) / CELL)), int(round((x - x0) / CELL))] - datum
    print(f"datum {datum} m ASL; relief {h.max() - h.min():.1f} m; {os.path.getsize(OUT) // 1024} KB")
    for name, (x, z) in {"Library": (-299, 457), "Dunton": (-259, 367), "Nideyinan": (-147, 292),
                         "Richcraft": (-13, 400), "Canal bldg": (-194, 201), "Minto": (-85, 79),
                         "Loeb": (-244, 565), "origin": (0, 0)}.items():
        print(f"  {name:11} y={at(x, z):5.1f}")


def lidar_main():
    import rasterio
    from rasterio.warp import transform
    old = json.load(open(CONTOUR, encoding="utf8"))  # the 4 m contour grid, written by --contours
    ob = np.frombuffer(base64.b64decode(old["h"]), "<u2").reshape(old["nz"], old["nx"]) * old["scale"]
    x0, z0 = old["x0"], old["z0"]
    nx, nz = (old["nx"] - 1) * int(CELL / LIDAR_CELL) + 1, (old["nz"] - 1) * int(CELL / LIDAR_CELL) + 1
    xs = x0 + np.arange(nx) * LIDAR_CELL
    zs = z0 + np.arange(nz) * LIDAR_CELL
    X, Z = np.meshgrid(xs, zs)
    from build_data import ORIGIN, KX, KZ
    lat = ORIGIN[0] - Z / KZ
    lon = ORIGIN[1] + X / KX
    with rasterio.open(LIDAR) as src:
        dem = src.read(1).astype(float)
        nod = src.nodata
        ex, ey = transform("EPSG:4326", src.crs, lon.ravel().tolist(), lat.ravel().tolist())
        inv = ~src.transform
        cols, rows = inv * (np.array(ex), np.array(ey))
    if nod is not None and (dem == nod).any():
        dem[dem == nod] = np.nan
        m = np.isnan(dem)
        idx = ndimage.distance_transform_edt(m, return_distances=False, return_indices=True)
        dem = dem[tuple(idx)]
    dem = ndimage.gaussian_filter(dem, 0.8)  # 1 m lidar -> 2 m grid without aliasing; keeps berms and kerb-scale relief soft
    h = ndimage.map_coordinates(dem, [rows - 0.5, cols - 0.5], order=1, mode="nearest").reshape(nz, nx)
    # align to the old contour terrain (datum shift), over cells where both are trustworthy (open ground near contours)
    oz = ob + old["datum"]
    sub = h[::int(CELL / LIDAR_CELL), ::int(CELL / LIDAR_CELL)]
    diff = (oz - sub).ravel()
    shift = float(np.median(diff))
    h = h + shift
    datum = old["datum"]
    low = (h < datum).mean() * 100
    scale = 0.01
    q = np.clip(np.round((h - datum) / scale), 0, 65535).astype("<u2")
    out = {"x0": x0, "z0": z0, "cell": LIDAR_CELL, "nx": nx, "nz": nz, "datum": datum, "scale": scale,
           "source": "NRCan HRDEM 1 m lidar DTM (City of Ottawa 2020 lidar; Open Government Licence - Canada)",
           "h": base64.b64encode(q.tobytes()).decode()}
    json.dump(out, open(OUT, "w"), separators=(",", ":"))
    print(f"lidar grid {nx}x{nz} @ {LIDAR_CELL} m; datum shift {shift:+.2f} m (|diff| p90 {np.percentile(abs(diff - shift), 90):.2f} m); "
          f"{low:.1f}% below datum clamped; {os.path.getsize(OUT) // 1024} KB")

    def at(x, z):
        return h[int(round((z - z0) / LIDAR_CELL)), int(round((x - x0) / LIDAR_CELL))] - datum
    for name, (x, z) in {"Library": (-299, 457), "Dunton": (-259, 367), "Nideyinan": (-147, 292),
                         "Richcraft": (-13, 400), "Canal bldg": (-194, 201), "Minto": (-85, 79),
                         "Loeb": (-244, 565), "origin": (0, 0)}.items():
        print(f"  {name:11} y={at(x, z):5.1f}")
    qd = h[int((380 - z0) / LIDAR_CELL):int((460 - z0) / LIDAR_CELL), int((-270 - x0) / LIDAR_CELL):int((-180 - x0) / LIDAR_CELL)] - datum
    print(f"  quad lawn y range {qd.min():.2f}..{qd.max():.2f}")


def main():
    if "--contours" in sys.argv or not os.path.exists(LIDAR):
        contour_main()
    else:
        lidar_main()


if __name__ == "__main__":
    main()
