# Progress log (append newest at bottom: `- YYYY-MM-DD HH:MM [agent] what changed`)

- 2026-12-04 [orch] OSM data pulled (Overpass mail.ru mirror), build_data.py -> campus.json (880 buildings, 1306 roads/paths, 186 areas, 2204 trees). Skeleton main.js + stubs. 10-agent team launched.

## Backlog / later phases
- Phase 2: tunnels (trace official tunnel map -> graph -> extruded corridors).
- Interiors, seasons toggle, day/night.
- A10 accuracy: docs/ACCURACY.md written (landmark facts, palette); overrides.json has material/colour/roofColour for ~60 campus buildings; most details unverified (no web check).
- A4 trees: src/trees.js — ~2200 real trees + rows + wood-area fill, 4 instanced fall variants + trunks, fallen/falling leaves, trunk colliders.
- A8 ui.js: HUD done (minimap, M full map + search + teleport, location label, compass, crosshair, toasts, H controls).
- A10 accuracy pass 2 (web-researched): Dunton 77 m not 89 (brick piers + bronze glass); Unicentre/Mackenzie are brick; Nicol concrete fins + glass. See docs/ACCURACY.md src tags.
- A1 player.js: FP controller (pointer lock, sprint/jump/bob, ?fly, ?at), grid collision vs polys+circles, MacOdrum spawn facing Dunton, ctx.player.teleport; verified by node on real data.
- A2 done: buildings.js generic renderer (edge walls uv-in-metres, shader windows ribbon/punched/curtain, roofs, parapets, ~5 draw calls) + style.js (PALETTE, getStyle, makeFacadeMaterial, makePlainMaterial). Checked overview, a2-close, a2-dunton.
- A3 ground.js done: base ground, areas (grass/wood/parking stalls/pitch/etc), animated water + bank-wall colliders (skipped near bridges), roads/paths ribbons, O-Train rails, raised platforms w/ collider. Checked richcraft/quad/overview shots.
- 2026-12-04 [A7] east.js: Nicol (glass+concrete fins, skylight), Richcraft, Canal, Nideyinan (brown brick, atrium skylight), Mackenzie (iron-spot brick, slab edges), Minto built on real footprints with shared canvas facades, canopies, mech boxes, parapets. Richcraft/Canal/Minto detail unverified.
- A5 sky.js done: shader sky dome + clouds + sun glow, SW 3pm sun with camera-following snapped 2048 shadows (+-120 m), hemi/ambient, fog 450-3300, hill ring and downtown silhouette at z=-1800 (shots a5-*.png).
- 2026-12-04 [A6] landmarks/core.js: Dunton (brick corner piers, bronze glass, glass lobby, open crown), MacOdrum (brick body, east+west glass fronts, plaza, Carleton sign), quad lamps/benches/planters. Shots docs/shots/a6-{dunton,library,quad}.png
- 2026-12-04 [orch] Round 1 review (15 items) dispatched to A2-A7; main.js import retry; OSM credit + not-affiliated line; no-cache tools/serve.py
- 2026-12-04 [orch] Round 1 fixes all in (15/15). Published private artifact https://claude.ai/artifact/MPEFsTMh2MqggiMQSjFbKi (slug a5114e40-9239-4632-a338-dfd8fde38f35). Next: GitHub Pages (user asked about public hosting), phase 2 tunnels.
- 2026-12-04: Public on GitHub Pages: https://tobiasr247.github.io/carleton-campus/ (repo github.com/tobiasr247/carleton-campus, deploys from main / root; push to main to update).
- A6 photo pass (core.js): Dunton glass now near-black navy between darker brown brick piers, crown is a dark vent-slot band + antenna mast (was open posts); MacOdrum body is pale metal-panel cladding with ribbon windows (was red brick), glass wings bluer. Shots: docs/shots/a6-p-*.
- A7 photo pass (east.js): Richcraft = blue-green curtain wall on SW faces + dark grey brick wings + louvred top + roof slab (7 bands); Canal = grey glass base, purple-brown brick ribbon windows, metal top; Minto = dark glass + dark brick; Nicol = bronze fins, glazed 2-storey base; Mackenzie = redder brick with white slab bands; entrances moved to path-adjacent faces. Shots: docs/shots/a7-p-*.
- 2026-12-04 round 3 start: terrain heightmap (tools/terrain.py, src/terrain.js), prepare phase + ctx.floors + absolute-y colliders contract, extended OSM (steps, tunnels, bridges, barriers, street furniture, entrances). Team: A1 A2 A3 A4 A6 A7 A8 A10 A11 A12.
- A12 props.js: OSM lamps/benches/bins/bikes/picnic/fountains/bollards/gates/entrances as 9 InstancedMeshes on terrain; skips buildings/water/A6 quad box.
- (A1, r3) player.js: terrain+floors ground (step 0.45, >45deg slide), absolute-y colliders (addCircle takes minY/maxY), spawn/teleport on terrain. Shot: docs/shots/r3-a1-eye.png
- R3 A2: buildings seated on terrain (base=minUnder, walls sunk 1 m, dark plinth on slopes >1.5 m, window v relative to base, absolute-y colliders incl. landmarks, underside on elevated parts e.g. Athletics-Ice House walkway). Shots docs/shots/r3-a2-*.png
- A7 (r3): east.js landmarks seated on terrain (base=minUnder, plinth skirts, entrances at local ground w/ landing+steps registered as ctx.floors, absolute-y colliders). Shots: docs/shots/r3-a7-richcraft*.png
- R3 A6 (landmarks/core.js): Dunton + Library seated on terrain.minUnder (sunk 1 m), library plaza/entrance landing + Dunton apron graded in prepare(); library entrance steps + ramp + side walls registered as ctx.floors; limestone-boulder mulch beds; props/pavers/sign on heightAt; colliders absolute y.
- A3 (r3): ground.js on terrain: 4 m terrain mesh (16 m beyond campus, skirts, far plane), water polygons flattened per chunk in prepare (canal/locks stepped), roads/paths/areas/rail draped <=4 m with terrain normals, platforms/bank colliders absolute-y; skips steps/bridge/tunnel. Shots docs/shots/r3-a3-*.png
- 2026-12-04 [A11] structures.js: 43 stair flights (+floor ramps, cheeks, rails, covered roofs), 7 outdoor underpass cuts w/ retaining walls + carried deck, road/foot/rail bridges (O-Train truss, piers), rail tunnel portals, fences/walls/retaining walls/kerbs; ~45k tris, ~10 draw calls. Shots docs/shots/r3-a11-*.png
- R3 A2 wave2: openGround colonnade (recessed 3 m, columns, soffit, inset colliders) in buildings.js
- A7 wave3: Richcraft/Canal colours + emissive floor (0.14) in east.js
- (A1, r3) first-person body (src/player.js createAvatar): merged 1-draw-call mesh, shadow caster, hidden in ?fly/?shot; debug ?look=down / ?pitch=deg; shot=none now builds the player
- 2026-12-04 [A11 wave2] features.json built (14/16; 2 skipped), stair treads (light nosing), underpass walls #b9b5aa + soffit + cut-top rails, stone slope walls on library paths; structures ~59k tris.
- R3 A2 wave3: glassband walkway corridor + columns, lighter generic glass, parapet z-fight fix, piers, Ice House red entrance
- A4 trees (r3): terrain-seated, no trees in water/on road+rail beds, subtle sloped fallen leaves; wave 3: clear trunks, smaller 3-lobe crowns, yellow-orange palette, residence-quad + lawn fill trees (~200k tree tris).
- R3 wave3 A6: MacOdrum entrance (canopy, steps+rails, red sign, silver panels, mulch+boulders; ramp left to A11), Dunton lighter glass/piers #8b7d70/lit lobby. FEEDBACK items ticked.
- (orchestrator) Round 3 wave 3 integrated: residence-quad "floating slabs" were a camera inside Teraanga Commons, not geometry; added an inside-building camera warning in main.js; Loeb brick #7a3f2e; checked 83 calls / 697k tris / 60 fps / 0 errors; scorecard updated in docs/AGENTS.md.
