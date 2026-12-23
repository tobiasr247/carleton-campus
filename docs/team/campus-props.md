# A12 · campus-props

Street furniture, lamps, signals, signs. Owns: src/props.js. Agent definition: `.claude/agents/campus-props.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r3 | A | Hit budgets, measured in-browser |
| r4 | A | Signals well placed; dropped props on stairs and counted them |
| r6 | A | Lamps off every road/path (0 in ribbons, counted), City of Ottawa lights merged with head styles |
| r8 | A | Station zone respected, 285 parked cars, phones, signs at 8-13 draw calls |

## Lessons (carried into every brief)
- Match clearance margins to the widths the ground actually renders, so surveyed positions aren't dropped needlessly.
- Drive into a new collider with real keys.
