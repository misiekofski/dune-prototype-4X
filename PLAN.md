# Dune Prototype: "The Jihad Begins"

A turn-based 4X strategy game set in the Butlerian Jihad. It is a private, non-commercial fan prototype.

## 0. Decisions (agreed)

| Topic | Decision | Consequence |
|---|---|---|
| Goal | Private fan prototype | Dune names are allowed. Hosting stays private (basic auth) and the game is never monetized or listed publicly. |
| Genre | Turn-based 4X / grand strategy | No real-time netcode. Simulation is deterministic and testable. |
| Players | Single-player vs AI | No game server. The AI runs in the browser. |
| Stack | TypeScript, Phaser 3, Vite | One language for simulation, AI, client and tools. |
| Saves | Browser only (localStorage + file export/import) | No backend and no database. |
| Hosting | VPS with Docker | One static-site container behind Caddy. |
| AI | Scripted utility AI, no LLM | No API cost. Works offline. |
| Scope | 1–2 h session, ~30 systems, 1 scenario | Small content set. Can ship in about 6 milestones. |

**If the goal changes to public or commercial**, rename every Dune term into an original setting first. The `content/` data files hold all names, so this is a data change, not a code change.

## 1. Gameplay

### 1.1 Scenario
The game starts just after Earth is destroyed by atomics. Serena Butler's call for a crusade turns the League of Nobles' war into a holy war.

- **League of Nobles** (player): Salusa Secundus is the capital. Rich, divided, slow to mobilize.
- **Synchronized Worlds** (AI, Omnius): Corrin is the primary. Many robots, no morale. Each world runs an Omnius copy.
- **Unallied Planets** (neutral): Arrakis, Poritrin, Rossak, IV Anbus. They can be recruited, bribed or conquered. Each gives a unique bonus (spice, Holtzman research, Sorceresses, Zensunni fighters).

**Win:** destroy the Omnius primary on Corrin.
**Lose:** Salusa Secundus falls, or Zeal collapses (the League sues for peace).

### 1.2 Map
- About 30 star systems on a graph of space lanes. A seed produces the map, with a fixed layout for named key worlds.
- Each system has: owner, population, industry, defenses, a trait (spice, shipyard, slave population, and so on).
- **Foldspace** (Holtzman/Norma Cenva tech) unlocks long jumps between non-adjacent systems. Each jump has a % chance of ship loss.

### 1.3 Resources
| Resource | Side | Use |
|---|---|---|
| Solari | League | Build, bribe the Unallied |
| Industry | Both (local per system) | Production speed |
| Manpower | League | Crew, armies |
| **Zeal** | League (global, 0–100) | Core mechanic, see 1.4 |
| Spice | League (after Arrakis) | Research boost, faster foldspace navigation |
| Compute | Machines | Machine research and adaptation |

### 1.4 Signature mechanics
These four mechanics make the game feel like the Jihad, not a generic 4X.

1. **Zeal vs Stability.** Martyrdom, atrocities and Serena's speeches raise Zeal. High Zeal gives cheap fanatic units, a production bonus and permission to use atomics. Above 80, Zeal causes unrest, purges of thinking-machine "collaborators" and anger among the Unallied. Below 20, nobles defect. The player is always steering this dial.
2. **Omnius update cycle.** Machine worlds do not share knowledge instantly. Update ships (Seurat/Vorian) travel along lanes and sync each world's Omnius. Killing update ships keeps the machine worlds out of date. Out-of-date worlds lose adaptation bonuses and act more stupidly.
3. **Machine adaptation.** Each tactic the League uses (shield fleets, atomic strikes, ground assault, sabotage) increases the machine counter-modifier against it. The modifier spreads only through the update cycle. This forces the player to vary tactics and link mechanics 2 and 3.
4. **Atomics and the Great Purge.** Atomics wipe a synchronized world: the Omnius copy, robots and the human slaves. Zeal rises, Unallied relations fall, and the world is lost for a long time. They are powerful, and their cost is moral, not resource-based.

Optional (M5+): **Holtzman shields + lasguns** can trigger a pseudo-atomic explosion when they interact. This is a risky combat choice.

