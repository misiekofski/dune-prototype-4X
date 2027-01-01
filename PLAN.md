# Dune Prototype: "The Jihad Begins"

A turn-based 4X strategy game set in the Butlerian Jihad. It is a private, non-commercial fan prototype.

Current version: **0.14.1** (see `CHANGELOG.md`, also shown in-game from the version button).

## 0. Decisions

| Topic | Decision | Consequence |
|---|---|---|
| Goal | Private fan prototype | Dune names are allowed. The game is never monetized or listed publicly. |
| Genre | Turn-based 4X / grand strategy | No real-time netcode. Simulation is deterministic and testable. |
| Players | Single-player vs AI | No game server. The AI runs in the browser. |
| Stack | TypeScript, Three.js, Vite, npm workspaces | One language for simulation, AI and client. Phaser (2D) was replaced by Three.js in 0.12.0. |
| Saves | Browser only (localStorage) | No backend and no database. |
| Hosting | GitHub Pages on every push to `main`; optional VPS (Docker + Caddy) when its secrets are set | Static files only. |
| AI | Scripted AI, no LLM | No API cost. Works offline. |
| Scope | Short campaign (~20–40 turns, 10–20 min), 30 systems, 6 chapters | Replay value comes from difficulty, Legacy unlocks and heroes. |
| Versioning | SemVer in the root `package.json`, notes in `CHANGELOG.md`, git tag per release | The client shows the version and the notes. |

**If the goal changes to public or commercial**, rename every Dune term into an original setting first. The `packages/content` data holds all names, so this is a data change, not a code change.

## 1. Game design

### 1.1 Scenario
The game starts just after Earth is destroyed. Serena Butler's call for a crusade turns the League of Nobles' war into a holy war.

- **League of Nobles** (player): Salusa Secundus is the capital.
- **Synchronized Worlds** (AI, Omnius): Corrin is the primary.
- **Unallied worlds** (neutral): conquered by force.

**Win:** capture Corrin. **Lose:** Salusa Secundus falls.

### 1.2 What the game has now
- **Map:** 30 systems from a seed, named key worlds, both sides start with 6 worlds on their own side.
- **Campaign:** 6 chapters with objectives and rewards, machine aggression rising per chapter, a story card per chapter.
- **Heroes:** Serena, Xavier, Vorian, Norma, and Iblis (unlocked through Legacy). Each has a homeworld, a starting bonus and quotes.
- **Economy:** production with fleet upkeep, three world upgrades (Industrial Complex, Shield Fortress, Orbital Shipyard), garrisons that regrow.
- **Research:** 9 techs in 3 branches (Holtzman, Industry, Faith); each tech raises the cost of the next. Unlocks the Siege Monitor and the Zealot Ram.
- **Zeal:** a 0–100 meter in four bands with production and damage effects; it always drifts back toward 50.
- **Story dilemmas:** 12 decisions, one about every 3 turns, with a reroll perk.
- **Combat:** auto-resolved, 3 rounds, Holtzman shields reduce machine damage. Fleets meeting head-on in a lane fight there.
- **Battle playback:** League battles replay round by round on the map, with a battle report in the panel. It can be skipped or set to quick.
- **Fog of war:** the League sees its worlds, its fleets and one lane beyond. The Pathfinder Skiff scout sees 2 lanes. Explored worlds keep their last known owner; unexplored worlds and lanes are hidden. Omnius is not fogged.
- **Titans:** Barbarossa, Juno and Agamemnon arrive as boss fleets in chapters 3–5, each with an ability; killing one pays out.
- **Opponent (`packages/ai`):** builds at the yard nearest its staging world, defends threatened worlds, strikes by target value and odds, gathers fleets before striking, makes a last stand at Corrin. Its attack routes are shown one turn ahead.
- **Difficulty:** 5 levels (Recruit to Jihad), each unlocked by winning the one before. Higher levels give the machines more income, attack and starting fleets.
- **Meta progression (kept across campaigns):** Legacy points and 8 perks, 17 achievements, a 23-entry codex.
- **Advisor:** the hero gives one next-step tip and warns about threats. `battleOdds` (Monte Carlo over the real combat code) shows win chances.
- **Presentation:** procedural art drawn in code (shader planets, ship models, Titan warframes), a vignette, particle effects, synthesized sound, icon-first panels with tooltips.

