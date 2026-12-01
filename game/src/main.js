// main.js — MUARA's boot and heartbeat: input, the camera that looks toward the mouse,
// the day-night clock, the objective chain, the render pipeline (ground, y-sorted world,
// firelight darkness, rain, HUD), screenshot staging, and the debug handle tests use.

import {
  WORLD_W, WORLD_H, clamp, dist, mulberry32, createWorld, findCampSpot,
  drawTerrain, drawResource, updateResources, phaseAt, isNightAt, darknessAt, skyTintAt, CYCLE_SECONDS,
} from './world.js';
import { createSoundBank } from './audio.js';
import { createWeather, updateWeather, drawWeather } from './weather.js';
import {
  createInventory, craftRecipe, placeStructure, drawStructure, drawBuildGhost,
  lightSources, updateCooking, nearestStructure, foodCounts, placementValid,
} from './crafting.js';
import { createPlayer, updatePlayer, drawPlayer, playerAttack, interact, gatherTarget, eatFood, useBandage } from './player.js';
import { createCreature, updateCreatures, drawCreature, drawHunterEyes } from './creatures.js';
import { drawHUD, showBanner, craftRowRect, HOTBAR_X, HOTBAR_Y, SLOT, SLOT_GAP } from './hud.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

// ------------------------------------------------------------------ objectives

/** The objective chain: each step's text and the condition that completes it. */
const OBJECTIVES = [
  { text: (g) => `Gather driftwood or chop mangroves (${Math.min(g.stats.woodGained, 3)}/3 wood)`, done: (g) => g.stats.woodGained >= 3 },
  { text: () => 'Craft a campfire — press C (3 wood, 2 stone)', done: (g) => g.structures.some((s) => s.type === 'campfire') || (g.ui.build && g.ui.build.type === 'campfire') },
  { text: () => 'Place your campfire before dark', done: (g) => g.structures.some((s) => s.type === 'campfire') },
  { text: () => 'Craft a spear (2 wood, 1 stone)', done: (g) => g.player.gear.spear },
  { text: () => 'Cook raw food at your campfire (E beside the fire)', done: (g) => g.stats.cooked >= 1 },
  { text: () => 'Build a stilt shelter (6 wood, 4 fiber)', done: (g) => g.structures.some((s) => s.type === 'shelter') },
  { text: () => 'Survive the night — stay near firelight', done: (g) => g.stats.nightsSurvived >= 1 },
  { text: () => 'Survive Night 2 — the tide brute is coming', done: (g) => g.stats.nightsSurvived >= 2 },
  { text: () => 'Survive as many nights as you can', done: () => false },
];

// ------------------------------------------------------------------ game state

/** Build a fresh game: world, survivor at the camp spot, morning of day one. */
function newGame(seed) {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const world = createWorld(seed);
  const camp = findCampSpot(world);
  const player = createPlayer(camp.x, camp.y);
  player.inv = createInventory();
  const game = {
    seed, rng, world, player,
    time: 0, cycleT: 0.16, day: 1, night: false, wasNight: false,
    structures: [], creatures: [], particles: [], popups: [],
    weather: createWeather(rng), sound: createSoundBank(),
    cam: { x: clamp(camp.x - 640, 0, WORLD_W - 1280), y: clamp(camp.y - 360, 0, WORLD_H - 720) },
    mouse: { x: 760, y: 340 }, mouseWorld: { x: camp.x + 120, y: camp.y },
    input: { left: false, right: false, up: false, down: false, sprint: false },
    ui: { craftOpen: false, build: null },
    objectiveIndex: 0, objective: { text: '' },
    banner: null, titleT: 5, prompt: null, cooking: null,
    shake: 0, over: false, shotFrozen: false, wildlifeT: 4,
    stats: { gathered: 0, woodGained: 0, crafted: 0, built: 0, cooked: 0, kills: 0, nightsSurvived: 0 },
    minimapCanvas: null, lightCanvas: null,
  };
  game.showBanner = (title, sub) => showBanner(game, title, sub);
  game.addPopup = (x, y, text, colour) => game.popups.push({ x, y, text, colour, t: 0 });
  game.sparkle = (x, y, colour) => {
    for (let i = 0; i < 10; i++) {
      const a = game.rng() * 6.2832, v = 26 + game.rng() * 60;
      game.particles.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 26, t: 0, life: 0.55, colour });
    }
  };
  game.ripple = (x, y) => game.particles.push({ kind: 'ripple', x, y, t: 0, life: 0.7 });
  game.objective.text = OBJECTIVES[0].text(game);
  return game;
}

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 20261201);
const game = newGame(seed);