### 1.5 Turn structure
1. **Orders phase**: the player gives orders (move fleets, build, research, diplomacy, special actions).
2. **AI phase**: the Omnius AI gives its orders from the same command API.
3. **Resolution** (deterministic, fixed order): movement, combat, invasions, production, research, Zeal/stability, update-ship sync, events.
4. Turn report: battle summaries, events, Omnius messages (handwritten text).

### 1.6 Combat
Combat is auto-resolved per system and shown in a report. There is no tactical mini-game in this scope.
- Units have attack, hull and shields, plus tags (`shielded`, `robotic`, `fanatic`, `atomic`).
- Combat runs 3 rounds. Damage = attack × counter modifiers (adaptation) × seeded RNG roll.
- The shield rule: kinetic weapons get large penalties against `shielded`, and machines adapt over time.

### 1.7 Content (for scope)
About 10 unit types per side, about 20 techs in 3 short trees (Holtzman, Industry, Faith), about 30 events, and 5 named characters with passive effects (Serena, Iblis Ginjo, Vorian Atreides, Xavier Harkonnen, Norma Cenva). Erasmus and Seurat act as machine "characters" that trigger events.

## 2. Architecture

### 2.1 Repository layout (npm workspaces; pnpm was not installed, and npm needs nothing extra)
```
packages/
  sim/       pure TS game rules. No DOM, no Phaser, no Date.now, no Math.random.
  ai/        Omnius utility AI. Reads state, returns commands. Depends on sim only.
  content/   JSON/TS data: units, techs, events, map template, texts.
apps/
  client/    Vite + Phaser 3 (galaxy map) + DOM/Preact panels (UI).
tools/
  balance/   Node CLI that runs N AI-vs-AI games headless and prints win rates and turn counts.
```

### 2.2 Simulation core (`packages/sim`)
- `GameState` is one plain JSON-serializable object. It includes `rngState`, `turn` and `version`.
- API:
  - `validate(state, cmd): Error | null`
  - `applyCommand(state, cmd): GameState` (orders phase, pure)
  - `resolveTurn(state): { state, report }` (pure, deterministic)
- Seeded PRNG (mulberry32) whose state lives in `GameState`. The same seed and command log always give the same game.
- Consequences:
  - Save = state JSON.
  - Replay and bug reports = seed + command log.
  - A future multiplayer server can run the same `sim` package unchanged.
- No ECS and no event bus. Thirty systems and a few hundred units fit in plain arrays and maps.

### 2.3 AI (`packages/ai`)
- Utility AI: each turn it scores goals (defend core, expand into weak neighbours, strike League capital, hunt fanatic stacks, protect update ships). It assigns fleets to goals by best score, then emits normal commands.
- Difficulty = scoring weights + resource bonus.
- Runs in a Web Worker, so the UI never freezes.
- `tools/balance` runs the AI against a simple scripted League bot to catch broken balance.

### 2.4 Client (`apps/client`)
- **Phaser 3**: galaxy map (systems, lanes, fleets, selection, movement arrows, battle markers), camera pan and zoom.
- **DOM panels** (plain template strings for now; add Preact only when the panels get stateful): system panel, fleet panel, research, Zeal meter, turn report, event dialogs. HTML is easier for text-heavy UI than canvas.
- One store holds `GameState` + UI state. The UI sends commands to `sim.applyCommand`, and the map re-renders from state.
- Art: placeholder shapes and icons first. Free/CC0 assets or generated art later.

### 2.5 Saves
- Auto-save after each turn to `localStorage`. A 30-system state is well under 1 MB.
- Manual save slots, plus `Export .json` / `Import .json`.
- Imported files are a trust boundary. Validate them with Zod and run `version`-based migrations before loading.

### 2.6 Testing
- Vitest unit tests on `sim`: combat math, Zeal thresholds, update-cycle propagation, adaptation.
- Golden replay test: a fixed seed + command log must produce a fixed final-state hash. This catches accidental non-determinism.
- `tools/balance` runs in CI on a small sample (for example 50 games) and fails on a crash or an infinite game.

## 3. Deployment

### 3.1 Target
The build is static files only (`apps/client/dist`). Nothing runs on the server except a web server.

```
VPS (Docker)
 └─ caddy:2-alpine  (auto TLS via Let's Encrypt, basic auth, serves /srv)
     └─ volume: ./site  <- rsync'd dist/
```

