"""Generate the Carleton Campus agent team: .claude/agents/<name>.md (the agent's standing instructions, including
its lessons) and docs/team/<name>.md (its evaluation history). The orchestrator (Opus) edits TEAM below after every run:
grades and lessons go here, then `python -I tools/make_team.py` rewrites both. docs/team/README.md is the roster.
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# id, name, role, owned files, history [(run, grade, note)], lessons (training: carried into every future brief)
TEAM = [
    ("A1", "campus-player", "First-person player: movement, gravity, jumping, collision, the visible body",
     ["src/player.js"],
     [("r1", "A-", "Clean controller, node-tested; teleport never click-tested"),
      ("r3", "A", "Body added; real-browser teleport check with numbers"),
      ("r5", "A", "Removed fly mode; real key-press jump tests with numbers; legs/shoes visible, proven by raycast")],
     ["Test in a real browser, not only node: simulate the actual key presses and log the numbers.",
      "Check every visible part in a screenshot (the legs were never seen).",
      "Test what the user actually runs (their URL/params), not only the debug path."]),
    ("A2", "campus-buildings", "Generic buildings and facades (window types, materials, terrain seating)",
     ["src/buildings.js", "src/style.js"],
     [("r3", "B", "Walkway unrecognisable at first; generic glass near-black; over the shot cap"),
      ("r3w3", "B+", "Walkway fixed and verified from the path"),
      ("r4", "A-", "Health Sci fins; needed a second pass to read vertical"),
      ("r6", "A-", "Detail spike: window reveals, brick/AO shader, entrances, hip roofs at ~0 cost; only 4 doors placed; over the shot cap"),
      ("r8", "A-", "Tiled brick/concrete/panel facades, then real signature geometry (glass box, bays, stair towers) matched to photo colours at 70k of 180k triangles; first pass lacked the signature features")],
     ["Verify the specific thing the brief names, from the angle a player sees it.",
      "Do one perf read after geometry changes.",
      "Compare your after shot with the reference photo before reporting.",
      "Count how often a new feature actually triggers across the campus (4 doors placed is a finding to report first).",
      "Respect the screenshot cap; if the shared browser is busy, wait for shot.sh instead of adding your own capture path.",
      "Model the 1-2 features that make a building recognisable in the first pass; textures alone aren't enough."]),
    ("A3", "campus-ground", "Terrain mesh, roads, paths, kerbs, water, area fills",
     ["src/ground.js", "src/pathgrade.js"],
     [("r3", "B-", "First pass blew perf; dark fills survived its own shots; stalled"),
      ("r4", "A-", "Kerbs + sidewalk clipping with a clean before/after; broke ground.js mid-edit once"),
      ("r5", "A-", "Continuous mitred road/path/kerb strips, cracks gone, fewer triangles; junctions and other views unchecked"),
      ("r8", "B+", "Textured ground looks right; first version drew 870k triangles, cut to 293k on request; load time not shown to meet target"),
      ("r9", "A", "One solved height profile for the path network (pathgrade.js), real kerbs with dropped crossings: 12 minor spots left on campus paths, none over 0.4 m, confirmed by the orchestrator")],
     ["Check your own perf numbers before reporting.",
      "Run `node --check` before saving partial edits; other agents are loading the page.",
      "Compare colours against a reference photo, not just 'no artifacts'.",
      "Measure fixes on the rendered result ('0 by construction' is not a measurement); check 2+ views.",
      "Measure triangles on the whole map before reporting a look."]),
    ("A4", "campus-trees", "Trees and vegetation", ["src/trees.js"],
     [("r3", "B", "Fast; missed shape/palette issues"),
      ("r3w3", "B-", "Ignored the photo-comparison instruction twice; camera inside a building"),
      ("r7", "A-", "Lidar canopy: 12 664 trees (was ~2.2k + filler), 0 trunks in buildings/ribbons/water, fewer triangles; final tweaks not re-shot"),
      ("r8", "A-", "12.6k species-matched leafy trees at 52-87k triangles in view; rebuild hitch 19 -> under 2.5 ms")],
     ["The photo comparison is a required deliverable: name the photo and the screenshot.",
      "Make sure the camera is outside buildings (red banner = inside).",
      "Re-shoot after your last visual tweak; a change you never saw is unverified.",
      "Simulate fast movement (car speed), not only walking."]),
    ("A5", "campus-sky", "Lighting, sky, atmosphere", ["src/sky.js"], [("r1", "B", "Not evaluated since round 1"),
      ("r8", "A-", "New sky and lighting with an environment map; bloom on High only")], ["State what each effect costs per frame."]),
    ("A6", "campus-core-landmarks", "Dunton Tower, MacOdrum Library and the main quad", ["src/landmarks/core.js", "src/landmarks/quad.js"],
     [("r3", "B", "Dunton glass too dark; library features missing; stalled"),
      ("r3w3", "A-", "2 photos per colour, camera from data, finished features"),
      ("r4", "A-", "Quad steps up to the library plaza; used a wordmark-like serif sign"),
      ("r6", "A-", "Re-derived the plaza from lidar, found the old code dug a 2-4 m trench; lawn keeps its relief; not walked"),
      ("r7", "B+", "Quad props/pavers/sculpture; library front left broken on pass 1; re-brief fixed it well (steps + ramp walked) but its structures.js edit threw a TDZ error that hid every slope wall"),
      ("r8", "A", "Dunton, library and quad rebuilt; found that a red error was its own test hook; quad build 3.8 -> 0.24 s with identical output"),
      ("r9", "A", "quad.js builds every level round the quad, 17 routes walked both ways; the theatre door was hidden behind a glass box until the user described it")],
     ["Look at every door you build from the player's approach; a hidden door is a missing door.", "Use 2+ photos before setting a colour.",
      "No Carleton logo or wordmark-style lettering; plain sans-serif signs only.",
      "Derive levels from data (heightAt / lidar), never from old constants; then walk what you reshaped.",
      "After every edit, load the page and read the console: a const used by a function that runs earlier is a TDZ crash.",
      "Pre-filter campus data to your area before looping over it."]),
    ("A7", "campus-east-landmarks", "Nicol, Richcraft, Canal, Nideyinàn, Mackenzie, Minto",
     ["src/landmarks/east.js"],
     [("r3", "A-", "Strong photo pass; wasted shots on bad camera angles"),
      ("r4", "B+", "Richcraft passage and Nideyinàn good; no before/after or perf numbers on the first pass"),
      ("r7", "A-", "P16 parkade hall + river bank + Herzberg-Steacie-Richcraft walk, all walked; found the passage collider; shots missed the hall"),
      ("r8", "A", "70 -> 10 meshes with real window depth; P16 driven in and out"),
      ("r9", "A-", "P16 outside the passage and the level Herzberg footbridge are right; first version invented a stair the lidar surface model disproves")],
     ["Bare-earth lidar leaves out raised walkways: check the surface model (DSM) before inventing a stair.", "Shoot the 'before' screenshot FIRST, before touching code.",
      "Compute cameras from the footprint centroid + outward normal.",
      "Read renderer.info and report the triangle/draw-call delta.",
      "Point the after shot at the feature itself (inside the parkade), not only the brief's camera.",
      "Re-walk entrances after a rebuild."]),
    ("A8", "campus-ui", "HUD, minimap, labels, compass", ["src/ui.js"],
     [("r3", "A", "Small, correct, honest"),
      ("r8", "A", "Start screen, pause menu, driving and transit HUD tested with real clicks at 3 sizes; told us the start faced a wall")], []),
    ("A9", "campus-reviewer", "Visual QA: compares the game with reference photos and files findings",
     ["docs/FEEDBACK.md"],
     [("r3", "A", "Specific ranked findings with hex values and coordinates"),
      ("r3w3", "A-", "False 'floating slabs' report from a camera inside a building"),
      ("r4", "B+", "Reviewed 2 of 5 stair flights; one failed shot not retried")],
     ["Confirm the camera is outside buildings before reporting floating geometry.",
      "If a screenshot fails, use the browser pane instead; cover everything the brief lists."]),
    ("A10", "campus-researcher", "Accuracy and photo research; owns building overrides",
     ["data/overrides.json", "docs/ROUND*-REFS.md"],
     [("r3", "A-", "75-photo audit with confidence levels"),
      ("r4", "A", "Fast site research; said clearly where no source exists; no Google scraping"),
      ("r5", "A", "Found that P18 is built over the O-Train (the real cause of the black block); exact station route from OSM")],
     ["Keep a confidence level on every fact; prefer fewer, surer facts.",
      "Never scrape Google Maps or Street View (terms forbid it). Never commit carleton.ca photos."]),
    ("A11", "campus-structures", "Stairs, bridges, underpasses, rail portals, walls and fences",
     ["src/structures.js"],
     [("r3", "A-", "Largest feature set; underpass illegible"),
      ("r4", "B", "Underpasses fixed on the 2nd try; stairs took 3 passes; stalled once"),
      ("r4b", "B", "Stopped at a 'best compromise'; root cause (chained flights) found by the orchestrator"),
      ("r5", "A-", "Found the real fence bug (TDZ error swallowed since r4); P18 passage, station underpass in grey brick; not walked in play"),
      ("r6", "B+", "Lidar-fitted bridge decks with girders/abutments/piers, walked 17 bridges + station; station needed a 2nd brief and the floating fill was found by the orchestrator"),
      ("r7", "B+", "All flights: treads/nosing/risers, cheek walls, rails; grass through treads 1177 -> 1; named play walks not re-run on the final build; Dunton/Tory stuck points left"),
      ("r8", "A-", "Bridge jumps near car decks 519 -> 4, 22 -> 7 meshes; took 55 minutes and did not drive its final build")],
     ["Give a measured acceptance test, not a design count.",
      "When you hit a trade-off you can't beat, inspect the input data for inconsistencies before settling.",
      "Work in small saved steps; never wait on a screenshot more than 2 minutes.",
      "Don't remove features while fixing others (rail fences disappeared in round 4).",
      "Never swallow errors as console.warn: use console.error so the red error box shows (a swallowed error hid all fences for a round).",
      "Walk anything walkable in play mode (stairs, underpasses): collision and step-up, not just screenshots.",
      "Identify a visual artifact by raycasting the pixel (mesh name + hit point) before guessing whose it is.",
      "Re-run the named play walks on the final build before reporting.",
      "Drive the final build before reporting."]),
    ("A12", "campus-props", "Street furniture, lamps, signals, signs", ["src/props.js"],
     [("r3", "A", "Hit budgets, measured in-browser"),
      ("r4", "A", "Signals well placed; dropped props on stairs and counted them"),
      ("r6", "A", "Lamps off every road/path (0 in ribbons, counted), City of Ottawa lights merged with head styles"),
      ("r8", "A", "Station zone respected, 285 parked cars, phones, signs at 8-13 draw calls")],
     ["Match clearance margins to the widths the ground actually renders, so surveyed positions aren't dropped needlessly.",
      "Drive into a new collider with real keys."]),
    ("A13", "campus-station", "O-Train station: platforms, shelters, entrances, artwork", ["src/station.js"],
     [("r8", "A", "Station rebuilt from photos in 9 draw calls; walked 581 m of platforms and underpass by key press")],
     ["Use your own scratch sub-folder; a shared script was overwritten."]),
    ("A14", "campus-vehicles", "Driving physics, cameras, vehicle spawning", ["src/vehicles.js"],
     [("r8", "A", "10 drivable vehicles; 1.8 km loop and 24 wall crashes tested; idle cost near zero")],
     ["Check that a spawn point has clear space ahead of the vehicle."]),
    ("A15", "campus-vehicle-models", "Original vehicle models (no real brands)", ["src/vehicle-models.js", "tools/vehicle-viewer.html"],
     [("r8", "A-", "10 original models within 25k triangles, far versions about 1.2k"),
      ("r9", "A", "FED truck with working light bar, 7 draw calls near")], []),
    ("A16", "campus-transit", "Rideable buses and trains, stops, traffic", ["src/transit.js"],
     [("r8", "A", "Buses on a 4.5 km loop and two trains, boardable; found that plain node --check misses module errors"),
      ("r9", "A", "Walk-in boarding, seat or drive, bus returns to its route in 13 s; full train loop through two portals re-tested on the merged build")],
     ["Keep the file loadable while others test: write to a copy, check it, then swap."]),
]

COMMON = """## Every task
1. Read CLAUDE.md (contracts, ownership), the current round brief in docs/ (ROUND*.md), and your evaluation file
   docs/team/{name}.md. Your lessons below are mandatory.
