# Round 5 brief: walk on the ground, tunnels, continuous roads

The user played the game (2026-12-05). Condensed in their words:
1. **"All I can do is go up. I press space and just go up — I'm flying. My body's gone."** They want to run along the
   ground, jump and sprint, with gravity. **Remove flying.** (Cause: the `?fly` debug mode, which hides the body and
   makes Space climb. It must not exist any more.)
2. **The tunnel underneath P18 is horrible: "just a black block". Make it a tunnel.**
3. **Bring back the fences by the train** (they were removed in round 4).
4. **The underpass closest to the train station:** the path runs from the station PARALLEL to the tracks, sloping
   down, then turns LEFT and goes under. It doesn't go straight under. It is lined with a **grey brick wall**. There is
   also an **entrance in front of Nicol** going down into it with **stairs**; that's missing.
5. **Roads and sidewalks are made of tilted squares with cracks between them.** Make each one consistent and
   continuous, using triangles at the corners and turns.

What the user liked (don't break it): the stairs are much better, the bridge by the roundabout is really good, the
elevation looks amazing, and the buildings look really good. "Don't over-engineer. Take your time."

## Team
The agents are defined in `.claude/agents/` and evaluated in `docs/team/`. Read your evaluation file: its lessons are
mandatory. Rules are in your agent definition ("Every task").

| Item | Owner |
|---|---|
| 1 | campus-player (A1) |
| 2, 3, 4 | campus-structures (A11), with research from campus-researcher (A10) in docs/ROUND5-REFS.md |
| 5 | campus-ground (A3) |

## Requests
