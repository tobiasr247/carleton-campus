"""Clip the campus window out of NRCan HRDEM 1 m lidar DEMs (cloud-optimised GeoTIFFs) into data/ottawa/.

Source: Natural Resources Canada, HRDEM / CanElevation series, project VILLE_OTTAWA-Ottawa_Gatineau_2020-1m
(City of Ottawa 2020 lidar). Licence: Open Government Licence - Canada.
  dtm = bare earth, dsm = first surface (roofs, decks, trees).
Only the campus window is read (HTTP range requests); nothing else is downloaded.
Run: python -I tools/fetch_lidar.py
"""
import json, math, os, sys

import rasterio
from rasterio.warp import transform
from rasterio.windows import from_bounds

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from build_data import ORIGIN, KX, KZ  # noqa: E402

PROJECT = "VILLE_OTTAWA-Ottawa_Gatineau_2020-1m"
BASE = "https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-lidar/"
PAD = 140


def latlon(x, z):
    return ORIGIN[0] - z / KZ, ORIGIN[1] + x / KX


def main():
    b = json.load(open(os.path.join(ROOT, "data", "campus.json"), encoding="utf8"))["bounds"]
    corners = [latlon(x, z) for x in (b["minX"] - PAD, b["maxX"] + PAD) for z in (b["minZ"] - PAD, b["maxZ"] + PAD)]
    os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
    for kind in ("dtm", "dsm"):
        url = f"/vsicurl/{BASE}{PROJECT}-{kind}.tif"
        with rasterio.open(url) as src:
            xs, ys = transform("EPSG:4326", src.crs, [c[1] for c in corners], [c[0] for c in corners])
            win = from_bounds(min(xs), min(ys), max(xs), max(ys), src.transform).round_offsets().round_lengths()
            arr = src.read(1, window=win)
            prof = src.profile.copy()
            prof.update(width=arr.shape[1], height=arr.shape[0], transform=src.window_transform(win),
                        driver="GTiff", compress="deflate", tiled=False, blockxsize=None, blockysize=None)
            prof.pop("blockxsize"); prof.pop("blockysize")
            out = os.path.join(ROOT, "data", "ottawa", f"lidar_{kind}.tif")
            with rasterio.open(out, "w", **prof) as dst:
                dst.write(arr, 1)
            valid = arr[arr != src.nodata] if src.nodata is not None else arr
            print(f"{kind}: {src.crs} {arr.shape} res {src.res} -> {out} ({os.path.getsize(out) // 1024} KB), "
                  f"elev {valid.min():.1f}..{valid.max():.1f}, nodata {(arr == src.nodata).mean() * 100:.1f}%")


if __name__ == "__main__":
    main()
