# ROUND4 refs (A10): what is really at the problem sites

Conventions: x east, z south (north = -z), terrain y from `data/terrain.json` (decoded like `src/terrain.js`; the DEM is City of Ottawa 2 m contours on a 4 m grid, so cuts, cheek walls and 2 m steps are smoothed away).
Confidence: **H** = seen in a photo or stated by a source; **M** = inferred from several clues; **L** = guess, check before building. Anything marked L should not drive geometry.
Photo paths are local reference copies in `ref/` (gitignored, never commit). Commons pages are `https://commons.wikimedia.org/wiki/File:<name>`; carleton.ca photos are reference only.

## 1. Every outdoor stair flight (43 `steps` ways)

Findings:
- **32 of 43 flights are "sitting flat" (H, computed)**: the terrain difference between the two ends is less than half of steps x 0.17 m. Examples: Tory 12 steps (2.0 m rise) vs terrain -0.2 m; the 24-step flight (-233,318)->(-218,337) rises 4.1 m vs terrain -0.3 m. Cause (M): the 4 m grid, `gradeRoad` and flattening smooth real 1.5-4 m grade changes, and the OSM ways are only 3-25 m long.
- 8 ways have `steps` 0 (count missing): 584274921/22 (far east, off campus), 733787863, 776106174/5, 1112174773, 1408895450/51 (two short Richcraft ones). Treat them as ramps or skip.
- Only the two big flights at (631,467)/(659,454) (off campus) have a terrain drop of the right size.
- **Rule that holds in every photo (H)**: the building entrance is the HIGH end, path or lawn the low end. Where `incline` is empty and terrain is flat, the table's "high end" is the end nearest a building.
- **Recommendation (M)**: do not trust the DEM at a flight. Seat the low end on terrain, raise a level landing of the building-side end to low + rise (flatten that pad in prepare), and add cheek walls (see `data/features.json`). Photos show flights of 5-13 steps with a landing between flights, treads ~0.30 m, risers 0.15-0.17 m, black steel handrails (centre rail on flights wider than ~3 m).
- Step rise 0.17 m assumed (Ontario Building Code max 0.2 m).

Table (generated from `data/campus.json` + `data/terrain.json`):

