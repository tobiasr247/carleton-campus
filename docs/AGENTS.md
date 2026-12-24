# Agent scorecard (orchestrator: Opus; workers: Sonnet)

Evaluated after round 3 waves 1-3 against: the A9 photo review (docs/FEEDBACK.md Round 3), the orchestrator's
own real-browser checks (fps/draw calls/triangles, console errors), whether claims in reports held up, and
whether briefs/budgets were followed. Each agent's "Next brief must include" is appended to its next task.

| Agent | Area | Grade | What went well | What went wrong | Next brief must include |
|---|---|---|---|---|---|
| A1 | player | A- | Clean terrain/floor/absolute-y contract, unit-tested logic with a node script, honest about untested play | Teleport onto hills never click-tested | One real-browser check of each feature (walk/teleport), not only node tests |
| A2 | buildings | B | Terrain seating, plinths, colonnade, walkway made passable | Walkway still unrecognisable to reviewer; generic glass near-black; brick too large; took 4 shots when cap was 3 | Verify the specific thing the brief names from the angle a player sees it; respect shot cap |
| A3 | ground | B- | Big conversion done (terrain mesh, water levels, draped decals), hit triangle target when asked | First pass blew perf (507k for ground alone), dark-olive fills and cold paths survived its own screenshots, stalled waiting on a hung screenshot | Check perf numbers itself before reporting; compare colours against a reference photo, not just "no artifacts"; never wait on a screenshot > 2 min |
| A4 | trees | B | Fast, measured trees-in-water with a browser check | Tree shape/palette issues it didn't notice; stalled on a hung screenshot; skipped PROGRESS line | Compare against a photo (Carleton_Quad_2020) before reporting; do the admin steps |
| A6 | Dunton/library | B | Library entrance grading + floors, honest open issues | Photo pass made Dunton glass near-black (reviewer disagrees), library entrance canopy/sign still missing; stalled | Use 2+ photos before setting a colour; finish the named photo features |
| A7 | east landmarks | A- | Strong photo pass, per-building specs, entrance logic, fixed Richcraft/Canal fast, flagged what wasn't its file | 3 of ~14 screenshots wasted on bad camera angles | Compute camera from footprint centroid + outward normal (don't guess) |
| A8 | UI | A | Small, correct, honest about untested teleport | — | — |
| A9 | visual QA | A | Specific, ranked, actionable findings with hex values and coordinates | Two walkway shots missed the target | Same camera rule as A7 |
| A10 | accuracy/data | A- | Thorough photo audit (75 photos), confidence levels on every feature, refused to guess heights | Most feature positions low-confidence | Keep confidence field; prefer fewer, surer features |
| A11 | structures | A- | Largest feature set, data-driven, cut triangles 158k→48k, documented contract for A3 | Underpass not legible + floating slabs over residence quad slipped through its own checks; never got a stair screenshot | Verify every new kind with one screenshot at eye level; scan for geometry > terrain+8 m |
| A12 | props | A | Hit budgets twice, measured triangle counts in-browser | Lamps only checked from afar | Close-up check of the hero prop |

## Orchestrator lessons (Opus)
- **Root cause of the stalls was mine:** 10 agents ran headless Chrome at once with no timeout → 33 hung
  renderers, 3 agents stalled 10+ min. Fixed: tools/shot.sh now serialises shots with a lock and kills Chrome
  after 120 s. Rule: ≤ 2 screenshots per agent per wave from now on.
- Set perf budgets per module up front (not just a scene total) — A3/A12/A11 each overshot until measured.
- Ask reviewers (A9) for camera positions computed from data; the reviewer + owner loop is what catches issues.

## Wave 3 evaluation (orchestrator, after real-browser integration check)
Integration: 83 draw calls, ~697k triangles, 60 fps, 0 console errors; walkway reads with a walk-through gap; body visible
when looking down; player stands at exactly ground + 1.7 m on the library hill.