- **Basic auth stays on** because this is a private fan project using Dune IP.
- If the VPS already runs a reverse proxy (Traefik/nginx/Caddy), skip this container. Add one site block that serves the `dist/` folder.

### 3.2 Files
`deploy/docker-compose.yml`:
```yaml
services:
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./site:/srv:ro
      - caddy_data:/data
volumes:
  caddy_data:
```

`deploy/Caddyfile`:
```
jihad.example.com {
    basic_auth {
        player <bcrypt-hash from `caddy hash-password`>
    }
    root * /srv
    file_server
    encode gzip zstd
}
```

### 3.3 CI/CD (GitHub Actions)
1. On push to `main`: `pnpm install`, `pnpm test`, `pnpm build`.
2. `rsync -az --delete apps/client/dist/ deploy@vps:/opt/jihad/site/` with an SSH key stored as a repository secret.
3. No image build and no restart are needed. Caddy serves the new files immediately.

Before step 2 works, do one-time VPS setup: create a `deploy` user, add its SSH key, copy `deploy/` to `/opt/jihad`, run `docker compose up -d`, and point a DNS record at the VPS.

### 3.4 Later options (not in scope)
- Cloud saves: a small Node/Hono API + SQLite in the same compose file.
- Multiplayer: a Node WebSocket server running `packages/sim` as the authority.
- A free CDN host (Cloudflare Pages) instead of the VPS: same `dist/`, change only the deploy step.

## 4. Milestones

| # | Milestone | Done when |
|---|---|---|
| M0 | Scaffold: pnpm workspace, Vite + Phaser hello-map, Vitest, CI, VPS deploy | A blank map is live behind basic auth |
| M1 | Sim core: map generation, fleets, movement, combat, seeded RNG, replay hash test | Headless game runs to completion in tests |
| M2 | Playable client: render map, select, move, end turn, turn report | Player can move and fight against an idle enemy |
| M3 | Economy: production, research, Solari/Manpower, Zeal meter and thresholds | Full League economy loop works |
| M4 | Omnius AI: utility AI in a Web Worker, balance CLI | AI wins some games against the bot. No crashes in 50 runs. |
| M5 | Jihad mechanics: update ships, adaptation, atomics, Unallied diplomacy, foldspace, events, characters | All four signature mechanics are in and tested |
| M6 | Polish: saves + import/export, tutorial text, audio/art pass, balance | A full 1–2 h game is fun from start to finish |

Deploy happens on every push from M0 onward, so each milestone is playable on the VPS.

### Progress (2026-12-28)
- M0–M2 done, plus early extras: procedural art (planets, 4 ship models, effects), turn animations, synthesized sound effects, tooltips, keyboard shortcuts, toasts.
- Story: 3-chapter prologue and 4 heroes (Serena, Xavier, Vorian, Norma), each with a homeworld and a starting bonus (`content/HEROES`).
- A greedy stand-in machine AI (`packages/ai`) builds and attacks. M4 replaces it with the utility AI.
- Guided campaign (`content/CHAPTERS`): 6 chapters with objectives and rewards. Machine aggression and income rise per chapter (passive, defend, raid, assault).
- The machine AI plans right after a turn resolves, so its routes are telegraphed one turn ahead. The hero advisor gives a next-step tip, and `battleOdds` (Monte Carlo over the real combat code) gives win chances.
- Idle fleets in the same system auto-merge. A campaign balance test (`packages/ai/src/campaign.test.ts`) has a gather-and-strike bot win all 5 seeds in 13–19 turns.
- Planet development: Industrial Complex, Shield Fortress, Orbital Shipyard (one project per world per turn, buildings survive capture). Garrisons regrow +1 per turn.
- Zeal meter (0–100, four bands with production and damage effects) and 12 story dilemmas, one every 3 turns (`content/EVENTS`, `sim/events.ts`).
- 15 achievements and a 20-entry lore codex, both kept across campaigns in localStorage (`jihad.meta`). Unlock checks live in `client/meta.ts`.
- Saves are now `version: 6`. Older saves are dropped. Meta progress is stored separately and survives that.

## 5. Open questions (decide later, not blocking M0–M2)
- Art direction: minimal vector "war-room" map vs illustrated planets.
- Can the player also play the machine side? The sim supports this, but the AI would then need a League side.
- Domain name for the VPS.
