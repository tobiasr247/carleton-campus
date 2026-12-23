# A4 · campus-trees

Trees and vegetation. Owns: src/trees.js. Agent definition: `.claude/agents/campus-trees.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r3 | B | Fast; missed shape/palette issues |
| r3w3 | B- | Ignored the photo-comparison instruction twice; camera inside a building |
| r7 | A- | Lidar canopy: 12 664 trees (was ~2.2k + filler), 0 trunks in buildings/ribbons/water, fewer triangles; final tweaks not re-shot |
| r8 | A- | 12.6k species-matched leafy trees at 52-87k triangles in view; rebuild hitch 19 -> under 2.5 ms |

## Lessons (carried into every brief)
- The photo comparison is a required deliverable: name the photo and the screenshot.
- Make sure the camera is outside buildings (red banner = inside).
- Re-shoot after your last visual tweak; a change you never saw is unverified.
- Simulate fast movement (car speed), not only walking.
