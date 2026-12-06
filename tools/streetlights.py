"""City of Ottawa "Street Lights" (open.ottawa.ca, Open Government Licence - City of Ottawa) -> data/streetlights.json.

Fetch (campus window) into data/ottawa/streetlights.geojson:
  curl "https://maps.ottawa.ca/arcgis/rest/services/Streets/MapServer/14/query?where=1%3D1&geometry=-75.708,45.378,-75.684,45.394&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&outSR=4326&f=geojson&resultRecordCount=2000"
City-maintained lights only (public streets/paths); lights on Carleton's own grounds are mostly absent.
Output: {"lights": [[x, z, poleHeight (0 = unknown), headStyle, poleType, lightType (SL street|PL pedestrian|WP wall)]..]}
Run: python -I tools/streetlights.py
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
from build_data import proj  # noqa: E402

d = json.load(open(os.path.join(ROOT, "data", "ottawa", "streetlights.geojson"), encoding="utf8"))
out = []
for f in d["features"]:
    g, p = f.get("geometry"), f["properties"]
    if not g or g["type"] != "Point":
        continue
    x, z = proj(g["coordinates"][1], g["coordinates"][0])
    out.append([x, z, p.get("POLE_HEIGHT") or 0, (p.get("HEAD_STYLE") or "").strip(), (p.get("POLE_TYPE") or "").strip(),
                (p.get("LIGHT_TYPE") or "").strip()])
json.dump({"source": "City of Ottawa Street Lights (Open Government Licence - City of Ottawa)", "lights": out},
          open(os.path.join(ROOT, "data", "streetlights.json"), "w"), separators=(",", ":"))
print(f"{len(out)} lights -> data/streetlights.json")
