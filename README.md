# MUARA — Tidal Delta Survival

[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/vnazt/muara-survival/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/vnazt/muara-survival/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

A top-down survival game set in a bright tidal delta of teal channels, golden sand bars
and mangrove flats. Gather by day, craft what the night demands, and stay in the
firelight when the mudlurkers rise.

**Bounty:** [Make the best survival game](https://make.fun/bounty/best-survival-game-20261130-2200) on make.fun

## The game

- **Gather** driftwood, stone, fiber, berries, crab meat and fish from a 2400×1600 delta
  of channels, lagoons, mudflats and mangrove clusters.
- **Craft** six recipes that answer the night: campfire, spear, torch, palisade wall,
  stilt shelter and bandage — with a build mode and ghost preview for placement.
- **Survive** a 150-second day-night cycle: golden dawn, bright midday, orange dusk, then
  a blue night where glowing-eyed mudlurkers telegraph their lunges and the tide brute
  tests your walls. Firelight is safety; storms make hunger fall faster.
- **Cook** raw crab, fish and meat at your campfire; eat, bandage, sprint on stamina,
  and sleep in your shelter to skip the dark.
- A wooden-panel HUD in the world's own art: big health/hunger/stamina bars, a six-slot
  hotbar, a day dial, a minimap and a living objective chain.

## Controls

| Input | Action |
| --- | --- |
| WASD / arrows | Move |
| Mouse | Aim (camera leans toward it) |
| Click | Chop / attack |
| E | Gather · cook · sleep |
| C | Crafting menu |
| 1–6 | Hotbar / craft recipe |
| F | Eat |
| H | Bandage |
| Shift | Sprint (stamina) |
| M | Mute |

## How it is built

Vanilla JavaScript on a 1280×720 canvas — no libraries, no network requests, every
sprite drawn procedurally, generative WebAudio sound. The source is split by job:

- `game/src/world.js` — seeded delta generation, terrain, resources, day-night light
- `game/src/player.js` — movement, stats, gathering, combat, eating
- `game/src/creatures.js` — shore crabs, boars, mudlurkers, the tide brute
- `game/src/crafting.js` — inventory, recipes, build mode, structures, cooking
- `game/src/hud.js` — bars, hotbar, dial, minimap, craft menu, banners
- `game/src/weather.js` — storm squalls and rain
- `game/src/audio.js` — synthesised sound effects and ambience
- `game/src/main.js` — input, camera, clock, objectives, render pipeline

Play locally with `node serve.ts` and open http://localhost:8080. The hand-in program
is `main.ts`: it copies `game/` and `screenshots/` to the output directory and writes
the judge's dossier with the kit's `buildDossier`.

## License

MIT — see [LICENSE](./LICENSE).
