# ROUND5 refs (A10) for A11 (campus-structures)

Coordinates: x east, z south, y from `data/terrain.json` (decoded like `src/terrain.js`). Confidence: **H** = in data or a source, **M** = inferred from several clues, **L** = guess, do not let it drive geometry.
Honest gap: no photo of either structure is available. Wikimedia Commons has no underpass or P18 portal photo (searched Commons API, 0 hits). The in-repo refs (`ref/commons/ParkingGarage_Carleton_2019.jpg`, `SouthView_Carleton_2019.jpg`) show only P18's above-ground facade. railfans.ca and some carleton.ca pages gave 403 or no description. No Google Maps/Street View used. Everything about walls and portals below is design advice unless marked H.

## 1. The underpass closest to the station (user: path parallel to tracks, slopes down, turns LEFT, goes under; grey brick walls; stairs entrance in front of Nicol)

### Which route (M-H)
It is the cycleway that leaves the station path at (-20,59) and runs south beside the tracks, then bends east into the only layer -1 rail crossing near the station. Two OSM ways fit exactly; no other crossing exists between z 60 and z 350 except the small "Campus Walkway" tunnel at (34,354).

Tracks at the crossing (H): siding 130297612 at x = -2 (z 127), main 700005219 at x = +3.6 (z 130). Both at y 7.0-7.3. The bed is about x -4..6. The DEM is flat there (7.2-7.4), so it shows no cut: the cut must be carved.

### Ordered polyline, station end to far side (x, z, DEM ground y)
| # | Point | Way | Note |
|---|---|---|---|
| 1 | (-20,59) 7.2 | 1223916707 `cycleway` layer 0 | leaves station path (also joins 753598166 path and footway 301051838) |
| 2 | (-14,66) 7.0 | same | turns to run south, parallel to the tracks (~13-15 m west of the siding) |
| 3 | (-15,77) 7.0, (-15,98) 7.3, (-16,113) 7.4 | same | long straight, x about -15 |
| 4 | (-16,122) 7.3 | same | start of the LEFT bend (heading south, east = left) |
| 5 | (-15,125), (-14,127), (-13,128), (-10,129) | same | 4 short segments of bend |
| 6 | (-6,130) 7.3 | joins 29570197 | **portal, west side** |
| 7 | (-6,130) -> (7,131) | 29570197 `cycleway tunnel=yes layer=-1`, width 2 (OSM) | 13 m box under both tracks (x -2 and +3.6) |
| 8 | (7,131) 7.4 | joins 1036402611 `cycleway` layer 0, width 3 | **portal, east side**, then climbs back east: (12,130), (15,129), (18,128), (25,124), (33,119), (40,115) 7.4 |
All points above are H as data. That this is "the" underpass the user means is M (it matches parallel-then-left-then-under).

### Below grade (what to sink)
- Definitely below grade (H, OSM tags): 29570197 only (tunnel=yes, layer -1).
- Must also be sunk to make the user's "slopes down" true (M): the last ~60 m of 1223916707, from about (-15,77) to (-6,130), and the first ~25 m of 1036402611 after (7,131), to get back up to 7.4. OSM tags these layer 0; the DEM (4 m grid, contours) smooths the cut away.
- Depth (M): track bed = ground y 7.0-7.3 (DEM). Clear height ~2.7-3.0 m plus ~0.6 m deck/slab, so floor y about **3.7-4.0**, i.e. ~3.3-3.5 m below the track (same figure as ROUND4-REFS section 2). Slope: 3.3 m over ~60 m = 5.5 % (about 1:18), typical accessible grade, which fits "sloping down" along the tracks (M). Keep the rail bed at constant y across the opening.
- Cut walls: height = ground - floor, 0 at about (-15,77), ~3.4 m at the portal (-6,130). The same on the east side over ~25 m.

