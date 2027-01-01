# Release notes

The newest version comes first. The game shows these notes in-game (the version button under the side panel).

## 0.14.1 (2027-01-01)

### Fixed
- Fleet routes no longer show through unexplored space. Only the parts between worlds you have explored are drawn, and the target ring is hidden if the target is unexplored.

## 0.14.0 (2027-01-01)

### Ships, rebuilt
- Every ship has a new, more detailed 3D model: shaped hulls, wings and armor plates, bridges with lit windows, turrets with twin barrels, antennas and hull detail.
- Hulls are textured with panel plating. League ships are clean and bright; machine ships are grimy and scratched.
- Engines have nozzles with gold rims, glowing cores and fading exhaust plumes.
- Titans get armored carapaces, segmented spines, jointed claws with glowing talons, and a caged brain canister.
- The extra detail costs little: each ship is drawn in a handful of draw calls.

## 0.13.0 (2026-12-31)

### Battles, louder
- New particle effects: fireballs, sparks, smoke and embers, with thousands of particles on screen at little cost.
- Ships no longer just vanish. They blow apart in fire and smoke, throw glowing debris, and light up the ships around them. Big ships go up in a chain of blasts. A dying Titan flashes the whole screen.
- Weapons:
  - Laser bolts travel from gun to target, with muzzle flashes.
  - Heavy beams burn and flicker.
  - Missiles arc on trails of smoke and explode on impact.
  - Planetary guns fire tracers.
- Holtzman shields light up in a hexagon pattern where they are hit.
- Damaged ships smoke and shed embers for the rest of the fight.
- Ships warp into their battle lines, and the camera slowly circles the fight.
- New battle banner:
  - each side's emblem and a strength bar that drains, with a trailing damage ghost;
  - tactic cards that clash, and shatter when countered;
  - a round counter and floating loss numbers.
- Big verdict at the end with light rays and each side's losses, plus fireworks for a victory.
- Notification pop-ups stay hidden while a battle plays.

## 0.12.0 (2026-12-31)

### Changed
- The 3D map is now the only map. The 2D map and its 2D/3D switch are gone.
- The game loads faster: one 750 kB download (about 200 kB compressed), instead of about 1.6 MB with the 2D map.
- Browsers without WebGL 2 show a message instead of the map.

## 0.11.0 (2026-12-31)

### 3D map
- 3D battle playback. The camera flies to each battle with your ships, and the map around it dims. Both fleets swoop in as 3D ships facing each other, with planetary guns on the defender's side.
- Ships fire round by round as in the 2D version: lasers, missile arcs, heavy beams, ram charges and flak. Holtzman shields shimmer blue when they block machine fire.
- Ships explode as they are lost, matching the real results. Titans fight as giant warframes.
- A battle banner shows both sides' tactics and ship counts, with call-outs for COUNTERED!, VICTORY, DEFEAT and STALEMATE.
- Space or a click skips, and the ⚔ button switches to quick battles, as in 2D.
- Drag a fleet onto a world to order it. A line follows the cursor, snaps to the nearest world and shows the route, the turns and the win chance. Dragging anywhere else still pans the map.

## 0.10.0 (2026-12-31)

### New: battle tactics
- Every fleet can carry a battle tactic. Click a fleet and pick one on the orders bar at the bottom of the map. Click it again to clear it.
  - ➶ **Barrage**: +30% damage in round 1.
  - ⛨ **Holtzman Wall**: −40% damage taken in rounds 1–2, −20% damage dealt.
  - ⚔ **Boarding**: +50% damage in round 3.
  - ✠ **Zealot Sacrifice**: +25% damage, costs 4 Zeal per battle, never countered.
- Barrage beats Boarding, Boarding beats the Wall, the Wall beats Barrage. A countered tactic gives no bonus, and the side that countered it deals +15% damage.
- Omnius picks tactics too, and it learns: most of its fleets choose the counter to the tactic you have used most. It also has its own Overclock: +30% damage, +20% damage taken.
- You only see Omnius's tactic once the battle starts: in the playback ("COUNTERED!") and in the battle report, where a countered tactic is struck through.
- Win chances shown on the map do not include tactics.

### Note
- Saves from 0.9.0 cannot be loaded. Start a new campaign.

## 0.9.0 (2026-12-31)

### New: 3D map (preview)
- Press the **3D** button above the zoom controls to switch to the new 3D galaxy map; **2D** switches back. The 2D map stays the default while 3D is being finished.
- Lit, turning planets with glowing atmospheres in their owner's colour, glowing space lanes, bloom, and a tilted camera you can pan (left drag), rotate (right drag) and zoom (wheel).
- 3D fleets built from simple shapes, Titans with a red aura, drifting smoky fog of war over unexplored space.
- Fleets fly in arcs with engine trails. Battles flash with lasers and shockwaves; captured worlds get a pillar of light.
- Not in 3D yet: the round-by-round battle playback (coming next) and dragging a fleet onto a world to give orders. Click the fleet, then the world.

### Faster loading
- The game only downloads the map it shows: the main bundle shrank from 1.6 MB to 100 KB, plus about 1.5 MB for the 2D map or 0.6 MB for the 3D map.