| way id | steps | rise m (x0.17) | first pt -> last pt (x,z) | terrain y first / last (dy) | tag incline | high end | nearest building (m) | flat? |
|---|---|---|---|---|---|---|---|---|
| 29570485 | 14 | 2.4 | (-12,135) -> (-16,147) | 7.2 / 7.1 (-0.1) | up | last | The Minto Centre for Adv (41) | FLAT (terrain -0.1 vs rise 2.4) |
| 282079570 | 12 | 2.0 | (-163,404) -> (-160,407) | 16.5 / 16.1 (-0.3) | down | first | Tory Building (6) | FLAT (terrain -0.3 vs rise 2.0) |
| 282079575 | 7 | 1.2 | (-189,389) -> (-183,386) | 18.8 / 18.3 (-0.4) | - | first | Tory Building (16) | FLAT (terrain -0.4 vs rise 1.2) |
| 282079578 | 7 | 1.2 | (-226,434) -> (-224,437) | 19.0 / 19.0 (-0.0) | - | last (near bldg) | Paterson Hall (16) | FLAT (terrain -0.0 vs rise 1.2) |
| 282079591 | 3 | 0.5 | (-262,416) -> (-260,415) | 17.6 / 17.7 (+0.1) | - | first (near bldg) | MacOdrum Library (20) | FLAT (terrain 0.1 vs rise 0.5) |
| 282193198 | 8 | 1.4 | (-163,411) -> (-161,410) | 16.2 / 16.1 (-0.1) | up | last | Tory Building (9) | FLAT (terrain -0.1 vs rise 1.4) |
| 283542461 | 24 | 4.1 | (-233,318) -> (-218,337) | 16.0 / 15.7 (-0.3) | - | last (near bldg) | Azrieli Pavilion (6) | FLAT (terrain -0.3 vs rise 4.1) |
| 372145178 | 11 | 1.9 | (-303,220) -> (-296,221) | 15.2 / 14.9 (-0.2) | down | first | Lockmaster's House (64) | FLAT (terrain -0.2 vs rise 1.9) |
| 437656463 | 8 | 1.4 | (149,273) -> (145,274) | 5.5 / 5.6 (+0.0) | up | last | Pigiarvik (1) | FLAT (terrain 0.0 vs rise 1.4) |
| 437656464 | 9 | 1.5 | (151,279) -> (147,280) | 5.4 / 5.5 (+0.0) | up | last | Pigiarvik (7) | FLAT (terrain 0.0 vs rise 1.5) |
| 437656465 | 9 | 1.5 | (154,285) -> (150,287) | 5.3 / 5.3 (+0.0) | up | last | Pigiarvik (1) | FLAT (terrain 0.0 vs rise 1.5) |
| 497442765 | 8 | 1.4 | (-42,-39) -> (-42,-35) | 9.5 / 9.4 (-0.1) | - | first (near bldg) | Lennox and Addington Hou (0) | FLAT (terrain -0.1 vs rise 1.4) |
| 506804575 | 20 | 3.4 | (-320,180) -> (-319,172) | 15.0 / 14.4 (-0.6) | down | first | Lockmaster's House (78) | FLAT (terrain -0.6 vs rise 3.4) |
| 532033413 | 6 | 1.0 | (198,275) -> (196,273) | 5.0 / 5.0 (+0.0) | up | last | Nesbitt Building (16) | FLAT (terrain 0.0 vs rise 1.0) |
| 532780353 | 6 | 1.0 | (-247,385) -> (-250,380) | 16.1 / 15.5 (-0.7) | - | first | Dunton Tower (0) |  |
| 584274921 | 0 | 0.0 | (842,687) -> (839,683) | 22.1 / 22.0 (-0.1) | down | first | National Wildlife Resear (728) | no count |
| 584274922 | 0 | 0.0 | (811,763) -> (807,759) | 23.2 / 23.0 (-0.1) | down | first | National Wildlife Resear (754) | no count |
| 585532949 | 21 | 3.6 | (631,467) -> (621,455) | 12.4 / 7.6 (-4.8) | - | first | National Wildlife Resear (417) |  |
| 585532951 | 22 | 3.7 | (659,454) -> (654,438) | 12.2 / 7.5 (-4.7) | - | first | National Wildlife Resear (435) |  |
| 688661876 | 10 | 1.7 | (-341,482) -> (-337,486) | 19.1 / 19.2 (+0.1) | - | last (near bldg) | MacOdrum Library (6) | FLAT (terrain 0.1 vs rise 1.7) |
| 688661878 | 10 | 1.7 | (-327,503) -> (-320,516) | 19.4 / 19.5 (+0.0) | - | first (near bldg) | MacOdrum Library (6) | FLAT (terrain 0.0 vs rise 1.7) |
| 693760699 | 7 | 1.2 | (-148,410) -> (-147,413) | 15.2 / 15.0 (-0.2) | down | first | Tory Building (12) | FLAT (terrain -0.2 vs rise 1.2) |
| 704635368 | 5 | 0.9 | (-605,-442) -> (-607,-441) | 24.7 / 24.8 (+0.1) | - | first (near bldg) | Leeds House (431) | FLAT (terrain 0.1 vs rise 0.9) |
| 733787863 | 0 | 0.0 | (-315,130) -> (-322,129) | 11.1 / 11.4 (+0.3) | up | last | Engineering Design Cente (102) | no count |
| 749036783 | 20 | 3.4 | (-300,182) -> (-299,176) | 13.9 / 13.3 (-0.6) | - | first | Canal Building (82) | FLAT (terrain -0.6 vs rise 3.4) |
| 749036785 | 3 | 0.5 | (-311,139) -> (-311,139) | 11.5 / 11.5 (-0.0) | down | first | Engineering Design Cente (99) | FLAT (terrain -0.0 vs rise 0.5) |
| 749036786 | 3 | 0.5 | (-297,141) -> (-298,141) | 11.5 / 11.5 (-0.0) | - | first (near bldg) | Engineering Design Cente (86) | FLAT (terrain -0.0 vs rise 0.5) |
| 749036790 | 3 | 0.5 | (-309,221) -> (-310,221) | 15.3 / 15.3 (+0.0) | up | last | Lockmaster's House (57) | FLAT (terrain 0.0 vs rise 0.5) |
| 749036791 | 3 | 0.5 | (-325,219) -> (-323,219) | 15.6 / 15.6 (-0.0) | up | last | Lockmaster's House (46) | FLAT (terrain -0.0 vs rise 0.5) |
| 749036793 | 3 | 0.5 | (-303,181) -> (-304,181) | 14.3 / 14.4 (+0.0) | - | first (near bldg) | Canal Building (86) | FLAT (terrain 0.0 vs rise 0.5) |
| 749036795 | 3 | 0.5 | (-318,180) -> (-317,180) | 14.9 / 14.9 (-0.0) | - | first (near bldg) | Lockmaster's House (80) | FLAT (terrain -0.0 vs rise 0.5) |
| 766382048 | 6 | 1.0 | (-236,301) -> (-235,305) | 15.9 / 16.0 (+0.1) | - | first (near bldg) | Azrieli Theatre (10) | FLAT (terrain 0.1 vs rise 1.0) |
| 776106174 | 0 | 0.0 | (-288,81) -> (-277,83) | 10.5 / 10.4 (-0.1) | - | last (near bldg) | Engineering Design Cente (80) | no count |
| 776106175 | 0 | 0.0 | (-231,-688) -> (-237,-694) | 9.5 / 9.6 (+0.1) | down | first | Parking Garage (P18) (292) | no count |
| 787014977 | 5 | 0.9 | (-27,-357) -> (-29,-355) | 7.4 / 7.3 (-0.1) | - | last (near bldg) | Parking Garage (P18) (2) | FLAT (terrain -0.1 vs rise 0.9) |
| 1112174773 | 0 | 0.0 | (-194,134) -> (-194,134) | 9.2 / 9.2 (+0.0) | - | last (near bldg) | Mackenzie Building (3) | no count |
| 1297487434 | 10 | 1.7 | (159,176) -> (161,175) | 5.7 / 5.7 (-0.1) | - | last (near bldg) | Carleton Technology & Tr (4) | FLAT (terrain -0.1 vs rise 1.7) |
| 1297487448 | 15 | 2.6 | (-110,-179) -> (-117,-173) | 8.8 / 8.9 (+0.1) | - | first (near bldg) | Stormont House (6) | FLAT (terrain 0.1 vs rise 2.6) |
| 1408895450 | 0 | 0.0 | (-47,427) -> (-52,421) | 6.2 / 6.5 (+0.3) | up | last | Herzberg Laboratories (2) | no count |
| 1408895451 | 0 | 0.0 | (-38,422) -> (-43,414) | 6.2 / 6.5 (+0.4) | - | last | Richcraft Hall (2) | no count |
| 1503370102 | 5 | 0.9 | (127,39) -> (133,46) | 5.1 / 5.1 (-0.0) | - | first (near bldg) | Athletics Building (30) | FLAT (terrain -0.0 vs rise 0.9) |
| 1584142519 | 13 | 2.2 | (-154,414) -> (-151,411) | 15.5 / 15.3 (-0.1) | down | first | Tory Building (12) | FLAT (terrain -0.1 vs rise 2.2) |
| 1584142521 | 12 | 2.0 | (-159,410) -> (-157,412) | 15.9 / 15.7 (-0.2) | down | first | Tory Building (8) | FLAT (terrain -0.2 vs rise 2.0) |

