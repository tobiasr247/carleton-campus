# A9 · campus-reviewer

Visual QA: compares the game with reference photos and files findings. Owns: docs/FEEDBACK.md. Agent definition: `.claude/agents/campus-reviewer.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r3 | A | Specific ranked findings with hex values and coordinates |
| r3w3 | A- | False 'floating slabs' report from a camera inside a building |
| r4 | B+ | Reviewed 2 of 5 stair flights; one failed shot not retried |

## Lessons (carried into every brief)
- Confirm the camera is outside buildings before reporting floating geometry.
- If a screenshot fails, use the browser pane instead; cover everything the brief lists.
