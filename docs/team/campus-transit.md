# A16 · campus-transit

Rideable buses and trains, stops, traffic. Owns: src/transit.js. Agent definition: `.claude/agents/campus-transit.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r8 | A | Buses on a 4.5 km loop and two trains, boardable; found that plain node --check misses module errors |
| r9 | A | Walk-in boarding, seat or drive, bus returns to its route in 13 s; full train loop through two portals re-tested on the merged build |

## Lessons (carried into every brief)
- Keep the file loadable while others test: write to a copy, check it, then swap.
