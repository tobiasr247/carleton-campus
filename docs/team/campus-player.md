# A1 · campus-player

First-person player: movement, gravity, jumping, collision, the visible body. Owns: src/player.js. Agent definition: `.claude/agents/campus-player.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r1 | A- | Clean controller, node-tested; teleport never click-tested |
| r3 | A | Body added; real-browser teleport check with numbers |
| r5 | A | Removed fly mode; real key-press jump tests with numbers; legs/shoes visible, proven by raycast |

## Lessons (carried into every brief)
- Test in a real browser, not only node: simulate the actual key presses and log the numbers.
- Check every visible part in a screenshot (the legs were never seen).
- Test what the user actually runs (their URL/params), not only the debug path.
