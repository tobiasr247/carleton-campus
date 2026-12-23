# A11 · campus-structures

Stairs, bridges, underpasses, rail portals, walls and fences. Owns: src/structures.js. Agent definition: `.claude/agents/campus-structures.md` (Sonnet, managed by Opus).

## Evaluation history
| Run | Grade | Notes |
|---|---|---|
| r3 | A- | Largest feature set; underpass illegible |
| r4 | B | Underpasses fixed on the 2nd try; stairs took 3 passes; stalled once |
| r4b | B | Stopped at a 'best compromise'; root cause (chained flights) found by the orchestrator |
| r5 | A- | Found the real fence bug (TDZ error swallowed since r4); P18 passage, station underpass in grey brick; not walked in play |
| r6 | B+ | Lidar-fitted bridge decks with girders/abutments/piers, walked 17 bridges + station; station needed a 2nd brief and the floating fill was found by the orchestrator |
| r7 | B+ | All flights: treads/nosing/risers, cheek walls, rails; grass through treads 1177 -> 1; named play walks not re-run on the final build; Dunton/Tory stuck points left |
| r8 | A- | Bridge jumps near car decks 519 -> 4, 22 -> 7 meshes; took 55 minutes and did not drive its final build |

## Lessons (carried into every brief)
- Give a measured acceptance test, not a design count.
- When you hit a trade-off you can't beat, inspect the input data for inconsistencies before settling.
- Work in small saved steps; never wait on a screenshot more than 2 minutes.
- Don't remove features while fixing others (rail fences disappeared in round 4).
- Never swallow errors as console.warn: use console.error so the red error box shows (a swallowed error hid all fences for a round).
- Walk anything walkable in play mode (stairs, underpasses): collision and step-up, not just screenshots.
- Identify a visual artifact by raycasting the pixel (mesh name + hit point) before guessing whose it is.
- Re-run the named play walks on the final build before reporting.
- Drive the final build before reporting.
