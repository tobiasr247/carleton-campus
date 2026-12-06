# Round 6 brief: real ground, real bridges, lamps off the road, more detail

The user (2026-12-06), condensed:
1. **The quad has the right shape but it's flat: no ups and downs, every corner level.**
2. **Bridges / pathways in the air are terrible**, except the Campus Ave bridge at the roundabout by P18 (really good:
   don't change it). **The bridge and tunnel system at the train station is still really bad.** "It should all be good."
3. **Lamp posts stand in the middle of the road**: assess and move them to the right spots.
4. **More detail**: "push ourselves and see what's possible" while keeping a decent frame rate. Don't over-engineer.

## What the orchestrator already did (read CLAUDE.md "Round 6")
- Terrain is now the **NRCan 1 m lidar DTM** on a **2 m grid** (was 4 m contour fill, which made the quad dead flat at
  y = 19.0). The quad now ranges ~14.9..20.2. Stairs re-checked: 8 buried tread samples (was 18), all canal-lock flight
  749036790. Roads with cross-slope > 5 %: 29 of 1906 segments.
- `terrain.finalize()` + `terrain.fineMask`: the ground mesh is 2 m only where the lidar has detail (~13 % of blocks).
- `ctx.surface.bridges[id] = {s, y}`: lidar first-surface (DSM) deck height every 2 m along each bridge way. Noisy:
  trees over footbridges read high (e.g. 279696690 19.7..31.3), and bridges built after 2020 aren't there at all
  (Rideau River Active Transportation Bridge 1119504204 reads 1.8..16.1 = river then bank). Fit robustly.
- `ctx.streetlights` = 591 City of Ottawa street lights [x,z,poleH,head,poleType,lightType] (public streets mostly;
  campus-owned lights are missing).
- Baseline: 143 draw calls, 1.20M triangles incl. the shadow pass (terrain mesh 263k).

## Team (definitions in .claude/agents/, evaluations in docs/team/ — your lessons are mandatory)
| Item | Owner | Acceptance test (measure it, report the numbers) |
|---|---|---|
| 2 Bridges + station system | campus-structures (A11), src/structures.js | Every bridge in the list below: deck within 0.5 m of a robust lidar fit (or a stated reason), visible girder/abutments, no deck buried in or floating over its approach (step at each end < 0.25 m), walked end to end in play mode. Station underpass + Nicol stairs walked in play mode. Campus Ave bridge (130298110, 304600802, 1331404969) and P18 unchanged. |
| 1 Quad | campus-core-landmarks (A6), src/landmarks/core.js | The quad keeps the lidar relief (report heightAt range over the lawn before/after your prepare); the library plaza, broad stair and paths sit on it with no buried or floating edges; core.js quad lamps never inside a path/road ribbon. |
| 3 Lamps | campus-props (A12), src/props.js | 0 lamps inside any road/path ribbon (count it). Use ctx.streetlights for public streets (pole height/head style), OSM lamps elsewhere, no duplicates within 6 m. |
| 4 Detail spike | campus-buildings (A2), src/buildings.js, src/style.js | Each technique: before/after screenshot + draw calls/triangles; keep only what stays < 300 calls and < 1.35M tris (incl. shadows). Report what you dropped. |

Bridges for A11: Rideau River Active Transportation Bridge 1119504204 (built ~2024: not in lidar, use photos/ends), canal
lock crossings 749036787/749036789/749036796, Bronson footways 679565659/679565664 (and their road decks
76421025/76421407), Riverside 76421151/76422282 + footways 679565653/1030831978, Rideau Canal Western Pathway 496131159,
small paths 279696690/753597146/511891270/511891272, Southam footbridge (feature `southam-entrance-footbridge`), the
O-Train rail bridge 43932582, and the station underpass system (planStation).

Reference photos: ref/commons/ (Wikimedia Commons, licences in credits.json) and ref/carleton/ (reference only, never
commit or use as textures). Never scrape Google Maps / Street View.

## Requests