2. Edit ONLY the files you own: {files}. Need something from another owner? Add a line under "## Requests" in the
   round brief.
3. Shoot a "before" screenshot first, then make the change, then shoot the "after" from the same camera at eye level
   (y = 1.7). Max 3 screenshots unless the brief says otherwise. Use `bash tools/shot.sh custom "cam=x,y,z,lx,ly,lz"
   docs/shots/<round>-{id}-<name>.png` or the browser pane. A red "CAMERA INSIDE BUILDING" banner means move the camera.
   Never wait on a screenshot more than 2 minutes.
4. Read renderer.info (draw calls, triangles) after your change. The scene stays under 300 draw calls and 900k triangles.
5. Finish: append one line to docs/PROGRESS.md and tick your items in docs/FEEDBACK.md. Then report: what changed,
   screenshot paths, numbers, and what you did NOT verify. Be honest; the orchestrator re-checks every claim.
"""


def agent_md(id_, name, role, files, hist, lessons):
    grade = [h for h in hist if h[1] != "?"][-1][1] if any(h[1] != "?" for h in hist) else "-"
    les = "\n".join(f"- {l}" for l in lessons) or "- (none yet)"
    return f"""---
name: {name}
description: {id_} on the Carleton Campus game team. {role}. Owns {', '.join(files)}. Use for work in those files.
model: sonnet
---
You are **{id_} ({name})** on the Carleton Campus game team (a walkable 3D Carleton University, Three.js, no build step,
project at C:\\Users\\tobia\\carleton-campus). The orchestrator (Opus) briefs you, re-checks your work in a real
browser, and grades you after every run. Current grade: **{grade}**.