### 1.3 Original design ideas: status
| Idea | Status |
|---|---|
| Zeal vs stability | Done (simplified: no defections, no atomics permission) |
| Omnius update cycle (update ships sync machine worlds) | Not started |
| Machine adaptation to League tactics | Done in a simple form: Omnius counters the League's most used battle tactic |
| Atomics and the Great Purge | Not started |
| Holtzman shield + lasgun explosion | Not started |
| Foldspace | Done as a tech (+1 lane per turn), no long jumps |
| Unallied diplomacy (recruit, bribe) | Not started; unallied worlds are conquered |
| Resources beyond production (Solari, manpower, spice, compute) | Not planned; a single production resource keeps the game fast |
| Erasmus and Seurat as event characters | Only in story text |

## 2. Architecture

### 2.1 Repository layout (npm workspaces)
```
packages/
  sim/       pure TS game rules. No DOM, no rendering, no Date.now, no Math.random.
  ai/        Omnius AI. Reads state, returns commands. Depends on sim only.
  content/   data: units, techs, chapters, events, heroes, Titans, perks, codex, texts.
apps/
  client/    Vite + Three.js (3D galaxy map, battle playback) + DOM panels.
deploy/      Docker Compose + Caddyfile for the optional VPS.
```

### 2.2 Simulation core (`packages/sim`)
- `GameState` is one plain JSON-serializable object with its own RNG state, `turn` and `version` (now 9; older saves are dropped).
- API: `validate`, `applyCommand`, `resolveTurn` (pure, deterministic), plus helpers such as `battleOdds`, `visibleSystems` and `fleetSpeed`.
- `TurnReport` carries structured data for the client: moves, battles, battle logs per round, captures, Titans spawned and slain.
- Same seed + same commands always give the same game (golden replay hash test).

### 2.3 Client (`apps/client`)
- **Three.js** map in `three/`: `map3d.ts` (scene, orbit camera, worlds, lanes, fog shader, fleets, input, orders, turn animation), `battle3d.ts` (battle playback), `ships3d.ts` (procedural ship meshes), `materials3d.ts`. `art.ts` draws canvas textures and the ship icons used in the panels.
- **DOM panels:** `panel.ts`, `actioncard.ts`, `intro.ts` (story, hero choice, decisions, Titan cards), `meta.ts` (Legacy, codex, achievements, release notes).
- `store.ts` holds `GameState` + UI state, filters each turn report through the fog, and auto-saves to `localStorage` (`jihad.autosave`). Meta progress is stored separately (`jihad.meta`).

### 2.4 Testing
- Vitest: 49 tests on sim rules (combat, fog, Titans, research, lanes, zeal, upkeep), the AI and campaign balance (a careful bot over 10 seeds per difficulty).
- Golden replay test: a fixed seed + commands must produce a fixed state hash.
- Manual QA tooling: headless Chrome driven over the DevTools protocol, playing full games through the real UI and taking screenshots. It is heavy: run one game at a time.

## 3. Deployment
- CI (`.github/workflows/ci.yml`) on push to `main`: typecheck, tests, build, deploy to GitHub Pages. An rsync step to a VPS runs only when `VPS_HOST` and its secrets are set.
- Release: bump `version` in `package.json`, add a section to `CHANGELOG.md`, commit, tag `vX.Y.Z`, push.

## 4. Progress

