# ELEVATION audit (A10, round 3)

Method: viewed every photo in `ref/carleton/` (40) and the relevant ones in `ref/commons/` (about 35 outdoor shots; the rest are portraits, events,
logos or interiors with no elevation content). Cross-checked against `data/campus.json`: 43 `steps` ways, road `bridge`/`tunnelKind`, `barriers`
(wall/retaining_wall), `mm_*` areas, rail bridge/tunnel, buildings with `minHeight`. Coordinates are x,z (metres) of the **building centre** from
campus.json (north = -z); the real face/entrance side is not known from the photos unless stated, so use the nearest OSM path/footway end to place it.
All dimensions are **estimates from photos** (a storey ~3.5-4 m, a step ~0.17 m) unless a source is named. Status: **no** = nothing in OSM near
(<= 40 m of the footprint), **partial** = OSM has some of it (usually the steps but not the ramp/walls/railings), **yes** = fully covered.

"Near" counts for steps within 40 m of each footprint: Library 5 ways, Dunton 3, Tory 8, Herzberg 7, Paterson 7, Southam 2, Pigiarvik 3, Azrieli Theatre 2,
Azrieli Pavilion 4, St Patrick's 1, Athletics 1, Residences 1 each. Zero steps near Architecture, Minto, Canal, Nicol, Health Sci, Loeb, HCI, VSIM, Social Sci.

## Missing / partial (implement these)