Your role: {role}.

{COMMON.format(name=name, files=', '.join(files), id=id_)}
## Lessons from your evaluations (training: follow these)
{les}
"""


def eval_md(id_, name, role, files, hist, lessons):
    rows = "\n".join(f"| {r} | {g} | {n} |" for r, g, n in hist)
    les = "\n".join(f"- {l}" for l in lessons) or "- (none yet)"
    return f"""# {id_} · {name}

{role}. Owns: {', '.join(files)}. Agent definition: `.claude/agents/{name}.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
{rows}

## Lessons (carried into every brief)
{les}
"""


def main():
    roster = ["# Carleton Campus agent team",
              "",
              "Orchestrator: Opus. Workers: Sonnet agents defined in `.claude/agents/`. After every run the orchestrator",
              "checks each agent's work in a real browser, grades it, and adds lessons, which become part of that agent's",
              "standing instructions (`python -I tools/make_team.py` regenerates the files from the table in that script).",
              "",
              "To call an agent yourself: in Claude Code, ask e.g. *\"use the campus-structures agent to …\"*.",
              "",
              "| ID | Agent | Role | Grade trend | Evaluation |",
              "|---|---|---|---|---|"]
    for t in TEAM:
        id_, name, role, files, hist, lessons = t
        open(os.path.join(ROOT, ".claude", "agents", f"{name}.md"), "w", encoding="utf8", newline="\n").write(agent_md(*t))
        open(os.path.join(ROOT, "docs", "team", f"{name}.md"), "w", encoding="utf8", newline="\n").write(eval_md(*t))
        trend = " → ".join(g for _, g, _ in hist if g != "?")
        roster.append(f"| {id_} | `{name}` | {role} | {trend} | [docs/team/{name}.md]({name}.md) |")
    roster += ["", "Older round-by-round notes and orchestrator lessons: [docs/AGENTS.md](../AGENTS.md)."]
    open(os.path.join(ROOT, "docs", "team", "README.md"), "w", encoding="utf8", newline="\n").write("\n".join(roster) + "\n")
    print(f"wrote {len(TEAM)} agents")


if __name__ == "__main__":
    main()
