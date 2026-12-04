# Round 3 brief — terrain + outdoor structures (read this and CLAUDE.md first)

The user walked the real campus and says: **Carleton is not flat at all — lots of up and down, lots of stairs,
underpasses under the O-Train tracks, an overhead walkway between the gym (Athletics) and the Ice House that you
walk underneath, etc.** Goal of this round: put everything on real terrain and add the outdoor structures.
"Take your time. Don't over-engineer."

## What already exists (orchestrator)
- `data/terrain.json` + `src/terrain.js`: `ctx.terrain.heightAt(x,z)`, `minUnder(ring)`, `maxUnder(ring)`,
  `flatten(ring,y)`, `carveLine(pts,width,y0,y1,blend)`. 4 m grid, relief ~26 m. Datum 55 m ASL.
  Rough ground y: Library 19, Dunton 15, Canal Bldg 12, Loeb 12.7, Minto 10.8, Nideyinàn 10.3, Richcraft 6.2, river ~1-3.
- Two-phase load in main.js: every module's optional `prepare(ctx)` runs (in MODULES order: sky, ground, buildings,
  landmarks/core, landmarks/east, structures, props, trees, ui) before any `build(ctx)`. Terrain edits only in prepare.
- `ctx.floors.push({ ring, heightAt(x,z), kind })` — walkable non-terrain surfaces (bridge decks, stair ramps).
- `colliders.addPolygon(ring, minY, maxY)` — **absolute** world y from now on.
- `data/campus.json` new fields (see CLAUDE.md "New data (round 3)"): steps/tunnels/bridges/covered on roads,
  rail layer/bridge/tunnel, barriers[], points{bench,lamp,bin,bike,picnic,water,crossing,bollard,gate,entrance},
  areas mm_bridge/mm_planter/mm_quay/mm_ventilation_shaft. Underground "Tunnel A..G" (`campusTunnel`) = phase 2: skip.
- Reference photos: `ref/carleton/*.jpg` (copyrighted: look only), `ref/commons/*.jpg` (Wikimedia, credits.json).
  Look at them (Read tool shows images) to see the real outdoor spaces: MainQuad, ResidenceQuad, SouthView, Riverview,
  LibraryRoad, Carleton_Quad_2020, MacOdrumLibrary (stairs at entrance), Canal-Carleton-may, Rideauriver, etc.

## Rules
- Edit only the files you own (CLAUDE.md table). Need something from another module? Write it under
  "## Requests" at the bottom of this file as `- (A# -> A#) request`, and work around it meanwhile.
- Ten agents are converting modules at the same time, so screenshots will look inconsistent mid-round (e.g. flat
  ground under lifted buildings). Judge only your own part. The orchestrator integrates at the end.
- Screenshots are slow (headless SwiftShader, 30-90 s, and 10 agents share the machine): **max 4 per agent**.
  Server is already running on :8173 — never start another. `bash tools/shot.sh custom "cam=x,y,z,lx,ly,lz"
  docs/shots/r3-<agent>-<name>.png` (y = metres above terrain). Named shots: overview quad dunton library east
  unicentre richcraft north.
- Keep perf: whole scene < 300 draw calls, < ~900k triangles. Merge geometry / InstancedMesh.
- A broken module shows up as a red error box in the screenshot (and missing objects): fix before finishing.
- When done: append one line to docs/PROGRESS.md and finish with a short report (what changed, screenshot paths,
  open issues).

## Requests
- (A11 -> A3) ground.js: rails/roads/paths ribbons drape through underpass cuts (dark rail stripes visible hanging in the cut under my decks). `ctx.structures.plans` (set in prepare) lists each underpass {X, f, S, ftype}; skip drawing rail/road ribbons within S/2 of X along f, and bridge ways (my decks carry them).
