# Round 7 brief: fidelity pass (quad, trees, stairs, Richcraft parkade + river, Herzberg–Steacie–Richcraft walk)

The user (2026-12-10): "improve the fidelity and continue: the quad by the library, the number and density of the
trees, all the stairs, the parkade by Richcraft and the river, and the walkway from Herzberg to Steacie and Richcraft."
Standing rules: don't over-engineer; walking only; plain sans-serif signs (no Carleton logo/wordmark); never commit
or texture from ref/carleton photos; never scrape Google Maps / Street View; prove changes in a real browser.

## What the orchestrator already did
- **Lidar tree crowns:** `tools/canopy.py` -> `data/canopy.json`, loaded as `ctx.canopy = {trees: [[x, z, h, r], ...]}`:
  11 574 crowns from NRCan lidar (DSM − DTM, buildings/bridge decks masked out), h = tree height above ground
  (p10/50/90 = 5.1/10.2/19.8 m), r = crown radius (1.2–7.5 m). OSM has only 2 204 tree points. Lidar is 2020, so a few
  newer plantings are only in OSM, and some lidar "trees" may be tall shrubs, wires or leftovers along building edges.
- Before shots (orchestrator): `docs/shots/r7-before-{quad,herzberg,parkade,tory-stairs,trees}.png`.

## Findings from the before shots (orchestrator)
- Quad: a few small lollipop trees on a plain lawn. The photos show big full-crowned maples/ash (10–20 m), tall white
  pines, a dressed grey limestone retaining wall with a long railed ramp up to the library side, a paved centre with
  benches, picnic tables, bins, a rust-brown abstract sculpture, black lamp posts (`ref/commons/Carleton_Quad_2020.jpg`,
  `MainQuad_Carleton_2019.jpg`, `MacOdrumLibrary_Carleton_2019.jpg`, `LibraryRoad_Carleton.jpg`).
- Herzberg–Steacie–Richcraft: bare grass between the three buildings with a brown strip. The photo
  (`ref/commons/RichcraftHall_Carleton_2019.jpg`, looking along the walk with Richcraft left, Steacie right) shows a wide
  light concrete walk with a red-brick edge band, black bollards, an irregular flagstone court in front of Richcraft,
  low dark-brick planter walls with limestone caps full of shrubs, boulders, a spruce and maples, plain red name signs.
- Parkade: the University Drive passage under Richcraft reads, but there is no parking: Carleton says P16 is under
  Richcraft (ROUND4-REFS §3). `ref/commons/Riverview_Carleton_2019.jpg` (from Richcraft looking north along the river)
  shows the riverside: University Drive curving along the Rideau, a riverside path on the lawn, mature trees, and on the
  right a parking entrance with a red "Parking" sign and a horizontal concrete beam/canopy.
- Stairs: grey ramps with railings; grass wedges poke through at the sides; no tread/riser read; cheek walls barely there.
- Trees campus-wide: far too sparse compared with every aerial/ground photo.

## Assignments (one owner per file; acceptance tests are measured, report the numbers)
| Item | Owner | Acceptance test |
|---|---|---|
| T Trees everywhere | campus-trees (A4), src/trees.js | Use `ctx.canopy` as the main tree source (each crown at its lidar height and radius); OSM trees with no lidar crown within 3 m are kept (new plantings). Report: count drawn, count dropped and why. 0 trunks inside a building footprint, a road/path ribbon (move the trunk up to 2.5 m to the ribbon edge, else drop), water or a sports pitch. Fuller crowns (several lobes, real proportions: crown base ~1/3 of height), tall white pine / spruce conifers, autumn palette from the photos. Perf: trees ≤ 300k triangles and ≤ 10 draw calls in the worst campus view (use a distance LOD/billboard if needed); report renderer.info before/after from the quad and from an aerial shot. |
| Q Library quad | campus-core-landmarks (A6), src/landmarks/core.js | Photo features present and placed from data: limestone retaining wall + railed ramp on the library side, paved centre with pavers, benches/picnic tables/bins around it (don't duplicate A12's OSM benches within 2 m), the rust sculpture, concrete path edges. Player can walk the whole quad: walk the ramp and every path in play mode (key presses), max step ≤ 0.45 m, nothing buried or floating (> 0.1 m gap). Trees on the quad are A4's (lidar); don't add trees in core.js. Before/after pair from the same camera as `r7-before-quad.png` (cam=-215,1.7,372,-290,4,445). |
| P Richcraft parkade + river | campus-east-landmarks (A7), src/landmarks/east.js | P16 visibly a parkade: a garage opening/entry off the University Drive passage under Richcraft with concrete columns, pale concrete soffit, ceiling lights, a height bar, a plain sans "P16 Parking" sign, a dim interior with a few parked cars and painted bays (walk in at least 10 m; colliders on columns). The river side of Richcraft: terraces/rubble-stone bank wall and lawn to the riverside path as in the photos. Walk it in play mode. Before/after from cam=-55,1.7,445,-5,4,405. |
| W Herzberg–Steacie–Richcraft walk | campus-east-landmarks (A7), src/landmarks/east.js | The walk exists: concrete walk with red-brick edge bands between Herzberg (-118,420), Steacie (-69,358) and Richcraft (-13,400), flagstone court, bollards, brick planter walls with limestone caps and shrubs, boulders, signs. Derive alignment from OSM footways/entrances there (and the photo); seat on terrain (no gaps); walk it end to end in play mode. Before/after from cam=-95,1.7,395,-30,6,400. |
| S All stairs | campus-structures (A11), src/structures.js | Every flight: visible treads with a nosing line and darker risers, concrete cheek walls with a cap, black steel handrails both sides (+ centre rail if wider than 3 m), landings; no grass or terrain poking through the treads or cheek walls (sample terrain inside every flight footprint: report the count of samples above the tread surface − 0.03, target 0); buried-flight count stays ≤ 1 (structures flightStats); every flight walked up and down by the floor-walk scan (max step ≤ 0.45) and at least 6 named flights walked with key presses (Tory cluster, Azrieli Theatre, Paterson, library west 688661876/8, Pigiarvik, Stormont 1297487448). Before/after from cam=-140,1.7,428,-160,15,405 (move it out of Herzberg: the red banner showed). |

Budgets: whole scene < 300 draw calls and < 1.35M triangles incl. shadows; report your module's delta.
Shared files (main.js, terrain.js, data/*): ask under "## Requests" below; don't edit them.
Screenshots: `bash tools/shot.sh custom "cam=..." docs/shots/r7-<id>-<name>.png` (max 3 each, serialised; never wait
> 2 min) or the browser pane. A red "CAMERA INSIDE BUILDING" banner means move the camera.

## Requests
