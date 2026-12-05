"""Convert data/osm_raw.json (Overpass dump) -> data/campus.json for the game.

Run:  python -I tools/build_data.py
Coordinates: metres, x = east, z = south (Three.js: north is -z), origin = ORIGIN below.
Rings are lists of [x, z]; not closed (last != first). Outer rings are CCW in (x, -z) space
(i.e. CCW on a north-up map), holes are CW.
Heights: overrides.json (by building name) > OSM height > City of Ottawa LOD1 (2020 LiDAR, see
tools/ottawa_lod1.py) > OSM levels * floor height > default by kind.
"""
import json, math, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "osm_raw.json")
OVR = os.path.join(ROOT, "data", "overrides.json")
OUT = os.path.join(ROOT, "data", "campus.json")
LOD1 = os.path.join(ROOT, "data", "ottawa_lod1.json")

ORIGIN = (45.3860, -75.6960)  # lat, lon ~ centre of campus (near Library / Tory)
KX = math.cos(math.radians(ORIGIN[0])) * 111320.0
KZ = 110574.0


def proj(lat, lon):
    return [round((lon - ORIGIN[1]) * KX, 2), round(-(lat - ORIGIN[0]) * KZ, 2)]


def num(v):
    if v is None:
        return None
    try:
        return float(str(v).split()[0].replace("m", "").replace(",", "."))
    except ValueError:
        return None


def area_signed(ring):  # in (x, -z) space; >0 => CCW on north-up map
    s = 0.0
    for i in range(len(ring)):
        x1, z1 = ring[i]
        x2, z2 = ring[(i + 1) % len(ring)]
        s += x1 * (-z2) - x2 * (-z1)
    return s / 2


def orient(ring, ccw=True):
    if len(ring) > 1 and ring[0] == ring[-1]:
        ring = ring[:-1]
    a = area_signed(ring)
    if (a > 0) != ccw:
        ring = ring[::-1]
    return ring


def centroid(r):
    return sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)


def inside(pt, r):
    x, z = pt
    c = False
    for i in range(len(r)):
        x1, z1 = r[i]
        x2, z2 = r[i - 1]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
            c = not c
    return c


def lod1_height(ring, blocks):
    """Ottawa LOD1 blocks are often whole merged complexes. Returns (height, 'match'|'cap') or (None, '')."""
    c = centroid(ring)
    for blk in blocks:
        if inside(c, blk["outer"]):
            ratio = abs(area_signed(blk["outer"])) / max(abs(area_signed(ring)), 1.0)
            return blk["h"], ("match" if 0.6 < ratio < 1.6 else "cap")
    return None, ""


def stitch(segs):
    """Join open way node-lists into closed rings."""
    segs = [list(s) for s in segs if len(s) > 1]
    rings = []
    while segs:
        cur = segs.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == cur[-1]:
                    cur += s[1:]
                elif s[-1] == cur[-1]:
                    cur += s[::-1][1:]
                elif s[-1] == cur[0]:
                    cur = s[:-1] + cur
                elif s[0] == cur[0]:
                    cur = s[::-1][:-1] + cur
                else:
                    continue
                segs.pop(i)
                changed = True
                break
        if cur[0] == cur[-1] and len(cur) >= 4:
            rings.append(cur)
    return rings


ROAD_WIDTH = {
    "trunk": 14, "trunk_link": 8, "primary": 12, "primary_link": 7, "secondary": 10,
    "secondary_link": 7, "tertiary": 9, "unclassified": 7, "residential": 7, "service": 5,
    "pedestrian": 6, "footway": 2.5, "path": 2, "cycleway": 2.5, "steps": 2.5, "corridor": 2.5,
}


def area_kind(t):
    if t.get("natural") == "water" or t.get("waterway") in ("riverbank", "dock"):
        return "water"
    if t.get("leisure") == "swimming_pool":
        return "pool"
    if t.get("natural") in ("wood", "scrub") or t.get("landuse") == "forest":
        return "wood"
    if t.get("natural") == "wetland":
        return "wetland"
    if t.get("amenity") == "parking":
        return "parking"
    if t.get("leisure") in ("pitch", "stadium", "track"):
        return "pitch"
    if t.get("leisure") in ("park", "garden", "playground") or t.get("landuse") in ("grass", "meadow", "allotments", "farmland", "religious"):
        return "grass"
    if t.get("landuse") == "construction":
        return "construction"
    if t.get("landuse") == "railway":
        return "railway"
    return None



