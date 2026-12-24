# A3 · campus-ground

Terrain mesh, roads, paths, kerbs, water, area fills. Owns: src/ground.js, src/pathgrade.js. Agent definition: `.claude/agents/campus-ground.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r3 | B- | First pass blew perf; dark fills survived its own shots; stalled |
| r4 | A- | Kerbs + sidewalk clipping with a clean before/after; broke ground.js mid-edit once |
| r5 | A- | Continuous mitred road/path/kerb strips, cracks gone, fewer triangles; junctions and other views unchecked |
| r8 | B+ | Textured ground looks right; first version drew 870k triangles, cut to 293k on request; load time not shown to meet target |
| r9 | A | One solved height profile for the path network (pathgrade.js), real kerbs with dropped crossings: 12 minor spots left on campus paths, none over 0.4 m, confirmed by the orchestrator |

## Lessons (carried into every brief)
- Check your own perf numbers before reporting.
- Run `node --check` before saving partial edits; other agents are loading the page.
- Compare colours against a reference photo, not just 'no artifacts'.
- Measure fixes on the rendered result ('0 by construction' is not a measurement); check 2+ views.
- Measure triangles on the whole map before reporting a look.
