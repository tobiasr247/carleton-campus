# Carleton Campus — walkable 3D campus (Phase 1)

Browser game: run around Carleton University (Ottawa) in first person. Three.js, plain ES modules,
**no build step, no npm deps at runtime**. Three.js is loaded from jsdelivr (pinned) via the importmap
in `index.html` (the claude.ai artifact CSP allows cdn.jsdelivr.net/npm and nothing else remote).

## Decisions (from the user, 2026-12-04) — do not relitigate
- Phase 1 = above ground only. **No tunnels yet** (phase 2). Don't build tunnel geometry.
- **Round 8 (user, 2026-12-23) replaces the style and walking-only lines below:** semi-realistic look (textures, leafy trees, reflections, bright clean colours), 10 drivable vehicles, rideable buses + train, Low/Medium/High quality, GitHub Pages + itch.io (`python -I tools/package.py`). See docs/ROUND8.md for shared pieces (quality.js, materials.js, interact.js, player.setRide) and new modules (station.js, transit.js, vehicles.js, vehicle-models.js). No real logos or brands.
- Name shown in the game: **CU Simulator** (user, 2026-12-23). Repo, Vercel project and links keep their names (carleton-campus, campus-drive).
- (old) Style: **clean stylized** — real colours/materials per building (brick, concrete, glass), procedural
  window bands. Not photoreal, not cartoon.
- Camera: **first person** (WASD + mouse, Shift sprint, Space jump).
- Season: **fall, daytime**.
- Detail priority (landmarks): Dunton Tower; MacOdrum Library + quad; Nicol / Richcraft / Canal;
  Nideyinàn (old Unicentre) / Mackenzie / Minto CASE.
- Data: OpenStreetMap (Google Earth 3D is not usable). Don't overengineer. Deadline: today.
- Round 3 (user, 2026-12-04): **the campus is not flat** — real terrain, stairs, underpasses under the O-Train
  tracks, overhead walkways you walk under (Athletics–Ice House), retaining walls. Outdoor detail matters.
  The underground tunnel network (OSM ways named "Tunnel A".."Tunnel G", `campusTunnel: true`) is still phase 2: skip it.