FLAT 32 NOCOUNT 8

### Ten most visible stairs (photo descriptions)
| # | Flight(s) | Game xz | What the photo shows | Conf |
|---|---|---|---|---|
| 1 | Azrieli Theatre 766382048 (6 steps) | (-236,301) | `ref/carleton/azrieli-theatre-800x600-1.jpg`: wide (~4 m) shallow flight of ~6 steps in light concrete, black handrails each side and centre, up to glass double doors set in a rough limestone base; building high, street/pavers low. | H |
| 2 | Pigiarvik 437656463/4/5 (8, 9, 9 steps) | (149,273)-(154,285) | `ref/carleton/pigiarvik-800x600-1.jpg`: broad concrete stairs up to a concrete podium at the base of the building, about 1.5 m; three flights side by side, path low. | M |
| 3 | Tory 282079570, 282193198, 1584142519, 1584142521, 693760699 (12, 8, 13, 12, 7) | (-163,404)..(-148,410) | `ref/carleton/tory-building-800x600-1.jpg`: terrace in front of the entrance with a canopy on round columns, railed terrace edge, several flights down to the pavers; terrace ~1.2-1.5 m up. | M |
| 4 | Paterson 282079578 (7) | (-226,434) | `ref/carleton/paterson-hall-800x600-1.jpg`: black railings around a sunken lower entrance court, stair beside a brick pit wall; ~2 m down from the plaza. | M |
| 5 | MacOdrum west 688661876/8 (10 + 10) | (-341,482), (-327,503) | No clean photo of these two flights; treat as 10-step flights between the library plaza (y 19.4) and the lower west paths. | L |
| 6 | Library quad 282079591 (3 steps) | (-262,416) | `ref/commons/MacOdrumLibrary_Carleton_2019.jpg` (cropped views): 4-5 steps (about 0.9 m) in front of the door, wide concrete landing, black rails with a ramp on one side. OSM has 3; 4-5 in the photo. | M |
| 7 | Dunton 532780353 (6) at (-247,385) | (-247,385) | Quad end of the Dunton plinth path; no direct photo. | L |
| 8 | Carleton Tech Training Centre 1297487434 (10), Stormont/Teraanga 1297487448 (15) | (159,176), (-110,-179) | No photo of the stairs themselves. 15 steps (2.6 m) beside Teraanga Commons is the largest in the residence area. | L |
| 9 | Canal lock approaches 506804575, 749036783 (20, 20), small 3-step ones at (-311,139)-(-325,219) | (-320,180), (-300,182) | `ref/commons/Carleton_University_-_panoramio.jpg`: dressed grey limestone lock walls ~3 m above water, bollards, flat path; the 3-step flights are at lock-gate crossings. | M |
| 10 | Athletics 1503370102 (5), Lennox & Addington 497442765 (8) | (127,39), (-42,-39) | `ref/carleton/athletics-800x600-1.jpg`: low ramp+rail at the entrance, 5 steps is plausible; Lennox: low brick-and-limestone-cap walls, 8 steps at the end of the bike terrace (`ref/commons/ResidenceCommons_Carleton.jpg`). | L |

