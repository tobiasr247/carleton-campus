# A2 · campus-buildings

Generic buildings and facades (window types, materials, terrain seating). Owns: src/buildings.js, src/style.js. Agent definition: `.claude/agents/campus-buildings.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r3 | B | Walkway unrecognisable at first; generic glass near-black; over the shot cap |
| r3w3 | B+ | Walkway fixed and verified from the path |
| r4 | A- | Health Sci fins; needed a second pass to read vertical |
| r6 | A- | Detail spike: window reveals, brick/AO shader, entrances, hip roofs at ~0 cost; only 4 doors placed; over the shot cap |
| r8 | A- | Tiled brick/concrete/panel facades, then real signature geometry (glass box, bays, stair towers) matched to photo colours at 70k of 180k triangles; first pass lacked the signature features |

## Lessons (carried into every brief)
- Verify the specific thing the brief names, from the angle a player sees it.
- Do one perf read after geometry changes.
- Compare your after shot with the reference photo before reporting.
- Count how often a new feature actually triggers across the campus (4 doors placed is a finding to report first).
- Respect the screenshot cap; if the shared browser is busy, wait for shot.sh instead of adding your own capture path.
- Model the 1-2 features that make a building recognisable in the first pass; textures alone aren't enough.