| Version | Date | Highlights |
|---|---|---|
| 0.1–0.3 | 2026-12-28 | Scaffold, sim core, playable map, economy, campaign, heroes, events, achievements, codex, AI tuning |
| 0.4.0 | 2026-12-30 | Research tree, Legacy perks, difficulty ladder, smarter Omnius, leaner icon UI |
| 0.4.1 | 2026-12-30 | Head-on lane battles |
| 0.4.2 | 2026-12-30 | QA fixes: upkeep, rising tech costs, Zeal drift, fairer maps, click reliability |
| 0.5.0 | 2026-12-31 | Shader planets, battle/capture effects, meteors, versioning and in-game release notes |
| 0.6.0 | 2026-12-31 | Fog of war, Pathfinder Skiff |
| 0.7.0 | 2026-12-31 | Battle playback and battle report |
| 0.8.0 | 2026-12-31 | Titans: Barbarossa, Juno, Agamemnon |
| 0.8.1 | 2026-12-31 | Fog hides unexplored worlds and lanes |
| 0.8.2 | 2026-12-31 | Final-chapter stalemate fixed (Omnius counterattack), difficulty and Norma rebalanced, faster playback |
| 0.9.0 | 2026-12-31 | 3D map preview (Three.js) behind a 2D/3D switch; split bundles |
| 0.10.0 | 2026-12-31 | Battle tactics with counters; Omnius adapts to the League's favourite tactic |
| 0.11.0 | 2026-12-31 | 3D map phase 2: 3D battle playback, drag-to-order |
| 0.12.0 | 2026-12-31 | 3D is the only map; Phaser removed (bundle 1.6 MB → 750 kB) |
| 0.13.0 | 2026-12-31 | Battle spectacle: GPU particles, explosions with debris and lights, hex shields, new battle HUD |
| 0.14.0 | 2027-01-01 | Detailed textured 3D ship models: lathed hulls, turrets, engines with exhaust, procedural hull plating |
| 0.14.1 | 2027-01-01 | Fleet routes no longer show through unexplored space |

## 5. Next

### 5.1 Fix first
1. **Re-measure the difficulty ladder.** The last measurement (0.8.2: the test bot won 13, 5, 2 and 1 games in 20 on Veteran, Commander, Primero and Jihad) predates battle tactics and counters (0.10.0), which changed combat. `campaign.test.ts` only checks that Recruit usually wins and the top is harder, not the per-level counts.
2. **Full QA run** of several games through the real UI, one game at a time (the last run was stopped for low memory). The map and battles were rebuilt in 3D since (0.9–0.14), so check drag-to-order, battle playback, fog and saves.

Done since the last revision: the late-game stalemate (0.8.2, Omnius counterattacks in the final chapter when it outnumbers the League two to one), the ladder re-measure after fog and Titans plus the Norma rebalance (0.8.2), and routes drawn through unexplored space (0.14.1).

### 5.2 Gameplay
- **Omnius update cycle + fog for Omnius:** machine worlds only know what the last update ship told them. Killing update ships blinds them. Gives fog meaning for both sides.
- **Machine adaptation:** each League tactic (shield fleets, rams, sieges) raises a machine counter-bonus that spreads with update ships.
- **Lasgun + shield explosion:** a risky lasgun tech that can wipe both fleets in a battle.
- **Fleet orders:** stance (attack / hold / retreat below X% odds) and fleet splitting (fleets can only merge today).
- **Two-step conquest:** win the orbit, then besiege for 1–3 turns with a progress ring; the defender can send relief.
- **Atomics:** wipe a machine world at a Zeal and reputation cost.

### 5.3 Presentation
- Music (ambient track per chapter), lane particles in the owner's colour, smoke on damaged fleets on the map (battles already have it).
- Hero portraits on the advisor and story cards.

### 5.4 Technical
- Save export/import as a file, validated before loading, with version migrations instead of dropping old saves.
- Move the AI to a Web Worker if turns start to stall.
- The client bundle is about 800 kB (mostly Three.js); split it further only if load time matters.

## 6. Open questions
- **Hosting is public.** The game runs on a public GitHub Pages URL, while the original decision was private hosting behind basic auth because of the Dune IP. Either accept that, make the repository and Pages private, or deploy only to the VPS with basic auth.
- Can the player also play the machine side? The sim supports it, but the AI would need a League side.