| Agent | Wave 3 grade | Followed last brief? | Notes / next brief must include |
|---|---|---|---|
| A1 | A | Yes — real-browser teleport check with numbers | Legs never seen on screen (torso hides them at -75°). Next: check every visible part in a screenshot |
| A2 | B+ (up from B) | Yes — walkway shot from the path, 1 shot | Brick only partial; changes beyond the walkway untested, no perf check. Next: one perf read after geometry changes |
| A4 | B- (down from B) | **No** — brief said compare with Carleton_Quad_2020; it didn't, and its last shot was inside a building | Next: check the camera is outside footprints (main.js now shows a red banner); do the photo comparison before reporting |
| A6 | A- (up from B) | Yes — 2 photos before colours, camera from centroid + normal | Finished canopy/sign/steps. Asked the orchestrator to verify the cladding colour: correct escalation |
| A9 | A- (down from A) | — | The "floating slabs over the residence quad" finding was a camera inside Teraanga Commons (back-face-culled walls show only parapets). Next: confirm the camera is outside buildings before reporting floating geometry |
| A11 | A | — | Its scan correctly showed the slabs weren't from structures.js |

### Orchestrator lessons (wave 3)
- A false bug report cost an investigation: the reviewer and A4 both put cameras inside a footprint. Fix in tooling, not
  in briefs alone: main.js now warns (console + red banner) when a `?cam=` position is inside a building.
- Agents that were given one concrete, checkable instruction (A1, A6) followed it; A4's photo-comparison item was
  ignored twice. Next time make it a required deliverable (a named screenshot pair), not advice.

## Round 4 evaluation (user walk-through fixes; orchestrator checked every result in the browser)
Integration so far: 76 draw calls, ~710k triangles, no console errors.

| Agent | Round 4 grade | Followed last brief? | Notes / next brief must include |
|---|---|---|---|
| A2 | A- (up from B+) | Yes: perf read reported, cameras from A9's position, used 1 of 2 shots | Health Sci needed a second pass (first read as ribbons). Next: compare the after shot to the photo yourself before reporting |
| A3 | A- (up from B-) | Yes: before/after pair via a `?nokerb` switch, per-mesh triangle table | Broke ground.js mid-edit (redeclared `bridges`) while 5 agents were screenshotting. Next: run `node --check` before saving partial edits |
| A6 | A- | Yes: 2 photos, before/after pair, logged a Request to A11 for shared stairs | Used a serif "CARLETON UNIVERSITY" sign resembling the wordmark (orchestrator replaced it with plain sans). Next: no Carleton logo or wordmark lettering, ever |
| A7 | B+ (down from A-) | Partly: cameras good; **no before/after pair and no perf numbers in the first pass**, delivered on the second | Passage first had grass, a navy road and a black soffit inside. Next: shoot "before" first, every time |
| A9 | B+ (down from A-) | Partly: cameras outside buildings, specific findings; reviewed 2 of 5 stair flights | One shot timed out and was not retried. Next: if a shot fails, use the browser pane instead |
| A10 | A | Yes: confidence on every fact, said clearly where no source exists, no Google scraping | — |
| A11 | B (down from A) | Partly: underpasses fixed well on the second try | Stalled once (10 min). Stairs took 3 passes: the "lift 0.4 m" patch hid the root cause (carve to exact pitch). Next: give a measured acceptance test, not a design count ("46 flights rebuilt") |
| A12 | A | Yes: close-up of the hero prop, budget met, counted dropped props | — |

### Orchestrator lessons (round 4)
- Asking for a **before/after pair** worked whenever the agent shot "before" first; two agents overwrote code before shooting. Phrase it as step 1 of the task.
- My own eye-level spot checks caught the two worst problems (underpass V-trough, buried stairs) that the owners' reports called "done". Keep doing a personal check of every user-named item before shipping.
- Measured acceptance tests (cross-slope % for roads, buried-tread count for stairs) beat screenshots for "is it fixed everywhere".