/** Restart after death: a fresh delta, a fresh morning. */
function restartGame() {
  const fresh = newGame((Date.now() % 100000000) + 7);
  Object.assign(game, fresh);
  statusEl.textContent = 'A new run begins on the delta.';
}

// ------------------------------------------------------------------ input

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (1280 / rect.width),
    y: (event.clientY - rect.top) * (720 / rect.height),
  };
}

canvas.addEventListener('mousemove', (event) => { game.mouse = canvasPoint(event); });
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
canvas.addEventListener('mousedown', (event) => {
  game.sound.unlock();
  game.sound.startAmbience();
  game.mouse = canvasPoint(event);
  if (game.over || game.shotFrozen) return;
  if (event.button === 2) { game.ui.build = null; game.ui.craftOpen = false; return; }
  if (game.ui.craftOpen) {
    for (let i = 0; i < 6; i++) {
      const r = craftRowRect(i);
      if (game.mouse.x >= r.x && game.mouse.x <= r.x + r.w && game.mouse.y >= r.y && game.mouse.y <= r.y + r.h) {
        craftRecipe(game, ['campfire', 'spear', 'torch', 'wall', 'shelter', 'bandage'][i]);
        return;
      }
    }
    return;
  }
  if (game.ui.build) { placeStructure(game); return; }
  playerAttack(game);
});

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};
window.addEventListener('keydown', (event) => {
  game.sound.unlock();
  game.sound.startAmbience();
  if (KEYMAP[event.code]) { game.input[KEYMAP[event.code]] = true; event.preventDefault(); return; }
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') { game.input.sprint = true; return; }
  if (game.shotFrozen) return;
  if (event.code === 'Enter' && game.over) { restartGame(); return; }
  if (game.over) return;
  if (event.code === 'KeyE') interact(game);
  else if (event.code === 'KeyC') game.ui.craftOpen = !game.ui.craftOpen;
  else if (event.code === 'Escape') { game.ui.craftOpen = false; game.ui.build = null; }
  else if (event.code === 'KeyF') eatFood(game);
  else if (event.code === 'KeyH') useBandage(game);
  else if (event.code === 'KeyM') game.sound.toggleMute();
  else if (/^Digit[1-6]$/.test(event.code)) {
    const n = Number(event.code.slice(5)) - 1;
    if (game.ui.craftOpen) craftRecipe(game, ['campfire', 'spear', 'torch', 'wall', 'shelter', 'bandage'][n]);
    else {
      game.player.selectedSlot = n;
      if (n === 3 || n === 4) eatFood(game);
      if (n === 5) useBandage(game);
    }
  }
});
window.addEventListener('keyup', (event) => {
  if (KEYMAP[event.code]) game.input[KEYMAP[event.code]] = false;
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') game.input.sprint = false;
});

// ------------------------------------------------------------------ update

