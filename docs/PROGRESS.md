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
