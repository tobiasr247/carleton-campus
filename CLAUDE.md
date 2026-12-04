# Carleton Campus — walkable 3D campus (Phase 1)

Browser game: run around Carleton University (Ottawa) in first person. Three.js, plain ES modules,
**no build step, no npm deps at runtime**. Three.js is loaded from jsdelivr (pinned) via the importmap
in `index.html` (the claude.ai artifact CSP allows cdn.jsdelivr.net/npm and nothing else remote).

## Decisions (from the user, 2026-12-04) — do not relitigate
- Phase 1 = above ground only. **No tunnels yet** (phase 2). Don't build tunnel geometry.
- Style: **clean stylized** — real colours/materials per building (brick, concrete, glass), procedural
  window bands. Not photoreal, not cartoon.
- Camera: **first person** (WASD + mouse, Shift sprint, Space jump).
- Season: **fall, daytime**.
- Detail priority (landmarks): Dunton Tower; MacOdrum Library + quad; Nicol / Richcraft / Canal;
  Nideyinàn (old Unicentre) / Mackenzie / Minto CASE.
- Data: OpenStreetMap (Google Earth 3D is not usable). Don't overengineer. Deadline: today.

## Run
```
python -I tools/ottawa_lod1.py     # (only if re-downloaded) City of Ottawa LOD1 DXF -> data/ottawa_lod1.json
python -I tools/build_data.py      # osm_raw.json + overrides.json + ottawa_lod1.json -> data/campus.json
python -I tools/serve.py            # no-cache dev server, then open http://localhost:8173
```
Debug URL params: `?fly` (noclip flight), `?at=x,z` (spawn position), `?shot=name` (named camera, see main.js),
`?shot=custom&cam=x,y,z,lx,ly,lz` (any viewpoint). Screenshot: `bash tools/shot.sh <shot> [extraQuery] [out.png]`.
Building fields also include `material`, `colour`, `roofColour` (from overrides/OSM, may be '') and `campus` (bool).

## Coordinates & data (data/campus.json)
- Metres. x = east, z = south (north is -z), y = up. Origin lat 45.3860 lon -75.6960. Ground is flat y=0.
- `buildings[]`: {id,name,kind,levels,height,minHeight,outer:[[x,z]..],holes,style,roof}
  outer ring CCW on a north-up map. Extrude trick: `new THREE.Shape(pts.map(([x,z])=>new Vector2(x,-z)))`,
  ExtrudeGeometry depth=h, then `geo.rotateX(-Math.PI/2)` -> footprint at y=0, height along +y.
- `roads[]`: {kind (OSM highway or waterway_*), width, pts, bridge, layer, surface}
- `areas[]`: {kind: grass|wood|water|parking|pitch|pool|wetland|construction|railway|platform, outer, holes}
- `rail[]` (O-Train Line 2), `trees[]` [[x,z]] (2204 real tree positions), `treeRows[]`.
- Heights: override > OSM height tag > **City of Ottawa 3D Buildings LOD1** (2020 LiDAR max height, matched by
  footprint; `heightSrc` = override|osm|lod1|levels). Ottawa blocks often merge whole complexes, so a merged block
  only caps a building's height. Credit "Contains information licensed under the Open Government Licence – City of
  Ottawa" must stay in index.html/README. Overrides may also set `windows` (none|ribbon|punched|curtain|deck).
- Reference photos live in `ref/` (gitignored): `ref/carleton/` = carleton.ca photos (copyrighted: reference only,
  never commit or use as textures); `ref/commons/` = Wikimedia Commons (licences in credits.json).
- **Fix heights/levels/styles in `data/overrides.json`** (keyed by building name or `way/<id>`), then
  rerun build_data.py. Never hand-edit campus.json.

## Module contract (src/)
`main.js` owns renderer, scene, camera, loop, loading. Every world module exports
`export function build(ctx)` (may be async) where ctx =
`{ THREE, scene, camera, renderer, data, colliders, onUpdate(fn(dt,t)), ui, params }`.
- `colliders.addPolygon(ring, minY, maxY)` / `colliders.addCircle(x, z, r)` — owned by `player.js`.
- `ctx.player` (set by player.js): `{ position: Vector3 (eye), yaw (rad, 0 = facing -z/north), teleport(x, z, yaw?) }` — used by ui.js.
- `ctx.claimed` (Set of style keys claimed by landmark modules, filled by main.js before buildings.js runs).
- Modules only add to the scene; never touch other modules' objects.
- Perf budget: 60 fps on a laptop iGPU. Merge geometry (BufferGeometryUtils.mergeGeometries) and use
  InstancedMesh; target < 300 draw calls total. No shadows on the 600+ houses.
- Shared look lives in `src/style.js` (palette + facade material factory). Landmarks look up by `building.style`.

| File | Owner (agent) |
|---|---|
| index.html, src/main.js | orchestrator |
| src/player.js | A1 player/collision |
| src/buildings.js, src/style.js | A2 buildings/facades |
| src/ground.js | A3 ground/roads/water |
| src/trees.js | A4 vegetation |
| src/sky.js | A5 lighting/atmosphere |
| src/landmarks/core.js (Dunton, Library, quad) | A6 |
| src/landmarks/east.js (Nicol, Richcraft, Canal, Nideyinàn, Mackenzie, Minto) | A7 |
| src/ui.js | A8 HUD/minimap/labels |
| docs/FEEDBACK.md (visual QA) | A9 reviewer |
| data/overrides.json + accuracy notes | A10 accuracy reviewer |

Landmark modules: buildings.js skips any building whose `style` is claimed in `landmarks/*.js`
(`export const claims = ['dunton', ...]`) so landmarks replace the generic extrusion.

## Project memory
- `docs/PROGRESS.md` — running log + backlog. Append a line when you finish something.
- `docs/FEEDBACK.md` — review findings, each `- [ ] (owner) finding` → tick when fixed.
- This file = decisions + contracts. Update it when a contract changes.