def clip_half(ring, a, b, keep_left):
    """Sutherland-Hodgman: keep the part of ring left (or right) of the directed line a->b."""
    def side(p):
        v = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
        return v if keep_left else -v
    out = []
    for i in range(len(ring)):
        p, q = ring[i], ring[(i + 1) % len(ring)]
        sp, sq = side(p), side(q)
        if sp >= 0:
            out.append(p)
        if (sp >= 0) != (sq >= 0):
            t = sp / (sp - sq)
            out.append([round(p[0] + (q[0] - p[0]) * t, 2), round(p[1] + (q[1] - p[1]) * t, 2)])
    return out


def split_building(b, sp):
    """Override "split": {"line": [[x,z],[x,z]], "width": w, "soffitY": y}. A building built over a corridor (P18 over
    the O-Train) becomes two side blocks + a slab spanning the corridor whose underside is at absolute y = soffitY.
    All parts keep the original footprint as baseRing so they share one base height in buildings.js."""
    (ax, az), (bx, bz) = sp["line"]
    L = math.hypot(bx - ax, bz - az); nx_, nz_ = -(bz - az) / L, (bx - ax) / L; hw = sp["width"] / 2
    ext = 400 / L  # extend the line well past the footprint
    a0, b0 = [ax - (bx - ax) * ext, az - (bz - az) * ext], [bx + (bx - ax) * ext, bz + (bz - az) * ext]
    off = lambda p, d: [p[0] + nx_ * d, p[1] + nz_ * d]
    ring = b["outer"]
    left = clip_half(ring, off(a0, hw), off(b0, hw), True)
    right = clip_half(ring, off(a0, -hw), off(b0, -hw), False)
    mid = clip_half(clip_half(ring, off(a0, hw), off(b0, hw), False), off(a0, -hw), off(b0, -hw), True)
    parts = []
    for tag, r in (("a", left), ("b", right), ("span", mid)):
        if len(r) < 3:
            continue
        q = dict(b, outer=orient(r, True), baseRing=b["outer"], id=f'{b["id"]}{tag}')
        if tag == "span":
            q["soffitY"] = sp["soffitY"]
        parts.append(q)
    return parts


