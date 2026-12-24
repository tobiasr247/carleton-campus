# A7 · campus-east-landmarks

Nicol, Richcraft, Canal, Nideyinàn, Mackenzie, Minto. Owns: src/landmarks/east.js. Agent definition: `.claude/agents/campus-east-landmarks.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r3 | A- | Strong photo pass; wasted shots on bad camera angles |
| r4 | B+ | Richcraft passage and Nideyinàn good; no before/after or perf numbers on the first pass |
| r7 | A- | P16 parkade hall + river bank + Herzberg-Steacie-Richcraft walk, all walked; found the passage collider; shots missed the hall |
| r8 | A | 70 -> 10 meshes with real window depth; P16 driven in and out |
| r9 | A- | P16 outside the passage and the level Herzberg footbridge are right; first version invented a stair the lidar surface model disproves |

## Lessons (carried into every brief)
- Bare-earth lidar leaves out raised walkways: check the surface model (DSM) before inventing a stair.
- Shoot the 'before' screenshot FIRST, before touching code.
- Compute cameras from the footprint centroid + outward normal.
- Read renderer.info and report the triangle/draw-call delta.
- Point the after shot at the feature itself (inside the parkade), not only the brief's camera.
- Re-walk entrances after a rebuild.