## 2. Tunnels and underpasses under the O-Train tracks (excluding Tunnel A..G)

Data (H): the Line 2 alignment near campus is way 130297612 (surface, ground y ~7.0-7.6 from (2,71) to (50,380)), plus embankments and a bridge (way 43932582) at the river south of (57,395). Rail ground is level with the paths in the DEM, so the DEM shows **no cut**: the track bed sits on the same y as the path ends.

| Way | From -> to (x,z) | Length | Under what | y at ends | Notes |
|---|---|---|---|---|---|
| 29570197 cycleway `tunnel=yes layer -1` | (-6,130) -> (7,131) | 13 m | Line 2 at x ~0 (rail 4 m from the path) | 7.3 / 7.4 | width 2.5 |
| 729960764 path "Campus Walkway" `tunnel=yes` | (34,354) -> (41,350) | 8 m | Line 2 at (37,355) | 7.0 / 7.0 | width 2 |
| 1292695275 / 1292695278 footways `tunnel=yes layer -1` | (-37,421)->(-0.5,395) and (5,403)->(-33,427) | ~45 m each | **not under the rail** (50 m away): they run beside the University Drive passage under Richcraft (see section 3) | 5.7-6.1 | |
| 496132980 footway `building_passage` | (181,7)->(185,5) | 4 m | under the Athletics-Norm Fenn walkway (not rail) | 5.8 | already handled |
| 1222879377 footway `layer -1` | (-71,225)->(-36,211) | ~35 m | Nicol/Health Sciences forecourt, not rail | 11.1->9.5 | campus link, not rail |