### Stairs "in front of Nicol" (M)
- Way **29570485** `highway=steps`, step_count 14, width 5, `ramp=yes ramp:bicycle=yes`, incline up, handrail yes, concrete, (-12,135) -> (-16,147). 14 x 0.17 = 2.4 m rise (H, data).
- Low end (-12,135) joins the approach at (-10,129) via way 1223916708 (`path`, concrete, (-12,135)->(-10,129)), i.e. just before the west portal. High end (-16,147) continues as path 130342941 -> (-20,157) -> (-23,163), which meets footways 1339036361 (-33,163)->(-23,163) and 1339036363 (x -33, z 163..208), the sidewalk running along Nicol's east face (Nicol east wall x about -45, z 177..207; Nicol centroid (-63,191)). So the user's "entrance in front of Nicol with stairs going down" is this flight (M). It is ~30-55 m from Nicol's walls, not at its door.
- Geometry advice (M): the flight runs from the high end (-16,147) NNE down to (-12,135), dropping 2.4 m into the cut. Its bottom (~y 4.7 if the top is ground 7.1) then meets the approach floor at (-10,129) where the floor is already ~3.8-4.0. High end ground ~y 7.1. Use a wide (5 m) flight with a side ramp (ramp:yes), black handrails (OSM handrail=yes).
- Not related (H): 1222879377 footway layer -1 (-71,226)->(-33,208), y 11.1 -> 9.2, on Nicol's south side. It has no tunnel tag and no steps; DEM drops 1.9 m along it (this is a gentle sunken forecourt path). A secondary candidate for a "going down at Nicol" feel, but not the O-Train link.