| # | Feature | Location (building, approx x,z) | In OSM? | Source photo | Suggested modelling |
|---|---|---|---|---|---|
| 1 | **Open pilotis ground storey / covered colonnade**: upper floors cantilever over ~12 concrete columns, ground level fully open and walked through | Architecture Building (-124, 230) | no (solid footprint) | `commons/ArchitectureBuilding_Carleton_2019.jpg`, `carleton/architecture-800x600-1.jpg` | Keep the upper block at minHeight ~4.5 m (clearance = one storey, photo estimate), add ~12 square columns 0.6 m on a ~6 m grid along the S/E faces, covered path under it. Needs a footprint split (ground-floor core + upper ring); a plain `minHeight` override on the whole way would hollow out the core, so do not use one. |
| 2 | **Vehicle/pedestrian passage through the building** (University Centre): brick block with a ~6 m wide, ~4.5 m high open passage on its right side, columns on the open side | Nideyinan Centre (-147, 292) | no (the OSM `building_passage` ways are at (-16,412) and (183,6), not here) | `commons/UniversityCentre_Carleton_2019.jpg` | Passage ~6 m wide x 4.5 m high x ~20 m long through the east wing; columns 0.5 m. Exact position unverified: confirm with the footway/service road ends that touch the building. |
| 3 | **Entrance steps + wheelchair ramp + stone-faced retaining walls** at the quad entrance | MacOdrum Library (-299, 457) | partial (steps ways exist; no ramp, no walls) | `commons/MacOdrumLibrary_Carleton_2019.jpg` | 5 steps (~0.9 m rise) 4 m wide to the door, ramp ~15 m long x 2 m wide on the east side rising the same 0.9 m, black railings, stone-clad retaining wall 0.9 m high beside the ramp, low stone boulders in mulch beds. |
| 4 | **Long straight ramp with stone-faced retaining wall**, lawn lower on the other side (quad edge) | Main quad, between MacOdrum and Dunton (~-280, 410) | no (no walls/ramps near; quad is 2.5 m of OSM steps only) | `commons/MainQuad_Carleton_2019.jpg` | Ramp ~30 m x 3 m, rise ~1.5 m toward the Dunton end, random-ashlar wall 1.5 m on the east side tapering to 0, black railings both sides (west railing doubles as lawn fence), handrail on the paved side. Use `ctx.floors` ramp + `carveLine`. |
| 5 | **Sunken entry court**: stairs and ramp down ~2 m to the lower entrance, black railings, brick pit walls | Paterson Hall (-193, 464) | partial (steps ways 7-13 exist; ramp, walls, railings no) | `carleton/paterson-hall-800x600-1.jpg` | Pit ~8 m x 4 m, 2 m deep with railings on the street side, ~12 steps + a switchback ramp along the building. Dark brick plinth wall 1.2 m. |
| 6 | **Sunken stair well along the base of the brick wall** (stairs down ~2.5 m to a lower door under a roof slab) | Southam Hall / Loeb (-265, 506) / (-244, 565); photo is of the low block next to Loeb | partial (Southam steps 10, 10) | `commons/LoebSoutham_Carleton_2019.jpg` | Dog-leg stair ~12 steps, 1.6 m wide, black railings; planted slope beside it. |
| 7 | **Entrance footbridge over a sunken area** with railings, stone wall below | Southam Hall (-265, 506) west face | no | `carleton/southam-hall-800x600-1.jpg` | Deck ~12 m x 2.5 m about 1.2 m above the lower ground, rubble-stone wall under it, black railings; register as `ctx.floors`. |
| 8 | **Sunken ramp to the lower art-gallery door** with 1.5 m raw concrete retaining wall and a concrete block wall | St. Patrick's Building (-180, -162) | partial (steps 15 and a 1.2 m `wall` 8 m away) | `commons/StPatricks_Carleton_2019.jpg`, `carleton/st-patricks-800x600-1.jpg` | Ramp ~12 m x 2 m descending ~1.2 m along the south wall, concrete walls 1.5 m, boulder edging on the lawn. |
| 9 | **Entrance steps, ramp and raised planter/bench walls** | Human Computer Interaction Bldg (-294, 590) | no (no steps within 40 m) | `carleton/hci-800x600-1.jpg` | 4-5 steps + a ramp with steel handrails on the SW corner, concrete planter/retaining wall 0.8 m (green roof strip above), sloped grass bank. |
| 10 | **Raised paver plaza with curved white concrete retaining wall (~1 m)** over a lower lawn | Residence quad, near Lennox/Glengarry/Renfrew (~-110, -60), position low confidence | partial (only `mm_planter` and a few walls elsewhere) | `commons/ResidenceQuad_Carleton_2019.jpg` | Curved wall 1 m high, 0.4 m wide, light grey concrete, diamond grey pavers on the plaza, lawn 0.8-1 m lower. |
| 11 | **Open arcade at ground floor (pilotis recess)**: dark glazed core set back under the structural piers | Herzberg Labs (-118, 420), Steacie (-69, 358) | no | `carleton/herzberg-800x600-1.jpg`, `carleton/steacie-building-800x600-1.jpg` | Recess the ground floor 2.5-3 m behind the pier line (piers continuous to ground), ~3.5 m clearance. Probable, lower confidence than #1. |
| 12 | **Rubble-stone riverbank wall (~1.5 m) along the Rideau River** | Richcraft Hall (-13, 400), river side | partial (a `retaining_wall` exists 39 m away at the river bridge) | `commons/Carleton_University_s_Richcraft_Hall.jpg` | Loose ashlar/rubble face 1.5 m high with the lawn on top, along the SW boundary of Richcraft's lawn. |
| 13 | **Raised entrance terrace with canopy and railed edge** | Tory Building (-167, 366) | partial (8 steps ways exist; terrace edge/railings/canopy columns no) | `carleton/tory-building-800x600-1.jpg` | Terrace ~1.5 m up, black railings along the edge, flat canopy on 6 round columns. |
| 14 | **Pigiarvik raised podium with flights of steps** | Pigiarvik (126, 290) | partial (8, 9, 9 steps exist; podium walls no) | `carleton/pigiarvik-800x600-1.jpg` | Concrete podium ~1.5 m high round the base, broad stair (8 steps) at the entrance, ramp at the left end. |
| 15 | **Entrance stair with handrails (6 steps, ~4 m wide)** + stone base | Azrieli Theatre (-208, 295) | partial (6-step way exists) | `carleton/azrieli-theatre-800x600-1.jpg` | 6 steps, centre and side handrails; stone-clad base 0.5 m on the facade. |
| 16 | **Stepped seating / low concrete steps along the quad edge and brick bench walls** | Quad north edge near Dunton plinth (-250, 400); also Architecture/Canal forecourt (-150, 200) | no | `commons/Carleton_Quad_2020.jpg` (left), `commons/ArchitectureBuilding_Carleton_2019.jpg` (right) | 3-4 concrete tiers 0.4 m high x 12 m long; low priority. |
| 17 | **Residence bike terrace and brick bench walls (0.4-0.6 m)** | Lennox & Addington / Glengarry (~-90, -60) | no | `commons/ResidenceCommons_Carleton.jpg`, `commons/LennoxAddington_Carleton_2019.jpg`, `commons/ResidenceBuildings_Carleton_2019.jpg` | Low brick walls with limestone caps, 0.5 m; low priority. |
| 18 | **Athletics front: entrance ramp, handrails, raised brick planter** | Athletics Building (136, -27) | partial (5-step way) | `carleton/athletics-800x600-1.jpg` | Ramp 8 m x 1.5 m with steel handrail left of the door, brick planter wall 0.6 m right. |
| 19 | **Elevated indoor bridges Mackenzie - Minto CASE and Mackenzie - Architecture (5th floor)** | between Mackenzie (-142,139) / Minto (-85,79) / Architecture (-124,230) | no (no OSM connector way; the unnamed OSM buildings that touch two named ones are the Glengarry-L&A link and two bike sheds) | text only (`docs/ACCURACY.md`, src capitalmodern.ca); **no photo shows them** | Heights unverified, so no `minHeight` override set. Model only if the user wants them: 3 m x ~15 m glazed boxes at the 5th storey floor level (~16 m). |
| 20 | **Possible overhead walkway over a road** (horizontal deck with a hanging sign spanning the road, top-right of the picture) | Seen from a high window of a river-side building, location unclear (road north of Richcraft?) | no | `commons/Riverview_Carleton_2019.jpg` | Unverified: could be a reflection/ceiling edge. Do not model. |

