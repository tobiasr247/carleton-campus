# Carleton Campus agent team

Orchestrator: Opus. Workers: Sonnet agents defined in `.claude/agents/`. After every run the orchestrator
checks each agent's work in a real browser, grades it, and adds lessons, which become part of that agent's
standing instructions (`python -I tools/make_team.py` regenerates the files from the table in that script).

To call an agent yourself: in Claude Code, ask e.g. *"use the campus-structures agent to …"*.

| ID | Agent | Role | Grade trend | Evaluation |
|---|---|---|---|---|
| A1 | `campus-player` | First-person player: movement, gravity, jumping, collision, the visible body | A- → A → A | [docs/team/campus-player.md](campus-player.md) |
| A2 | `campus-buildings` | Generic buildings and facades (window types, materials, terrain seating) | B → B+ → A- → A- → A- | [docs/team/campus-buildings.md](campus-buildings.md) |
| A3 | `campus-ground` | Terrain mesh, roads, paths, kerbs, water, area fills | B- → A- → A- → B+ → A | [docs/team/campus-ground.md](campus-ground.md) |
| A4 | `campus-trees` | Trees and vegetation | B → B- → A- → A- | [docs/team/campus-trees.md](campus-trees.md) |
| A5 | `campus-sky` | Lighting, sky, atmosphere | B → A- | [docs/team/campus-sky.md](campus-sky.md) |
| A6 | `campus-core-landmarks` | Dunton Tower, MacOdrum Library and the main quad | B → A- → A- → A- → B+ → A → A | [docs/team/campus-core-landmarks.md](campus-core-landmarks.md) |
| A7 | `campus-east-landmarks` | Nicol, Richcraft, Canal, Nideyinàn, Mackenzie, Minto | A- → B+ → A- → A → A- | [docs/team/campus-east-landmarks.md](campus-east-landmarks.md) |
| A8 | `campus-ui` | HUD, minimap, labels, compass | A → A | [docs/team/campus-ui.md](campus-ui.md) |
| A9 | `campus-reviewer` | Visual QA: compares the game with reference photos and files findings | A → A- → B+ | [docs/team/campus-reviewer.md](campus-reviewer.md) |
| A10 | `campus-researcher` | Accuracy and photo research; owns building overrides | A- → A → A | [docs/team/campus-researcher.md](campus-researcher.md) |
| A11 | `campus-structures` | Stairs, bridges, underpasses, rail portals, walls and fences | A- → B → B → A- → B+ → B+ → A- | [docs/team/campus-structures.md](campus-structures.md) |
| A12 | `campus-props` | Street furniture, lamps, signals, signs | A → A → A → A | [docs/team/campus-props.md](campus-props.md) |
| A13 | `campus-station` | O-Train station: platforms, shelters, entrances, artwork | A | [docs/team/campus-station.md](campus-station.md) |
| A14 | `campus-vehicles` | Driving physics, cameras, vehicle spawning | A | [docs/team/campus-vehicles.md](campus-vehicles.md) |
| A15 | `campus-vehicle-models` | Original vehicle models (no real brands) | A- → A | [docs/team/campus-vehicle-models.md](campus-vehicle-models.md) |
| A16 | `campus-transit` | Rideable buses and trains, stops, traffic | A → A | [docs/team/campus-transit.md](campus-transit.md) |

Older round-by-round notes and orchestrator lessons: [docs/AGENTS.md](../AGENTS.md).