## Run
```
python -I tools/ottawa_lod1.py     # (only if re-downloaded) City of Ottawa LOD1 DXF -> data/ottawa_lod1.json
python -I tools/build_data.py      # osm_raw.json + overrides.json + ottawa_lod1.json -> data/campus.json
python -I tools/serve.py            # no-cache dev server, then open http://localhost:8173
```
Debug URL params: `?at=x,z` (spawn position), `?pitch=deg` / `?look=down` (start pitch), `?shot=name` (named camera, see main.js),
Agent team: `.claude/agents/` + `docs/team/` (regenerate with `python -I tools/make_team.py`). Buildings may carry `baseRing`/`soffitY` (data `split` override, e.g. P18 over the O-Train).
`?shot=custom&cam=x,y,z,lx,ly,lz` (any viewpoint; a red banner means the camera is inside a building — move it). Screenshot: `bash tools/shot.sh <shot> [extraQuery] [out.png]` (serialised, 120 s timeout, max 2 per agent per wave).
Building fields also include `material`, `colour`, `roofColour`, `windows`, `layer`, `heightSrc` and `campus` (bool).
Buildings: base = `terrain.minUnder(outer)` (sink walls ~1 m below to hide gaps on slopes), top = base + height,
bottom of the visible mass = base + minHeight.
New data (round 3): `roads[]` also have `incline`, `steps` (step_count), `covered`, `tunnelKind`, `campusTunnel`;
`rail[]` has `layer`, `bridge`, `tunnel`; `barriers[]` {kind: fence|wall|retaining_wall|kerb|cliff, pts, closed, height};
`areas[]` kinds `mm_bridge|mm_planter|mm_quay|mm_ventilation_shaft`; `points` {bench, lamp, bin, bike, picnic, water,
crossing, bollard, gate: [[x,z]..], entrance: [[x,z,kind,name]..]}.
Round 4 (user walk-through): main.js grades every vehicle road and the rail with `terrain.gradeRoad(pts, width)` (level
across, smoothed along) BEFORE module prepare; `points` also has `signal`, `pedsignal`, `stop`. Stairs (structures.js)
carve 0.5 m below their pitch and are solid stepped masses with cheek walls; never carve to exactly the stair surface.
Round 6: terrain is **NRCan 1 m lidar DTM on a 2 m grid** (`tools/fetch_lidar.py` -> `tools/terrain.py`; old contour
grid kept in data/ottawa/terrain_contour.json; `--contours` rebuilds it). After every prepare, main.js calls
`terrain.finalize(0.1)`: flat 4 m blocks are snapped to their corners and `terrain.fineMask` says which blocks render at
2 m (ground.js adaptive core mesh). `ctx.surface` = data/surface.json (lidar DSM deck heights per bridge way id:
{s:[arc m], y:[deck y]}, tree canopy and post-2020 bridges make it noisy: fit robustly), `ctx.streetlights` =
data/streetlights.json (City of Ottawa lights [x,z,poleH,head,poleType,lightType]). Credit OGL-Canada stays in index.html.
Round 6b: **Hartwells Locks** are built by `src/locks.js` (orchestrator): stepped stone chamber walls (lower 13.0 / upper 16.15 m), gates with walkways, chamber water; it exports `LOCK_AREA`/`LOCK_WAYS`/`LOCK_STEPS`, which ground.js and structures.js skip. main.js runs an `afterPrepare(ctx)` hook on every module after all prepares and before `terrain.finalize` (locks.js re-cuts its chambers there). structures.js `BRIDGE_OVERRIDE[id]` = {ends:[y|null,y|null], fill, back, blend, camber} pins approach ground (Rideau AT bridge 1119504204, O-Train bridge 43932582). `ctx.player.face(yaw)` turns without re-seating (tests).
Round 7: `ctx.canopy` = data/canopy.json (`tools/canopy.py`: lidar DSM−DTM tree crowns [x,z,h,r], 11.5k) drives trees.js; OSM trees only where no crown is within 3 m. core.js owns the library NW edge (`ctx.coreZones`; structures.js skips macodrum-quad-ramp / macodrum-ramp-wall / quad-seating-steps). east.js builds P16 under Richcraft and the Herzberg–Steacie–Richcraft walk. Test aid: `?tick` drives the loop with setInterval (the browser pane runs no requestAnimationFrame while covered).
Round 8 engine notes: `src/geom.js` pip = shared fast point-in-polygon (use it); `src/chunk.js` tiles big meshes after build; `src/sort.js` draws ground last;
`src/quality.js` picks the resolution during warm-up (never resize the canvas in play: 1-2 s freeze). `__campus.loadTimes` = ms per load step. Syntax: `bash tools/check.sh`.
UHD 630, Medium, 1280x720: 45-56 fps on a quiet laptop, 27-39 with other apps busy; first visit loads in 21-26 s from Pages (7-8 s is shader warm-up). itch.io zip: `python -I tools/package.py` -> dist/campus-drive.zip.
Round 9 (docs/ROUND9.md, "Real layout" = the user's own description, beats inference): `src/landmarks/quad.js` builds all levels round the quad (rim 20.9);
`src/pathgrade.js` solves one smooth height profile for the path network; `ctx.levelPins` ({ring,y}) and `ctx.ownWays` (way ids) keep it off built levels.
The Herzberg walk is LEVEL (11.95) to a 2nd-floor door between Steacie and Richcraft: no stairs down. P16's ramp is outside the Richcraft passage.
`tools/run.mjs <script> [png|-] [quality] [query]` = headless real-browser check (one at a time); `tools/walk.js` = key-press walks, `tools/lumps.js` = path lump audit: run both after ground changes.
Building height counts from the lowest ground under it. The FED truck's door livery (`FED_LIVERY`) is the one logo the user asked for.
Signs/lettering: plain sans-serif only, never Carleton logo or wordmark-style serif lettering. Scorecard: docs/AGENTS.md.

## Coordinates & data (data/campus.json)
- Metres. x = east, z = south (north is -z), y = up. Origin lat 45.3860 lon -75.6960.
- **Terrain (round 3): ground is NOT flat.** `ctx.terrain.heightAt(x,z)` = ground y (metres above datum 55 m ASL;
  campus core ~10-19 m, river ~1-3 m). Built by `tools/terrain.py` (City of Ottawa 2 m contours, 4 m grid) into
  `data/terrain.json`; read by `src/terrain.js` (orchestrator). Also `minUnder(ring)`, `maxUnder(ring)`.
  Every module must place geometry on the terrain: never assume y=0.
- **Two-phase load:** `export function prepare(ctx)` (optional) runs for ALL modules before any `build(ctx)`. Only
  prepare may reshape terrain: `terrain.flatten(ring, y)` (water, plazas, sports fields), `terrain.carveLine(pts,
  width, y0, y1, blend)` (underpass cuts, ramps). The grid is 4 m, so keep cuts >= 8 m wide. After prepare, heights
  are final.
- **Walkable surfaces:** `ctx.floors.push({ ring, heightAt(x,z), kind })` for anything you can stand on that is not
  terrain (bridge decks, stairs as ramps, plazas raised above ground). The player's ground = the highest floor/terrain
  at or below feet + step-up. Register floors in build().
- **Colliders use absolute y:** `colliders.addPolygon(ring, minY, maxY)` with real world y (base = terrain), so you can
  walk under a building part whose minY is above your head (Athletics–Ice House walkway: `minHeight` 3.2).
- Shot/`cam=` y values in main.js are metres above the terrain at that x,z.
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
| src/ground.js, src/pathgrade.js | A3 ground/roads/water/paths |
| src/trees.js | A4 vegetation |
| src/sky.js | A5 lighting/atmosphere |
| src/landmarks/core.js (Dunton, Library), src/landmarks/quad.js (quad levels, stairs, Azrieli) | A6 |
| src/landmarks/east.js (Nicol, Richcraft, Canal, Nideyinàn, Mackenzie, Minto) | A7 |
| src/ui.js | A8 HUD/minimap/labels |
| src/structures.js (stairs, footbridges, outdoor underpasses, rail bridge/portals, walls, fences) | A11 structures |
| src/props.js (lamps, benches, bins, bike racks, picnic tables, bollards, gates) | A12 street furniture |
| src/terrain.js, src/locks.js, tools/terrain.py, tools/build_data.py | orchestrator |
| docs/FEEDBACK.md (visual QA) | A9 reviewer |
| data/overrides.json + accuracy notes | A10 accuracy reviewer |

Landmark modules: buildings.js skips any building whose `style` is claimed in `landmarks/*.js`
(`export const claims = ['dunton', ...]`) so landmarks replace the generic extrusion.

## Project memory
- `docs/PROGRESS.md` — running log + backlog. Append a line when you finish something.
- `docs/FEEDBACK.md` — review findings, each `- [ ] (owner) finding` → tick when fixed.
- This file = decisions + contracts. Update it when a contract changes.
