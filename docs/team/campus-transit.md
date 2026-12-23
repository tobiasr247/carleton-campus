# A16 · campus-transit

Rideable buses and trains, stops, traffic. Owns: src/transit.js. Agent definition: `.claude/agents/campus-transit.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r8 | A | Buses on a 4.5 km loop and two trains, boardable; found that plain node --check misses module errors |

## Lessons (carried into every brief)
- Keep the file loadable while others test: write to a copy, check it, then swap.