def main():
    raw = json.load(open(RAW, encoding="utf8"))
    ovr = json.load(open(OVR, encoding="utf8")) if os.path.exists(OVR) else {}
    blocks = [b for b in json.load(open(LOD1, encoding="utf8")) if b["h"] >= 2.5] if os.path.exists(LOD1) else []
    nodes, ways = {}, {}
    for e in raw["elements"]:
        if e["type"] == "node":
            nodes[e["id"]] = e
        elif e["type"] == "way":
            ways.setdefault(e["id"], {}).update(e)  # skel + body merge

    def wpts(w):
        return [proj(nodes[n]["lat"], nodes[n]["lon"]) for n in w.get("nodes", []) if n in nodes]

    out = {"origin": {"lat": ORIGIN[0], "lon": ORIGIN[1]}, "buildings": [], "roads": [], "areas": [],
           "rail": [], "trees": [], "treeRows": [], "barriers": [],
           "points": {k: [] for k in ("bench", "lamp", "bin", "bike", "picnic", "water", "crossing", "bollard", "gate", "entrance", "signal", "pedsignal", "stop")}}

    for w in ways.values():
        t = w.get("tags")
        if not t:
            continue
        pts = wpts(w)
        closed = len(w.get("nodes", [])) > 3 and w["nodes"][0] == w["nodes"][-1]
        if "building" in t and closed:
            kind = t["building"]
            name = t.get("name", "")
            o = ovr.get(name, {}) if name else {}
            o = {**ovr.get(f"way/{w['id']}", {}), **o}
            levels = o.get("levels", num(t.get("building:levels")))
            if levels is None:
                levels = {"university": 4, "dormitory": 4, "apartments": 4, "public": 2, "commercial": 2,
                          "service": 2, "church": 2, "train_station": 1, "roof": 1, "garage": 1,
                          "shed": 1, "hut": 1, "greenhouse": 1}.get(kind, 2)
            floor = 3.0 if kind in ("dormitory", "apartments", "house", "detached", "terrace", "residential") else 4.0
            h = o.get("height", num(t.get("height")))
            src = "override" if "height" in o else ("osm" if h is not None else "")
            if h is None:
                h = levels * floor + (1.0 if kind in ("university", "dormitory", "public") else 0.0)
                if kind in ("house", "detached", "terrace") and "building:levels" not in t:
                    h = 7.5
                src = "levels"
                lh, how = lod1_height(pts, blocks)
                if how == "match" or (how == "cap" and lh < h):
                    h, src = lh, "lod1"
                    if "levels" in o or "building:levels" in t:
                        # LiDAR max catches stacks/antennas/atria: trust known storey counts, clamp height
                        h = min(h, levels * 5.6)
                        if h < levels * 2.8:  # LiDAR rarely under-reads: fewer storeys than tagged
                            levels = max(1, round(h / floor))
                    else:
                        levels = max(1, round(h / floor))
            minh = o.get("minHeight", num(t.get("min_height")) or 0.0)
            if kind == "roof":
                minh, h = max(minh, 3.0), max(h, 4.0)
            b = {"id": w["id"], "name": name, "kind": kind, "levels": levels, "height": round(h, 1), "heightSrc": src,
                 "minHeight": round(minh, 1), "layer": int(num(t.get("layer")) or 0), "outer": orient(pts, True), "holes": [],
                 "style": o.get("style", ""), "roof": t.get("roof:shape", "flat"),
                 "material": o.get("material", t.get("building:material", "")),
                 "colour": o.get("colour", t.get("building:colour", "")),
                 "roofColour": o.get("roofColour", t.get("roof:colour", "")),
                 "windows": o.get("windows", ""),
                 "openGround": o.get("openGround"),
                 "campus": kind in ("university", "dormitory", "public", "service") or bool(o)}
            if o.get("split"):
                out["buildings"].extend(split_building(b, o["split"]))
            else:
                out["buildings"].append(b)
            continue
        if "highway" in t and t.get("area") != "yes":
            hw = t["highway"]
            if hw in ROAD_WIDTH:
                out["roads"].append({"id": w["id"], "kind": hw, "name": t.get("name", ""),
                                     "width": ROAD_WIDTH[hw], "surface": t.get("surface", ""),
                                     "bridge": t.get("bridge") == "yes", "tunnel": t.get("tunnel", "no") != "no",
                                     "tunnelKind": t.get("tunnel", ""), "covered": t.get("covered") == "yes",
                                     "campusTunnel": t.get("tunnel") == "yes" and t.get("name", "").startswith("Tunnel "),
                                     "incline": t.get("incline", ""), "steps": int(num(t.get("step_count")) or 0),
                                     "layer": int(num(t.get("layer")) or 0), "pts": pts})
            continue
        if t.get("railway") in ("light_rail", "rail"):
            out["rail"].append({"id": w["id"], "pts": pts, "tunnel": t.get("tunnel", "no") != "no",
                                "bridge": t.get("bridge") == "yes", "layer": int(num(t.get("layer")) or 0),
                                "embankment": t.get("embankment") == "yes", "cutting": t.get("cutting") == "yes"})
            continue
        if t.get("railway") == "platform" and closed:
            out["areas"].append({"id": w["id"], "kind": "platform", "name": t.get("name", ""),
                                 "outer": orient(pts, True), "holes": []})
            continue
        if "barrier" in t and "building" not in t:
            out["barriers"].append({"id": w["id"], "kind": t["barrier"], "pts": pts, "closed": closed,
                                    "height": num(t.get("height")) or {"fence": 1.5, "wall": 1.2, "retaining_wall": 1.5,
                                                                      "kerb": 0.15, "hedge": 1.2, "guard_rail": 0.8}.get(t["barrier"], 1.0)})
            continue
        if t.get("natural") == "cliff":
            out["barriers"].append({"id": w["id"], "kind": "cliff", "pts": pts, "closed": closed, "height": num(t.get("height")) or 3.0})
            continue
        if "man_made" in t and closed and t["man_made"] in ("bridge", "planter", "pier", "quay", "ventilation_shaft"):
            out["areas"].append({"id": w["id"], "kind": "mm_" + t["man_made"], "name": t.get("name", ""),
                                 "outer": orient(pts, True), "holes": [], "layer": int(num(t.get("layer")) or 0)})
            continue
        if t.get("natural") == "tree_row":
            out["treeRows"].append({"id": w["id"], "pts": pts})
            continue
        if t.get("waterway") in ("canal", "river", "stream") and not closed:
            out["roads"].append({"id": w["id"], "kind": "waterway_" + t["waterway"], "name": t.get("name", ""),
                                 "width": {"canal": 30, "river": 60, "stream": 2}[t["waterway"]],
                                 "surface": "water", "bridge": False, "tunnel": False, "layer": 0, "pts": pts})
            continue
        k = area_kind(t)
        if k and closed:
            out["areas"].append({"id": w["id"], "kind": k, "name": t.get("name", ""),
                                 "outer": orient(pts, True), "holes": [], "sport": t.get("sport", "")})

    # Unnamed tunnel ways that share a node with the named campus tunnels ("Tunnel A".."G") are part of the
    # underground network too (phase 2).
    tnodes = {n for w in ways.values() if w.get("tags", {}).get("tunnel") == "yes"
              and w["tags"].get("name", "").startswith("Tunnel ") for n in w.get("nodes", [])}
    for r in out["roads"]:
        w = ways.get(r["id"], {})
        if r.get("tunnel") and not r.get("campusTunnel") and r.get("layer", 0) < 0 and tnodes & set(w.get("nodes", [])):
            r["campusTunnel"] = True

    for e in raw["elements"]:
        if e["type"] == "relation" and area_kind(e.get("tags", {})) == "water":
            outers = [ways[m["ref"]]["nodes"] for m in e["members"]
                      if m["type"] == "way" and m["role"] == "outer" and m["ref"] in ways]
            inners = [ways[m["ref"]]["nodes"] for m in e["members"]
                      if m["type"] == "way" and m["role"] == "inner" and m["ref"] in ways]
            for r in stitch(outers):
                ring = [proj(nodes[n]["lat"], nodes[n]["lon"]) for n in r if n in nodes]
                out["areas"].append({"id": e["id"], "kind": "water", "name": e["tags"].get("name", ""),
                                     "outer": orient(ring, True),
                                     "holes": [orient([proj(nodes[n]["lat"], nodes[n]["lon"]) for n in h if n in nodes], False)
                                               for h in stitch(inners)]})
        if e["type"] == "node" and e.get("tags", {}).get("natural") == "tree":
            out["trees"].append(proj(e["lat"], e["lon"]))
        if e["type"] == "node" and e.get("tags"):
            t = e["tags"]
            k = ({"bench": "bench", "bicycle_parking": "bike", "waste_basket": "bin", "drinking_water": "water"}.get(t.get("amenity"))
                 or ("picnic" if t.get("leisure") == "picnic_table" else None)
                 or ("pedsignal" if t.get("highway") == "crossing" and t.get("crossing") == "traffic_signals" else None)
                 or {"street_lamp": "lamp", "crossing": "crossing", "traffic_signals": "signal", "stop": "stop"}.get(t.get("highway"))
                 or {"bollard": "bollard", "gate": "gate", "lift_gate": "gate"}.get(t.get("barrier"))
                 or ("entrance" if "entrance" in t else None))
            if k == "entrance":
                out["points"][k].append(proj(e["lat"], e["lon"]) + [t["entrance"], t.get("name", "")])
            elif k:
                out["points"][k].append(proj(e["lat"], e["lon"]))

    xs = [p[0] for b in out["buildings"] for p in b["outer"]]
    zs = [p[1] for b in out["buildings"] for p in b["outer"]]
    out["bounds"] = {"minX": min(xs), "maxX": max(xs), "minZ": min(zs), "maxZ": max(zs)}
    json.dump(out, open(OUT, "w", encoding="utf8"), separators=(",", ":"), ensure_ascii=False)
    print(f"buildings {len(out['buildings'])} roads {len(out['roads'])} areas {len(out['areas'])} "
          f"rail {len(out['rail'])} trees {len(out['trees'])} -> {os.path.getsize(OUT)//1024} KB")
    print("bounds", out["bounds"])


if __name__ == "__main__":
    main()
