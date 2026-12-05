# Round 4 brief: grade, stairs, tunnels, kerbs (read this, CLAUDE.md, docs/AGENTS.md first)

The user walked the game and reported these problems (their words, condensed):
1. **Roads are not to grade.** Many are steeply sloped or tilted sideways ("falling over").
2. **All the stairs are bad. Restart them.** They sit on flat ground, lead nowhere, and are not embedded in a hill.
3. **Tunnels and underpasses are mostly bad.** Either the deck doesn't go over the top, or you can't walk under. Fences
   obstruct them, run below the road, and so on. Tunnels under the train tracks must have the track and deck go OVER
   them, with no dip into the opening.
4. **Richcraft has a tunnel under it, and it's missing.** The stairs and parkade around there are broken.
5. **Library quad:** there is a dip at the library end. In reality the quad steps UP to the library.
6. **Nideyinàn exterior** needs fixing (it is the big one). Health Sciences looks wrong (height or storeys?).
7. **Traffic signals, kerbs** on all roads and sidewalks. Sidewalks run into the middle of roads and don't work.
"Don't over-engineer. Take your time." Check photos of Carleton.

## What the orchestrator did before this wave
- **Roads are graded in prepare:** `terrain.gradeRoad(pts, width)` makes the cross-section level and smooths the long
  profile. It is applied to every vehicle road and footway that isn't a bridge, tunnel or steps. After prepare,
  `heightAt` along a road is level side to side.
- **`data/campus.json` points** add `signal` (8 intersection signals, highway=traffic_signals), `pedsignal` (17 signalled
  crossings) and `stop` (78 stop signs).
- `docs/ROUND4-REFS.md` (A10): photo-derived descriptions of each problem site, with coordinates. **Read the section
  for your area.**

## Rules (same as round 3, tightened from the scorecard)
- Edit only the files you own. To ask another owner for something, add a line under "## Requests".
- **At most 3 screenshots per agent.** Before each one, check the camera is not inside a building: a red banner means
  it is. Compute the camera from data (target point + outward offset); don't guess.
- **Required deliverable:** a before/after screenshot pair of your main fix, taken from the angle a player would see
  it, at eye level (y = 1.7). Name the files in your report.
- **Perf:** read `renderer.info` after your change, in the browser pane or a node estimate. The scene stays under 300
  draw calls and under 900k triangles (it is at about 697k now). Report your module's triangle delta.
- Append one line to docs/PROGRESS.md and tick your items in docs/FEEDBACK.md "## Round 4".

## Requests
- (A6 -> A11) A6 owns OSM steps way 282079591 (entrance at -262,416): the plaza there is now flush with the entrance landing (y 17.8), so do not build it. Ways 282079578 and 532780353 are not at the plaza edge; they stay with you. A6 built a broad stair (not an OSM way) along the plaza's quad edge, about (-233,408). Your macodrum-quad-ramp must top out at ~17.7-17.8.
- (A11 -> A3) ground.js: add 'area' (rail ballast ribbon) to cutKeys so ballast isn't draped on the underpass cut floor; plans now have S = cut width + 7.