### Wall material (user + L)
- User says grey brick walls (H, from user; no photo found). Use dark-to-mid grey brick (suggest #8a8d90 to #70737a, running bond), plain.
- Caps and railings (L): a pre-cast concrete coping cap (~0.1 m) and a ~1.1-1.2 m black steel guard rail on the top of the cut walls where the drop exceeds ~1 m. Tunnel ceiling: concrete.
- Dimensions (L): box 3.0-3.5 m wide x 2.7-3.0 m clear. Cut 4 m wide at the floor (path width 3 m on the east side, 2 on the west).
- Safety fence along the tracks (see section 3) continues on both sides above the portal.

## 2. "The tunnel underneath P18"

### What is there (H data, M interpretation)
- It is the **O-Train rail line under the garage**, not a road tunnel. OSM way **496131162**: `railway=light_rail`, `tunnel=building_passage`, `layer=-1`, 98 m, (-60,-333) -> (-86,-375) -> (-114,-415), DEM rail y 3.1 -> 3.1 -> 3.0 (H). The carleton.ca visiting page describes P18 as built over the O-train tracks (H, source: https://cuag.ca/visiting/).
- P18 (building 416631401): 3 levels, 15.4 m, footprint from x -145..-29, z -436..-306; terrain under its vertices ranges 3.0-9.6 (the DEM already has the rail cut). The rail enters at the NE long edge near the footprint vertex (-60,-333) and leaves at vertex (-114,-415) on the SW edge. A rail "black block" is the garage mass with no opening cut.
- Approach (H data): rail 130298112 `cutting=yes` (-22,-246) -> (-60,-333), a single track (the two tracks merge at (-22,-246)), DEM y 5.7 (at (-41,-293)) -> 3.1 at the portal, i.e. a ~2.5 m deep cut over ~45 m. OSM railway area **1334527846** (-70,-326), (-60,-305), (-36,-319), (-47,-341) is the cut/portal mouth (about 25-35 m across), and the bigger corridor area is 771750328.
- **Campus Avenue bridge over the cut just before the portal** (H): way 130298110 `tertiary` bridge, layer 1, (-30,-313) -> (-64,-294), 39 m, width 9 (tertiary), with footways 304600802 (-67,-300)->(-29,-321) and 1331404969 (-61,-288)->(-22,-309), both layer 1 bridge. Rail passes under it at about (-45,-303), y 3.9-5.7.
- Exit: after (-114,-415) the line returns to a cutting, 496131161 (-114,-415) -> (-257,-540), y 3.0 down to 1.1 then 4.3. Beyond (-257,-540) ways 714072881 and 10583763 are `tunnel=yes layer -1` (Dow's Lake direction, off the P18 site).
- So **two portals**: NE/entry portal at (-60,-333) (rail y 3.1), SW/exit portal at (-114,-415) (rail y 3.0). Direction of travel across the garage is bearing about 33 degrees west of south (dx -54, dz -82 per 98 m). The axis is a straight line.

### What the real portal looks like (L)
- No photo or drawing found. Reasonable (L): a rectangular concrete portal, single track, about 6-7 m clear width x 5.5-6 m clear height (light rail / Coradia clearance), flat roof slab flush with the garage ground-floor facade, plain light-grey concrete, short angled wing walls following the cutting, fence on the wing tops. The passage is a long concrete box (98 m) with structure columns of the garage beside it. Interior: concrete, dim, with a few ceiling lights and the two rails on ballast.
- Garage facade above: light-grey metal panels (H, `ref/commons/ParkingGarage_Carleton_2019.jpg`), glass stair tower. The portal must be cut into the NE face at ground level; the garage mass above is solid, so the opening is a cut through the building footprint along 496131162 (width about 8 m with walls), with the rail floor at y 3.1 and the garage ground slab beside it at about y 7.

### Build hint (M)
Carve rail corridor (width 8-10 m) through the building footprint at y 3.1 -> 3.0 (`carveLine` along 496131162) and subtract a rectangular passage from the garage's collider and mesh along the same line, instead of drawing a portal-only plaque.

## 3. Fences by the train (H data; all exist in `data/campus.json`)
All are OSM `barrier=fence` (height 1.5 per data; `fence_type=metal` on the last). They flank the O-Train corridor (OSM railway area 771750328) at about 5-12 m from the track centre.

| id | Side | Extent (x,z) | Length |
|---|---|---|---|
| 130297614 | west of tracks | (-53,-289) -> (-44,-266) -> (-25,-208) -> (-10,-143) -> (-2,-60) -> (-2,-14) | ~272 m |
| 130297615 | east of tracks | (-26,-303) -> (-8,-245) -> (9,-186) -> (20,-115) -> (25,-58) -> (19,-13) | ~288 m |
| 130338047 | west, station to south | (-6,62) -> (-3,69) -> (-3,77) -> (-5,130) -> (-9,144) -> (-13,157) -> (-13,166) | ~100 m |
| 130297616 | west, south of 166 | (-13,166) -> (-13,198) -> (-9,242) -> (1,280) -> (9,305) -> (28,351) | ~182 m |
| 130338049 | east, station to south | (16,63) -> (14,81) -> (10,120) -> (6,136) -> (7,158) -> (11,221) -> (16,260) -> (28,307) -> (44,344) | ~278 m |
| 1529188283 | short cross fence (metal) | (48,233) -> (45,234) -> (16,245) -> (14,246) | ~34 m |

There is **no fence in the platform area** between z -13 and z 62 (stations leave gaps: the corridor edges are ungated platforms). Other fences in the file are not at the train: 531339607 (109,-60 closed), 532022703 (120,30)-(99,31), 797191487 and 1296484xxx (far east), 1341113145/6 and 702579988 (very long city fences, off campus), 584274914 (far).
Other barriers near the rail: `retaining_wall` 1334527847 (52,403)-(68,393) and 1528609021/1528610307-9 (south end, z 400-520).

**Why they vanished (M, checked)**: I replayed the `keepOut` clipping in `src/structures.js` `barrier()` against campus.json roads. It removes at most 2 m on 130338049 (road 1036402611) and 2 m on 1529188283, i.e. no meaningful clipping. So the data and clip logic are fine; check in the browser that the fence mesh (translucent `put('mesh')`) is not being hidden by the graded rail/embankment (`gradeRoad` raises the bed over the fence base at ground + 0.05) or by a material with opacity ~0. Fence also use the 1.5 m height vs `b.height || 1.8` in code; 1.5 is from the data.
Recommendation (M): fence 1.8 m black chain-link or vertical bar metal; sit on the cut walls at the underpass and at the P18 portal wings.

## Sources
- OSM data in `data/osm_raw.json` / `data/campus.json` (ids above).
- https://en.wikipedia.org/wiki/Carleton_station (station underpass history, tunnel stub; 2026 fetch)
- https://cuag.ca/visiting/ (P18 built over the O-train tracks; via search snippet)
- ROUND4-REFS.md section 2 (earlier depth/portal design advice).