/** Advance the day clock and fire dawn/night transitions. */
function updateClock(dt) {
  game.wasNight = game.night;
  game.cycleT += dt / CYCLE_SECONDS;
  let newDay = false;
  if (game.cycleT >= 1) { game.cycleT -= 1; game.day++; newDay = true; }
  game.night = isNightAt(game.cycleT);
  if (game.night && !game.wasNight) {
    game.showBanner(`Night ${game.day}`, 'Mudlurkers hunt in the dark — stay in the firelight');
    game.sound.nightSting();
    statusEl.textContent = `Night ${game.day} falls.`;
  }
  if (!game.night && game.wasNight) {
    game.stats.nightsSurvived++;
    game.showBanner(`Day ${game.day}`, 'You survived the night');
    game.sound.dawnChime();
    statusEl.textContent = `Day ${game.day}. You survived the night.`;
  }
  return newDay;
}

/** Advance the objective chain and refresh its text. */
function updateObjective() {
  const current = OBJECTIVES[game.objectiveIndex];
  if (current && current.done(game) && game.objectiveIndex < OBJECTIVES.length - 1) {
    game.objectiveIndex++;
    game.addPopup(game.player.x, game.player.y - 64, 'Objective complete', '#a7f3a0');
    game.sound.cookDone();
    statusEl.textContent = `Objective complete. Next: ${OBJECTIVES[game.objectiveIndex].text(game)}`;
  }
  game.objective.text = OBJECTIVES[game.objectiveIndex].text(game);
}

/** Work out the context prompt shown over the player. */
function updatePrompt() {
  const p = game.player;
  if (p.dead || game.ui.craftOpen) { game.prompt = null; return; }
  if (game.ui.build) { game.prompt = 'Click to place · Esc cancels'; return; }
  const target = gatherTarget(game);
  if (target) {
    const labels = { berry: 'E — Gather berries', fiber: 'E — Gather fiber', driftwood: 'E — Take driftwood', rock: 'E — Chip stone', fish: 'E — Catch fish', crab: 'E — Catch crab' };
    game.prompt = labels[target.kind];
    return;
  }
  const foods = foodCounts(game);
  if (nearestStructure(game, 'campfire', 62) && foods.raw > 0 && !game.cooking) { game.prompt = 'E — Cook raw food'; return; }
  if (nearestStructure(game, 'shelter', 70) && (game.night || game.cycleT > 0.5)) { game.prompt = 'E — Sleep until dawn'; return; }
  game.prompt = null;
}

/** One simulation step. */
function update(dt) {
  game.time += dt;
  game.mouseWorld = { x: game.cam.x + game.mouse.x, y: game.cam.y + game.mouse.y };
  const newDay = updateClock(dt);
  const hungerMultiplier = updateWeather(game, dt);
  updatePlayer(game, dt, hungerMultiplier);
  updateCreatures(game, dt);
  updateResources(game.world, dt, newDay);
  updateCooking(game, dt);
  updateObjective();
  updatePrompt();
  if (game.banner) { game.banner.t += dt; if (game.banner.t > game.banner.duration) game.banner = null; }
  if (game.titleT > 0) game.titleT -= dt;
  game.popups = game.popups.filter((pop) => (pop.t += dt) < 1.15);
  game.particles = game.particles.filter((pt) => {
    pt.t += dt;
    if (pt.kind === 'spark') { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 130 * dt; }
    return pt.t < pt.life;
  });
  game.wildlifeT -= dt;
  if (game.wildlifeT <= 0) { game.wildlifeT = 3 + game.rng() * 5; game.sound.wildlife(game.night); }
  // Camera follows the player, leaning toward the mouse so danger shows early.
  const lookX = clamp((game.mouse.x - 640) * 0.16, -130, 130);
  const lookY = clamp((game.mouse.y - 360) * 0.16, -90, 90);
  const targetX = clamp(game.player.x - 640 + lookX, 0, WORLD_W - 1280);
  const targetY = clamp(game.player.y - 360 + lookY, 0, WORLD_H - 720);
  game.cam.x += (targetX - game.cam.x) * Math.min(1, dt * 5);
  game.cam.y += (targetY - game.cam.y) * Math.min(1, dt * 5);
  game.shake = Math.max(0, game.shake - dt * 26);
}

