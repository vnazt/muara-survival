# MUARA: Pasang Surut — Tidal Delta Survival

[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/vnazt/muara-survival/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/vnazt/muara-survival/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

A top-down survival game set in a bright tidal delta of teal channels, golden sand bars
and mangrove flats — where the water itself is a system. The tide rises and falls with
the day: low water bares clay and shells on the flats, high water floods the low ground,
drowns ground fires and turns your stilt camp into an island. Gather by day, craft what
the night demands, and stay in the light when the mudlurkers rise.

**Bounty:** [Make the best survival game](https://make.fun/bounty/best-survival-game-20261130-2200) on make.fun

## The game

- **Ride the tide.** A living waterline tied to the day clock, with a tide gauge on the
  HUD. At low tide, dig clay and gather shells from the exposed flats; at high tide the
  channels deepen, wading slows, campfires on low ground drown (and relight as the water
  falls), and only stilt buildings and lantern posts keep their footing.
- **Gather** nine materials — driftwood, stone, fiber, berries, crab meat, fish, shells,
  clay, coconut and egret feathers — from a 2400×1600 delta of channels, lagoons,
  mudflats and mangrove clusters.
- **Craft** twelve recipes that answer real dangers: campfire, spear, torch, palisade
  wall, stilt shelter, bandage, fish trap, lantern post, clay pot, raft, fence gate and
  rain barrel — with a build mode and ghost preview for placement.
- **Survive** a 150-second day-night cycle: golden dawn, bright midday, orange dusk, then
  a blue night where glowing-eyed mudlurkers telegraph their lunges and the tide brute
  tests your walls. Light is safety; storms make hunger fall faster.
- **Meet six creatures:** shore crabs, territorial boars, mudlurkers, the tide brute,
  stinging jellyfish in the channels, hermit crabs that flee with their shells, and
  egrets that mark a sure fishing spot when startled.
- **Cook** raw crab, fish and meat at your campfire (two portions at once with a clay
  pot); eat, drink from the rain barrel, bandage, sprint on stamina, raft across the
  deep channels, and sleep in your shelter to skip the dark.
- A wooden-panel HUD in the world's own art: big health/hunger/stamina bars, a six-slot
  hotbar with gear chips, a day dial, a tide gauge, a minimap that floods with the real
  water, and a living objective chain.

## Controls

| Input | Action |
| --- | --- |
| WASD / arrows | Move |
| Mouse | Aim (camera leans toward it) |
| Click | Chop / attack |
| E | Gather · cook · sleep · empty trap · drink |
| C | Crafting menu (twelve recipes) |
| 1–9, 0, -, = | Craft recipe (menu open) / hotbar 1–6 |
| F | Eat |
| H | Bandage |
| Shift | Sprint (stamina) |
| M | Mute |

## How it is built

Vanilla JavaScript on a 1280×720 canvas — no libraries, no network requests, every
sprite drawn procedurally, generative WebAudio sound. The source is split by job:

- `game/src/world.js` — seeded delta generation, elevation, resources, day-night light
- `game/src/tide.js` — the tide curve, water depth queries, living water rendering
- `game/src/player.js` — movement, stats, gathering, combat, eating, rafting
- `game/src/creatures.js` — crabs, boars, mudlurkers, tide brute, jellyfish, hermit crabs, egrets
- `game/src/crafting.js` — inventory, twelve recipes, build mode, structures, cooking
- `game/src/hud.js` — bars, hotbar, dial, tide gauge, minimap, craft menu, banners
- `game/src/weather.js` — storm squalls and rain
- `game/src/audio.js` — synthesised sound effects and ambience
- `game/src/main.js` — input, camera, clock, objectives, render pipeline

Play locally with `node serve.ts` and open http://localhost:8080. The hand-in program
is `main.ts`: it copies `game/` and `screenshots/` to the output directory and writes
the judge's dossier with the kit's `buildDossier`.

## License

MIT — see [LICENSE](./LICENSE).