## 0.8.2 (2026-12-31)

### Balance
- The final chapter can no longer stall forever. When Omnius's ships at Corrin outnumber the whole League fleet two to one, it throws everything at Salusa Secundus. Hold, and Corrin is left almost bare.
- Difficulty eased for Veteran and up, to make room for fog of war and the Titans. The test bot now wins about 13, 5, 2 and 1 games in 20 on Veteran, Commander, Primero and Jihad.
- Norma Cenva: Rossak starts with +3 industry, instead of +1 on every League world.

### Interface
- Faster battle playback: shorter rounds, and at most 2 battles shown in full per turn.

## 0.8.1 (2026-12-31)

### Fixes
- Fog of war now really hides the map. Unexplored worlds, their names and the lanes leading to them are no longer drawn.
- A lane appears once both of its worlds are explored. The haze over unexplored space is opaque.
- You can no longer click or drag orders onto a world you have not found yet.

## 0.8.0 (2026-12-31)

### New
- The Titans join the war: three cymek bosses with their own warframes, each one a story card when it arrives.
  - Barbarossa, the Hammer of Omnius (chapter 3): bombards worlds, −3 defense each turn before battle.
  - Juno, the Strategist (chapter 4): her fleet moves 2 lanes a turn.
  - Agamemnon, General of the Titans (chapter 5): machine ships fighting beside him deal +25% damage.
- Titan fleets glow red on the map and show their name. Hover one to see its ability.
- Destroying a Titan gives +20 production, +8 Zeal and +3 Legacy at the end of the war.
- New codex entries for each Titan, and two achievements: Titan Slayer and Titanomachy.

### Note
- Saves from 0.7.0 cannot be loaded. Start a new campaign.

## 0.7.0 (2026-12-31)

### New
- Battle playback. The camera zooms to each battle with your ships. Both sides line up and fire round by round, and ships explode as they are lost.
- Each ship type fires its own way: frigate lasers, ballista missiles, siege monitor beams, ram charges, red machine lasers and heavy beams, gold flak from planetary guns.
- Holtzman shields shimmer blue when they soak up machine fire.
- Battle report in the side panel: ships before and after for each side, and the result. Click a battle to look at it on the map.
- Press Space or click the map to skip the battles. The ⚔ button at the top of the panel switches between full and quick playback.

### Fixes
- The turn report no longer gives away battle results before the playback ends.

## 0.6.0 (2026-12-31)

### New
- Fog of war. You see your worlds, your fleets and one lane beyond them. The rest of the map hides under a dark haze.
- Explored worlds remember their owner as last seen. Unexplored worlds show as grey.
- Enemy fleets, their red attack routes and battle odds only show where you can see.
- Pathfinder Skiff: a cheap, unarmed scout that sees 2 lanes and moves 2 lanes a turn. It cannot take worlds and never merges with warships.
- The current chapter's objective worlds are always watched, so you can plan the attack.
- Omnius is not fogged: its watcheyes see everything.

### Note
- Saves from 0.5.0 cannot be loaded. Start a new campaign.

## 0.5.0 (2026-12-31)

### Graphics
- Planets are now lit, turning globes with an atmosphere in their owner's colour.
- A vignette frames the map and draws the eye to the middle.
- Battles end in a shockwave and drifting debris.
- Captured worlds flare with a pillar of light and a burst of embers.
- Meteors now and then streak across the far sky.

### New
- The game has a version number. Click it to read these release notes.

## 0.4.2 (2026-12-30)

### Balance
- Late game is harder to snowball: fleet upkeep, research gets dearer with each tech, Zeal drifts back toward 50.
- Fairer maps: both sides start with 6 worlds on their own side of the map.
- Holding objectives pauses on a loss instead of resetting.

### Interface
- Cleaner map: fewer toasts, threat list capped at 3, ★ and ⚠ badges on worlds.
- Clicks on planets are reliable even when a fleet sprite overlaps them.

### Fixes
- A crash when Zeal dropped below 0.

## 0.4.1 (2026-12-30)

### New
- Fleets that meet head-on in a lane now fight mid-route.

## 0.4.0 (2026-12-30)

### New
- Research tree: 9 techs in 3 branches (Holtzman, Industry, Faith), with new ships: Siege Monitor and Zealot Ram.
- Legacy: earn ✦ by winning, spend it on permanent perks.
- Difficulty ladder from Recruit to Jihad; win to unlock the next level.
- New hero: Iblis Ginjo (unlocked through Legacy).
- Reroll a decision with the Counsel perk.

### Opponent
- Omnius defends threatened worlds, picks targets by value and gathers fleets before it strikes.

### Interface
- Icons and tooltips replace most text in the panel.

## 0.3.0 (2026-12-28)

### Balance
- Omnius makes a last stand at Corrin; machines grow stronger late.
- The hold chapter lasts 5 turns so raids arrive.
- Omnius avoids stronger fleets.

### Interface
- Advisor hints for idle production, victory ranks.

## 0.2.0 (2026-12-28)

- Playable campaign, published to GitHub Pages.

## 0.1.0 (2026-12-28)

- First prototype.