### Round 4b (stairs follow-up)
- A11 cut buried tread samples 41 -> 39 and fixed most floating aprons (30 -> 6 over 0.2 m), but stopped at a "best
  compromise" without finding the cause. The orchestrator found it: chained OSM flights were planned independently, so
  touching ends disagreed by up to 1.8 m (Tory cluster). Fix: `reconcileFlights` (touching ends share one height) +
  a lateral-only `terrain.lowerBelow` pass. Result: 18 buried samples (11 on one small canal-lock flight), aprons mild.
- Lesson: when an agent reports a trade-off it can't beat, look at the data before accepting it; the trade-off was a
  symptom of inconsistent input, not of the grid.

## Round 5 (2026-12-05): persistent team
The team now lives in `.claude/agents/` (definitions with lessons) and `docs/team/` (evaluations, roster in README.md),
generated by `tools/make_team.py`. Round 5 grades: A1 A, A3 A-, A10 A, A11 A-.
Orchestrator lessons: (1) my integration checks only looked at console *errors*; a module wrapper downgraded a crash
to a warning and hid every fence for a whole round. Count warnings too. (2) The user's "flying" bug was a debug mode
they found; debug modes that change gameplay don't belong in a shipped game.

## Round 6 (2026-12-06): lidar ground, bridges, lamps, detail spike
Grades: A2 A- (detail at ~0 cost; few doors placed; over shot cap) · A6 A- (lidar-derived plaza, trench removed; not walked) · A11 B+ (bridges fitted to lidar and walked; station needed a re-brief; misattributed the floating fill) · A12 A (0 lamps in ribbons, City lights merged).
Orchestrator lessons: give agents the data first (lidar, surveyed lights) — most "looks wrong" issues were wrong inputs; raycast an artifact to find its owner before re-briefing.

### Round 6b (orchestrator only)
Locks, AT bridge and rail bridge fixed by the orchestrator. Lessons: (1) a "stuck" walker can be a transient frame stall; check
colliders before fixing anything; (2) walk *past* a bridge end: the rail deck was fine at its own ends but dove into a lidar
hole at the abutment, which only showed as a 12 % rail grade; (3) an embankment fill must be checked against paths passing
under the bridge end (the first fill raised the river pathway 4 m).

## Round 7 (2026-12-10): fidelity pass
Grades: A4 A- · A6 B+ · A7 A- · A11 B+ (details in docs/team/). Orchestrator lessons: (1) data first again: the lidar canopy
turned "add more trees" into a measured 11.5k-crown layer; (2) an agent editing a file it doesn't own introduced a TDZ crash
that hid all slope walls — always read the console after integrating, warnings and errors both; (3) the browser pane runs no
rAF while covered: use `?tick` for automated walks; (4) a "stuck" walk can be the route, not the geometry — derive the
stair axis from its floor ring before calling it broken.

## Round 8 (2026-12-23): Campus Drive (driving, transit, station, semi-realistic look)
Grades: A2 A- · A3 B+ · A4 A- · A5 A- · A6 A · A7 A · A8 A · A11 A- · A12 A · A13 A · A14 A · A15 A- · A16 A (details in docs/team/).
Orchestrator lessons: (1) the 1-2 s freezes were my own dynamic-resolution code: resizing the canvas is slow, so choose the
resolution behind the loading screen; (2) measure frame time only when no agent uses the GPU, and take the best of many runs;
(3) draw order was free speed: ground last cut 30 -> 22 ms; (4) 40 % of load time was point-in-polygon without a bounding box;
(5) plain `node --check` misses errors in ES modules: use tools/check.sh; (6) average fps hides freezes: log every frame over 60 ms.

## Round 9 (2026-12-24): levels, smooth paths and kerbs, P16, usable buses, train loop, FED truck
Grades: A3 A · A6 A · A7 A- · A15 A · A16 A (details in docs/team/).
Orchestrator lessons: (1) the user's memory of the place beats inferred geometry: ask how a walk goes, then check it against the
lidar surface model; (2) building height is measured from the lowest ground under it, so a roof needs roof minus base, not roof
minus plaza (an agent's 13.2 m was really 15.7 m); (3) keep the merged-build walks as a script (tools/walk.js) and rerun them.