Real-world facts (H, Wikipedia "Carleton station" + railfans.ca):
- The station has two side platforms and a pedestrian underpass beneath the tracks; the **southernmost underpass linking Richcraft Hall and Pigiarvik was rehabilitated in Stage 2**, the main underpass between the platforms and the Maintenance Building was demolished and rebuilt about twice as long (double-tracking above). A short tunnel stub at the north end of the platforms is meant to connect to the campus tunnels, probably via Minto CASE (not connected).
- OC Transpo: "a multi-use pathway connects the northbound and southbound platforms via a tunnel under the tracks on the south side of the station."

What is NOT available (honest): no photo in the refs shows an underpass portal, and I found no source with dimensions. Everything below is a design recommendation for the builders (M), not a measured fact:
- **Portal shape (L/M)**: a rectangular concrete box, ~3.0-3.5 m wide x ~2.7-3.0 m clear height (cycleway wider, 3.5 m), flat roof slab, plain light-grey concrete, short wing walls at the portals.
- **Track and deck go OVER (H from the user)**: the rail bed/bridge deck stays at terrain y (7.0-7.4); the path floor drops to y - (clear height + slab ~0.6) = about 3.4 m below the track. The approach is a cut (cheek walls 3 m high tapering to 0 over ~15-20 m); the DEM is flat, so `carveLine` the path down both sides and keep the rail height constant across the opening (no dip).
- **Fences (M)**: safety fences belong **on top of** the cut walls and the portal, along the sides of the cut (about 1.8 m black or chain-link), never on the path floor and not under the track. Rail has its own fence along the corridor.
- Sources: https://en.wikipedia.org/wiki/Carleton_station ; https://otrain.railfans.ca/station/carleton ; https://www.octranspo.com/en/our-services/stations-2/carleton-01

## 3. Richcraft Hall (-13,400): passage, stairs and parking