// ------------------------------------------------------------------ render

/** The darkness overlay with firelight holes punched through it. */
function drawLighting() {
  const darkness = darknessAt(game.cycleT);
  ctx.fillStyle = skyTintAt(game.cycleT);
  ctx.fillRect(0, 0, 1280, 720);
  // Warm glow around fires, under the darkness.
  for (const light of lightSources(game)) {
    if (!light.strong) continue;
    const sx = light.x - game.cam.x, sy = light.y - game.cam.y;
    const grad = ctx.createRadialGradient(sx, sy, 8, sx, sy, light.r);
    grad.addColorStop(0, 'rgba(255,170,70,0.30)');
    grad.addColorStop(1, 'rgba(255,170,70,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(sx, sy, light.r, 0, 6.2832); ctx.fill();
  }
  if (darkness <= 0.01) return;
  if (!game.lightCanvas) {
    game.lightCanvas = document.createElement('canvas');
    game.lightCanvas.width = 640; game.lightCanvas.height = 360;
  }
  const lctx = game.lightCanvas.getContext('2d');
  lctx.clearRect(0, 0, 640, 360);
  lctx.globalCompositeOperation = 'source-over';
  lctx.fillStyle = `rgba(10,16,48,${darkness})`;
  lctx.fillRect(0, 0, 640, 360);
  lctx.globalCompositeOperation = 'destination-out';
  for (const light of lightSources(game)) {
    const sx = (light.x - game.cam.x) / 2, sy = (light.y - game.cam.y) / 2, r = light.r / 2;
    const grad = lctx.createRadialGradient(sx, sy, r * 0.25, sx, sy, r);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = grad;
    lctx.beginPath(); lctx.arc(sx, sy, r, 0, 6.2832); lctx.fill();
  }
  ctx.drawImage(game.lightCanvas, 0, 0, 1280, 720);
}

/** Draw one frame: ground, the y-sorted world, light, weather, HUD. */
function render() {
  ctx.save();
  if (game.shake > 0.2) ctx.translate((game.rng() - 0.5) * game.shake, (game.rng() - 0.5) * game.shake);
  drawTerrain(ctx, game.world, game.cam);
  // Ripples sit on the water, under everything else.
  for (const pt of game.particles) {
    if (pt.kind !== 'ripple') continue;
    const sx = pt.x - game.cam.x, sy = pt.y - game.cam.y;
    ctx.strokeStyle = `rgba(230,255,250,${0.7 * (1 - pt.t / pt.life)})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(sx, sy, 6 + pt.t * 30, 3 + pt.t * 13, 0, 0, 6.2832); ctx.stroke();
  }
  // Everything with feet, sorted by depth.
  const drawables = [];
  for (const r of game.world.resources) {
    if (r.x < game.cam.x - 90 || r.x > game.cam.x + 1370 || r.y < game.cam.y - 110 || r.y > game.cam.y + 810) continue;
    drawables.push({ y: r.y + 6, draw: () => drawResource(ctx, r, r.x - game.cam.x, r.y - game.cam.y, game.time) });
  }
  for (const s of game.structures) {
    drawables.push({ y: s.y + 10, draw: () => drawStructure(ctx, s, s.x - game.cam.x, s.y - game.cam.y, game.time) });
  }
  for (const c of game.creatures) {
    drawables.push({ y: c.y + 8, draw: () => drawCreature(ctx, c, c.x - game.cam.x, c.y - game.cam.y, game.time) });
  }
  drawables.push({ y: game.player.y + 8, draw: () => drawPlayer(ctx, game, game.player.x - game.cam.x, game.player.y - game.cam.y) });
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) d.draw();
  drawLighting();
  drawHunterEyes(ctx, game);
  // Fireflies drift through the night air.
  if (game.night) {
    for (let i = 0; i < 22; i++) {
      const fx = ((i * 197.3 + game.time * (10 + (i % 3) * 4)) % 1320) - 20;
      const fy = 110 + ((i * 89.7 + Math.sin(game.time * 0.6 + i * 1.3) * 46) % 500);
      const glow = 0.3 + 0.3 * Math.sin(game.time * 2.4 + i * 1.7);
      ctx.fillStyle = `rgba(253,230,138,${glow * 0.35})`;
      ctx.beginPath(); ctx.arc(fx, fy, 6, 0, 6.2832); ctx.fill();
      ctx.fillStyle = `rgba(253,230,138,${glow + 0.25})`;
      ctx.beginPath(); ctx.arc(fx, fy, 2.1, 0, 6.2832); ctx.fill();
    }
  }
  // Sparkles shine through the dark.
  for (const pt of game.particles) {
    if (pt.kind !== 'spark') continue;
    ctx.fillStyle = pt.colour;
    ctx.globalAlpha = 1 - pt.t / pt.life;
    ctx.beginPath(); ctx.arc(pt.x - game.cam.x, pt.y - game.cam.y, 2.6, 0, 6.2832); ctx.fill();
    ctx.globalAlpha = 1;
  }
  drawBuildGhost(ctx, game);
  drawWeather(ctx, game);
  ctx.restore();
  drawHUD(ctx, game);
}

// ------------------------------------------------------------------ screenshot staging

/** Stage one of the four deterministic screenshot scenes using the game's own systems. */
function stageShot(n) {
  const p = game.player;
  const camp = findCampSpot(game.world);
  p.x = camp.x; p.y = camp.y;
  game.cam.x = clamp(camp.x - 640, 0, WORLD_W - 1280);
  game.cam.y = clamp(camp.y - 360, 0, WORLD_H - 720);
  game.titleT = 0;
  const stockCamp = () => {
    game.structures.push({ type: 'campfire', x: camp.x - 78, y: camp.y + 30, hp: 60, maxHp: 60, flicker: 1.3 });
    game.structures.push({ type: 'shelter', x: camp.x - 168, y: camp.y - 64, hp: 140, maxHp: 140, flicker: 0 });
    game.structures.push({ type: 'wall', x: camp.x + 132, y: camp.y + 52, hp: 90, maxHp: 90, flicker: 0 });
  };
  if (n === 1) { // COVER: golden dusk at a built camp, a lurker at the frame's edge
    game.cycleT = 0.60; game.day = 1;
    stockCamp();
    Object.assign(p.inv, { wood: 8, stone: 5, fiber: 6, berries: 4, crabCooked: 2, fishCooked: 1, meatRaw: 1, bandage: 1 });
    p.gear.spear = true; p.gear.torch = true;
    p.hp = 84; p.hunger = 66; p.stamina = 80; p.selectedSlot = 4;
    game.stats.woodGained = 9; game.stats.crafted = 4; game.stats.built = 3; game.stats.cooked = 2;
    game.objectiveIndex = 6;
    const lurker = createCreature('mudlurker', camp.x + 438, camp.y + 74);
    lurker.state = 'telegraph'; lurker.stateT = 0.3; lurker.telegraphT = 0.65;
    game.creatures.push(lurker, createCreature('crab', camp.x - 196, camp.y + 132));
    game.mouse = { x: 920, y: 360 };
    game.titleT = 4;
  } else if (n === 2) { // Day: mid-chop at an isolated mangrove, wood popup, crab and berries in frame
    game.cycleT = 0.24; game.day = 1;
    let tree = null, bestScore = 1e9;
    for (const r of game.world.resources) {
      if (r.type !== 'mangrove') continue;
      let neighbours = 0, berryNear = false;
      for (const o of game.world.resources) {
        if (o === r) continue;
        const d = dist(r.x, r.y, o.x, o.y);
        if (o.type === 'mangrove' && d < 150) neighbours++;
        if (o.type === 'berry' && d < 300) berryNear = true;
      }
      const score = neighbours * 400 + dist(camp.x, camp.y, r.x, r.y) - (berryNear ? 260 : 0);
      if (score < bestScore) { bestScore = score; tree = r; }
    }
    p.x = tree.x - 54; p.y = tree.y + 46;
    game.cam.x = clamp(tree.x - 640, 0, WORLD_W - 1280);
    game.cam.y = clamp(tree.y - 330, 0, WORLD_H - 720);
    tree.hp = 2;
    Object.assign(p.inv, { wood: 2, stone: 1, fiber: 2, berries: 2 });
    p.hp = 100; p.hunger = 88; p.stamina = 92;
    game.stats.woodGained = 2;
    game.objectiveIndex = 0;
    game.creatures.push(createCreature('crab', tree.x + 132, tree.y + 112));
    game.mouse = { x: (tree.x - game.cam.x), y: (tree.y - game.cam.y) };
  } else if (n === 3) { // Night: firelight defence, two lurkers at the light's edge
    game.cycleT = 0.78; game.day = 2; game.stats.nightsSurvived = 1;
    stockCamp();
    Object.assign(p.inv, { wood: 5, stone: 3, fiber: 4, berries: 3, crabCooked: 1, fishRaw: 1, bandage: 1 });
    p.gear.spear = true; p.gear.torch = true;
    p.hp = 55; p.hunger = 47; p.stamina = 70; p.selectedSlot = 4;
    game.stats.woodGained = 14; game.stats.crafted = 5; game.stats.built = 3; game.stats.cooked = 3; game.stats.kills = 2;
    game.objectiveIndex = 7;
    const l1 = createCreature('mudlurker', camp.x + 324, camp.y - 24);
    l1.state = 'telegraph'; l1.stateT = 0.35; l1.telegraphT = 0.65;
    const l2 = createCreature('mudlurker', camp.x - 252, camp.y - 196);
    game.creatures.push(l1, l2);
    game.mouse = { x: 940, y: 330 };
    game.showBanner('Night 2', 'Stay in the firelight');
    game.banner.t = 0.4;
  } else if (n === 4) { // Crafting: the recipe menu open, survivor and wall ghost beside it
    game.cycleT = 0.36; game.day = 1;
    game.structures.push({ type: 'campfire', x: camp.x + 46, y: camp.y + 168, hp: 60, maxHp: 60, flicker: 2.1 });
    Object.assign(p.inv, { wood: 9, stone: 4, fiber: 7, berries: 3, crabRaw: 2 });
    p.hp = 96; p.hunger = 74; p.stamina = 88;
    game.stats.woodGained = 11; game.stats.crafted = 2; game.stats.built = 1;
    game.objectiveIndex = 3;
    game.ui.craftOpen = true;
    game.ui.build = { type: 'wall' };
    game.cam.x = clamp(camp.x - 960, 0, WORLD_W - 1280);
    game.cam.y = clamp(camp.y - 360, 0, WORLD_H - 720);
    // Park the ghost on a valid spot to the right of the menu.
    let ghost = null;
    for (let dx = 70; dx <= 230 && !ghost; dx += 16) {
      for (let dy = -30; dy <= 120; dy += 16) {
        const wx = camp.x + dx, wy = camp.y + dy;
        if (placementValid(game, 'wall', wx, wy)) { ghost = { x: wx, y: wy }; break; }
      }
    }
    if (ghost) game.mouse = { x: ghost.x - game.cam.x, y: ghost.y - game.cam.y };
  }
  // Settle the scene with fixed steps, then pose the final beats and freeze.
  for (let i = 0; i < 40; i++) update(1 / 60);
  if (n === 2) {
    game.player.swingT = 0.17;
    game.player.swingCooldown = 0.3;
    const tree = game.world.resources.find((r) => r.type === 'mangrove' && r.hp === 2);
    if (tree) game.addPopup(tree.x, tree.y - 62, '+2 Wood', '#e8c96a');
    game.sparkle(game.player.x + 30, game.player.y - 26, '#a7f3a0');
  }
  if (n === 1) {
    // Dusk has not turned to night yet, so the staged hunter is placed after settling.
    game.creatures = game.creatures.filter((c) => c.kind !== 'mudlurker');
    const lurker = createCreature('mudlurker', camp.x + 404, camp.y + 62);
    lurker.state = 'telegraph'; lurker.stateT = 0.3; lurker.telegraphT = 0.65;
    game.creatures.push(lurker);
    game.titleT = 4;
  }
  if (n === 3) {
    const l1 = game.creatures.find((c) => c.kind === 'mudlurker');
    if (l1) { l1.state = 'telegraph'; l1.stateT = 0.35; }
    game.showBanner('Night 2', 'Stay in the firelight');
    game.banner.t = 0.4;
  }
  if (n === 4) {
    // The camera drifted during settling; re-frame so the survivor and a valid ghost
    // both sit clear of the menu.
    game.cam.x = clamp(camp.x - 960, 0, WORLD_W - 1280);
    game.cam.y = clamp(camp.y - 360, 0, WORLD_H - 720);
    let ghost = null;
    for (let dx = 70; dx <= 230 && !ghost; dx += 14) {
      for (let dy = -30; dy <= 120; dy += 14) {
        const wx = camp.x + dx, wy = camp.y + dy;
        if (placementValid(game, 'wall', wx, wy)) { ghost = { x: wx, y: wy }; break; }
      }
    }
    if (ghost) game.mouse = { x: ghost.x - game.cam.x, y: ghost.y - game.cam.y };
  }
  game.mouseWorld = { x: game.cam.x + game.mouse.x, y: game.cam.y + game.mouse.y };
  game.player.aimAngle = Math.atan2(game.mouseWorld.y - game.player.y, game.mouseWorld.x - game.player.x);
  game.player.facing = Math.cos(game.player.aimAngle) >= 0 ? 1 : -1;
  updateObjective();
  updatePrompt();
  render();
  game.shotFrozen = true;
  window.__shotReady = true;
}

// ------------------------------------------------------------------ debug handle

/** A readable snapshot of the run, for play-testing tools. */
function snapshot() {
  const counts = {};
  for (const c of game.creatures) counts[c.kind] = (counts[c.kind] || 0) + 1;
  return {
    player: { x: Math.round(game.player.x), y: Math.round(game.player.y), hp: Math.round(game.player.hp), hunger: Math.round(game.player.hunger), stamina: Math.round(game.player.stamina), dead: game.player.dead },
    inv: { ...game.player.inv },
    gear: { ...game.player.gear },
    day: game.day, cycleT: Number(game.cycleT.toFixed(3)), phase: phaseAt(game.cycleT), night: game.night,
    creatures: counts,
    structures: game.structures.map((s) => s.type),
    objective: game.objective.text, objectiveIndex: game.objectiveIndex,
    stats: { ...game.stats }, craftOpen: game.ui.craftOpen, build: game.ui.build ? game.ui.build.type : null,
    prompt: game.prompt, storm: game.weather.storm, over: game.over,
  };
}

window.MUARA = {
  game, snapshot, craftRowRect,
  hotbar: { x: HOTBAR_X, y: HOTBAR_Y, slot: SLOT, gap: SLOT_GAP },
  debug: {
    setCycle(t) { game.cycleT = t; },
    give(item, n) { game.player.inv[item] = (game.player.inv[item] || 0) + n; },
    teleport(x, y) { game.player.x = x; game.player.y = y; },
  },
};

// ------------------------------------------------------------------ loop

const shotParam = Number(params.get('shot') || 0);
if (shotParam >= 1 && shotParam <= 4) stageShot(shotParam);

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (!game.shotFrozen) update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
statusEl.textContent = 'MUARA: gather by day, craft, and survive the night.';
