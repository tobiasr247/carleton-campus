# A6 · campus-core-landmarks

Dunton Tower, MacOdrum Library and the main quad. Owns: src/landmarks/core.js, src/landmarks/quad.js. Agent definition: `.claude/agents/campus-core-landmarks.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r3 | B | Dunton glass too dark; library features missing; stalled |
| r3w3 | A- | 2 photos per colour, camera from data, finished features |
| r4 | A- | Quad steps up to the library plaza; used a wordmark-like serif sign |
| r6 | A- | Re-derived the plaza from lidar, found the old code dug a 2-4 m trench; lawn keeps its relief; not walked |
| r7 | B+ | Quad props/pavers/sculpture; library front left broken on pass 1; re-brief fixed it well (steps + ramp walked) but its structures.js edit threw a TDZ error that hid every slope wall |
| r8 | A | Dunton, library and quad rebuilt; found that a red error was its own test hook; quad build 3.8 -> 0.24 s with identical output |
| r9 | A | quad.js builds every level round the quad, 17 routes walked both ways; the theatre door was hidden behind a glass box until the user described it |

## Lessons (carried into every brief)
- Look at every door you build from the player's approach; a hidden door is a missing door.
- Use 2+ photos before setting a colour.
- No Carleton logo or wordmark-style lettering; plain sans-serif signs only.
- Derive levels from data (heightAt / lidar), never from old constants; then walk what you reshaped.
- After every edit, load the page and read the console: a const used by a function that runs earlier is a TDZ crash.
- Pre-filter campus data to your area before looping over it.