| Fact | Value | Conf |
|---|---|---|
| Parking under the building | Carleton states "Parking Lot **P16** is under the Richcraft Hall building" (4-hour visitor limit); a CME venue guide describes a P16 entrance with a ramp and elevator up to levels 1-2 of Richcraft. | H (https://carleton.ca/uganda-collection/location-and-directions/ ; https://forum2026.cme-emh.ca/docs/parking-directions.pdf) |
| OSM passage | tertiary `building_passage` (-34,425) -> (2,399), 45 m, width 9 m; ground y 5.9 -> 5.8. Plausibly the road to the P16 parkade that runs under the building's podium. | M |
| Clear height / width | Not found in any source. A 2-lane parkade entry is ~3.0 m high x 7-9 m wide. | L |
| Tunnel footways beside it | two `tunnel=yes layer -1` footways, 45 m, on either side, y 5.7-6.1 (a pedestrian path through/under the podium, probably the "Richcraft-Pigiarvik underpass" link under the rails, which continues east to Pigiarvik at (126,290)). | M |
| Terrain around | Building 5.5-6.2 m on the SW (river) side, falling to 4.0 at (-16,456) and 1-3 at the river; NE side (campus) rises to 7.6-8.6 at (-54,401)/(-67,399). So the podium is a **half-buried storey on the river side**. | H (DEM) |
| Stairs near | The two 0-step "steps" ways (-47,427)->(-52,421) and (-38,422)->(-43,414), 4-5 m each, rise 0.3-0.4 m only in the DEM: they are a short ramp/stair beside the passage mouth, not a real flight. | M |
| Parking structure near Richcraft | P16 *is* under Richcraft. The only free-standing parkade in OSM is "Parking Garage (P18)" at (-83,-366), 15 m, 5 steps at (-27,-357): it is 760 m away (north end of campus), a concrete 3-4 level open-sided deck with a glass stair/elevator tower at the corner (`ref/commons/SouthView_Carleton_2019.jpg`, `ParkingGarage_Carleton_2019.jpg`: white/light-grey metal-panel facade, tall glazed stair tower). Not the one near Richcraft. | H |
| Facade (for reference) | blue-green curtain wall on the river-facing SW faces, dark grey-purple brick wings with ribbon windows, cantilevered top slab, ~1.5 m rubble-stone riverbank wall on the lawn edge (`ref/commons/Carleton_University_s_Richcraft_Hall.jpg`). | H |

Build advice (M): keep the building footprint at upper floors; open a 9 m x 3.0 m road tunnel along the passage line (-34,425)->(2,399) through the podium, add ramp mouths at both ends with a cut into the NE slope (rises to ~8), and the two 2.5 m footway tunnels beside it. Don't invent a stair flight there; the DEM has none.

## 4. Library quad in front of MacOdrum (-290,420 .. -260,380)

- **Quad is LOWER than the library plaza and the quad steps/ramps UP to the library (H)**. DEM: quad paths 15.8-16.1 at (-270,400)/(-248,385); library entrance face 17.6 at (-262,416); library plaza 19.0 south-east of the library (-240,449). Carleton's accessibility page: "accessible main entrance with ramp leads to **level 2**, located next to the Quad", the tunnel entrance leads to level 1; Dunton also has "a ramp from the Quad onto the second level" (https://carleton.ca/campus/buildings/macodrum-library/ ; https://carleton.ca/campus/buildings/dunton-tower/).
- Level change: ~1.7-1.8 m from the quad path at (-270,401) up to the entrance at (-262,415) over ~16 m. In the photos: a **ramp** (3 m wide, black railings both sides, stone-faced retaining wall on the Dunton side, lawn lower on the other) plus **4-5 steps** at the door with a wide landing (`ref/commons/MainQuad_Carleton_2019.jpg`, `ref/commons/MacOdrumLibrary_Carleton_2019.jpg`). OSM has 3 steps (way 282079591) at (-262,416).
- Hence the "dip at the library end": the terrain must **rise** toward the library face (not dip). Fix by pulling the quad lawn/paths up to the DEM values near the building and keeping the entrance landing at y 17.6-17.9; do not carve the quad down near the building.
- Historic note (H, capitalmodern): the quad was a raised landscape with a double-decked ring (walkway above, tunnel below); the north side originally had terraces and stairs stepping down to the ring road; those terraces are gone, replaced by Dunton Tower and Azrieli Pavilion (https://capitalmodern.ca/?p=2705).
- Already in `data/features.json`: `macodrum-quad-ramp` (-270.2,400.9)->(-261.5,414.0) rise +1.7 and `macodrum-ramp-wall`.
- Conf: level change H (+/- 0.3), step count M (4-5), ramp H.

## 5. Nideyinàn Centre (style `unicentre`, -147,292; data says 17 m, 4 levels from `levels`)

Sources: https://capitalmodern.ca/?p=2175 (H); photos `ref/carleton/nideyinan-800x600-1.jpg`, `ref/commons/UniversityCentre_Carleton_2019.jpg`; https://carleton.ca/campus/buildings/nideyinan/.
- **History/massing (H)**: opened 1970, enlarged piece by piece until the late 2000s: a block toward Campus Ave (bookstore, cafeteria), classrooms added in the quad facing the Architecture Building, a large hall filling the gap to Tory, and a 2000s atrium over the former maintenance laneway on the south side. The footprint is long and irregular (36 vertices, wings from (-199,307) to (-88,296) to (-137,271), bounding ~110 x 100 m); it is a **mid-rise podium with low blocks, not a tower**.
- **Storeys/height**: the source mentions a "view from the fourth floor"; the photos show 3-4 storeys of ~4 m (lower, full-height hall/cafeteria volumes taller). Keep 4 levels, ~15-17 m. (M; no source gives the number.) Real height unverified: 17 m is plausible.
- **Materials (H)**: the original dark iron-spot "Carleton brick" (north facade, facing the Canal Building; photo shows dark brown-purple brick, ~#5e4a45) with board-formed concrete columns, guard rails and underside, square pot lights under the laneway soffit (H, capitalmodern). 2000s additions: pale grey concrete masonry block (light grey, ~#9ea2a2) with a tall glazed stair/entrance bay in aluminium curtain wall (photo nideyinan-800x600-1.jpg) and a dark brick pier; white/silver standing-seam metal roof edge.
- **Glazing**: ribbon windows in a repetitive dark band on the older brick blocks (windows set deep, mostly narrow horizontal, per UniversityCentre photo); the 2000s additions have a full-height glazed bay (~7 m x 3 storeys), a ground-floor glass storefront band for the cafeteria/bookstore with a thin metal canopy.
- **Entrances (H)**: north entrance from the quad with a vestibule (original brick); an entrance on the west facade (with a small flat canopy, glass doors) and a loading area on the west; a covered passage/open undercroft with square brick/concrete columns on the south-east (photo UniversityCentre_Carleton_2019: brick tower core with a vehicle passage on the right, columns, ~4.5 m clear).
- Roof flat, dark membrane, rooftop antennas on the grey block (H, photo).
- Conf: massing H, storeys M, colours M, wing positions M (use the OSM footprint).

## 6. Health Sciences Building (-50,317; data 29 m, 7 levels)

- **Storeys (H)**: Carleton's archived-projects list, Carleton research and MedicalExpo all say **seven storeys** (https://carleton.ca/fmp/our-services/construction/major-capital-projects/archived-projects/ ; https://research.carleton.ca/2015/carleton-announces-new-health-sciences-building). Architects MontgomerySisam with NXL and Bryden Martel, ~11,245 m2 gross, occupancy May 2018. So `levels 7` is right.
- **Height (M)**: ~7 storeys of laboratory/office space with a taller glazed ground floor and a mechanical penthouse: 29 m is consistent (ground ~5 m + 6 x ~3.9 m); LOD1 sources don't contradict. **No override change made.** The photos (`ref/commons/HealthSciencesBuilding_Carleton_2019.jpg`, `ref/carleton/health-sciences-800x600-1.jpg`) show 7 floors above a double-height glazed base.
- What probably "looks wrong" is the facade, not the height (M): the real facade is **light grey/white vertical precast fins with tall narrow slot windows** on the upper 6 floors, a **full-height curtain wall** on the corner and a **glass storefront ground floor with a projecting canopy** and an inset entry. `windows: punched` + flat grey metal reads wrong; suggest `windows: ribbon`/vertical-slot, colour #d9dde0 with fin shadows, glazed ground floor.

## Sources
- https://en.wikipedia.org/wiki/Carleton_station
- https://otrain.railfans.ca/station/carleton
- https://capitalmodern.ca/?p=2175 ; https://capitalmodern.ca/?p=2705
- https://carleton.ca/campus/buildings/macodrum-library/ ; https://carleton.ca/campus/buildings/dunton-tower/ ; https://carleton.ca/campus/buildings/nideyinan/
- https://carleton.ca/uganda-collection/location-and-directions/ ; https://forum2026.cme-emh.ca/docs/parking-directions.pdf
- https://www.archdaily.com/896308/carleton-university-health-science-building-montgomery-sisam-architects
- Local photos: `ref/commons/*` (Wikimedia Commons, credits in `ref/commons/credits.json`), `ref/carleton/*` (reference only).