## Already covered in OSM (verify only)

| Feature | Location | In OSM? | Source | Notes |
|---|---|---|---|---|
| Athletics-Norm Fenn/Ice House elevated walkway (way/290034613, OSM name "Walkway", `building=commercial`) | (183, 7) | **yes** | none (not visible in `athletics`, `ice-house`, `fieldhouse` photos) | OSM footprint is 13 x 25 m, touches Athletics (136,-27) and the Norm Fenn Gym wing (202,36) of the Ice House complex at 0 m. A `footway` `building_passage` (183,6) runs under it and a footway at (184.7,4.8) crosses beneath, so the underpass is mapped. Override `minHeight 3.2 / height 7.6` kept: **unverified** (no source), 3.2 m clearance is plausible for a footpath, but the 7.6 m top is above both neighbours' roof (Norm Fenn 5 m). If the walkway looks too tall, lower `height` to ~6.5. |
| Stairs, 43 `steps` ways around Dunton (24 steps), Tory (6-24), Paterson (7-13), Herzberg, Pigiarvik (8-9), Southam (10), Canal-lock approaches (3 each), Richcraft area (21, 22 at the river) etc. | see campus.json | yes | `commons/MacOdrum..`, `carleton/*` | Matches the photos (Azrieli Theatre 6, Pigiarvik 8-9, Library 5-7). |
| O-Train underpasses/tunnels | rail `tunnel` ways at (-630,-738), (-87,-374), (-303,-566); rail `bridge` at (81,446); road/path `tunnel=yes` at (-14,415), (-19,408), (-162,409), (38,352), (-144,-230), (1,130) | yes | none | Not visible in any photo (Tunnels_Carleton_2019 = indoor service tunnel, phase 2). |
| Road bridges (Bronson, Riverside, Campus Ave), Active Transportation Bridge, `mm_bridge` areas, canal locks crossing, `mm_quay` canal walls | see campus.json | yes | `commons/Canal-Carleton-may.jpg`, `Carleton_University_south_view_2.jpg`, `Dunton_Tower_Carleton_University_2014.jpg` | Stone lock walls ~3 m and quay walls ~1 m along the canal are mapped as `mm_quay`. |
| Terrain: river bluff (steep, ~8-10 m, shrubs) and berms | west/south river bank | yes (DEM) | `commons/CarletonU_by_Wilder.jpg`, `Carleton_University_River.jpg` | Only a texture issue (sumac scrub on the bank). |
| Parking garage P18 glass stair/elevator tower and ramp edge | (-83, -366) | n/a (building detail) | `commons/SouthView_Carleton_2019.jpg`, `ParkingGarage_Carleton_2019.jpg` | Glass stair tower at the corner of the garage; part of the building style, not elevation. |

## Counts
- Outdoor elevation features logged: 20 missing/partial entries + 6 already-covered = **26**.
- Not in OSM at all ("no"): 8 (#1, 2, 4, 7, 9, 11, 16, 17) plus 2 text-only/unverified (#19, 20) = **10**.
- Partial (steps present, ramps/walls/railings missing): 10 (#3, 5, 6, 8, 10, 12, 13, 14, 15, 18).
- Elevated connectors: only the Athletics walkway is supportable. No `minHeight` overrides added elsewhere (the other candidate unnamed buildings are bike sheds and a 70 m2 Glengarry-L&A link with no photo evidence).

## Top 10 to implement (value / certainty)
1. #1 Architecture pilotis (big, iconic, obvious in two photos)
2. #4 Main quad ramp + stone retaining wall (landmark area)
3. #3 MacOdrum entrance steps + ramp + walls (landmark)
4. #2 University Centre passage
5. #5 Paterson sunken court (stairs + ramp)
6. #6 + #7 Southam/Loeb sunken stair and entrance footbridge
7. #8 St. Patrick's sunken ramp + concrete walls
8. #9 HCI entrance steps/ramp/planter wall
9. #10 Residence quad curved wall + raised plaza
10. #12 Richcraft rubble river wall (+ #11 Herzberg/Steacie arcade as stretch)
