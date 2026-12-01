// main.js — MUARA: Pasang Surut's boot and heartbeat: input, the camera that looks
// toward the mouse, the day-night clock and the tide it drives, the objective chain,
// the render pipeline (beds, living water, y-sorted world, firelight darkness, rain,
// HUD), screenshot staging, and the debug handle tests use.

import {
  WORLD_W, WORLD_H, TILE, clamp, dist, mulberry32, createWorld, findCampSpot,
  drawTerrain, drawResource, updateResources, phaseAt, isNightAt, darknessAt, skyTintAt, CYCLE_SECONDS,
  VIEW_ZOOM, viewX, viewY, clampCamX, clampCamY,
} from './world.js';
import { tideLevelAt, tideStateAt, drawTideWater, drawWaterRing, depthAt, elevationAt } from './tide.js';
import { createSoundBank } from './audio.js';
import { createWeather, updateWeather, drawWeather } from './weather.js';
import {
  RECIPES, createInventory, craftRecipe, placeStructure, drawStructure, drawBuildGhost,
  lightSources, updateCooking, updateStructures, nearestStructure, foodCounts, placementValid,
} from './crafting.js';
import { createPlayer, updatePlayer, drawPlayer, drawMooredRaft, playerAttack, interact, gatherTarget, eatFood, useBandage } from './player.js';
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
  { text: () => 'Place your campfire on high ground — the flood drowns low fires', done: (g) => g.structures.some((s) => s.type === 'campfire') },
  { text: (g) => `At low tide, gather shells and clay from the flats (${Math.min(g.stats.tideGathered, 4)}/4)`, done: (g) => g.stats.tideGathered >= 4 },
  { text: () => 'Craft a spear (2 wood, 1 stone)', done: (g) => g.player.gear.spear },
  { text: () => 'Cook raw food at your campfire (E beside the fire)', done: (g) => g.stats.cooked >= 1 },
  { text: () => 'Build a lantern post — it shines through the flood', done: (g) => g.structures.some((s) => s.type === 'lanternpost') },
  { text: () => 'Build a stilt shelter (6 wood, 4 fiber)', done: (g) => g.structures.some((s) => s.type === 'shelter') },
  { text: () => 'Survive the night — stay in the light', done: (g) => g.stats.nightsSurvived >= 1 },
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
    cam: { x: clampCamX(camp.x - 640), y: clampCamY(camp.y - 360) },
    mouse: { x: 760, y: 340 }, mouseWorld: { x: camp.x + 120, y: camp.y },
    input: { left: false, right: false, up: false, down: false, sprint: false },
    ui: { craftOpen: false, build: null },
    objectiveIndex: 0, objective: { text: '' },
    banner: null, titleT: 5, prompt: null, cooking: null, tideAnnounced: null,
    shake: 0, over: false, shotFrozen: false, wildlifeT: 4,
    stats: { gathered: 0, woodGained: 0, tideGathered: 0, crafted: 0, built: 0, cooked: 0, kills: 0, nightsSurvived: 0 },
    minimapCanvas: null, minimapBucket: -1, lightCanvas: null,
  };
  world.tideLevel = tideLevelAt(game.cycleT);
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
    for (let i = 0; i < RECIPES.length; i++) {
      const r = craftRowRect(i);
      if (game.mouse.x >= r.x && game.mouse.x <= r.x + r.w && game.mouse.y >= r.y && game.mouse.y <= r.y + r.h) {
        craftRecipe(game, RECIPES[i].id);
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
  else if (/^Digit[1-9]$/.test(event.code) || event.code === 'Digit0' || event.code === 'Minus' || event.code === 'Equal') {
    const keyIndex = /^Digit[1-9]$/.test(event.code) ? Number(event.code.slice(5)) - 1
      : event.code === 'Digit0' ? 9 : event.code === 'Minus' ? 10 : 11;
    if (game.ui.craftOpen) craftRecipe(game, RECIPES[keyIndex].id);
    else if (keyIndex < 6) {
      game.player.selectedSlot = keyIndex;
      if (keyIndex === 3 || keyIndex === 4) eatFood(game);
      if (keyIndex === 5) useBandage(game);
    }
  }
});
window.addEventListener('keyup', (event) => {
  if (KEYMAP[event.code]) game.input[KEYMAP[event.code]] = false;
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') game.input.sprint = false;
});

// ------------------------------------------------------------------ update

/** Advance the day clock and the tide it drives; fire dawn/night and tide-turn events. */
function updateClock(dt) {
  game.wasNight = game.night;
  game.cycleT += dt / CYCLE_SECONDS;
  let newDay = false;
  if (game.cycleT >= 1) { game.cycleT -= 1; game.day++; newDay = true; }
  game.night = isNightAt(game.cycleT);
  game.world.tideLevel = tideLevelAt(game.cycleT);
  // The tide turns announce themselves once per turn.
  const level = game.world.tideLevel;
  if (level > 0.86 && game.tideAnnounced !== 'high') {
    game.tideAnnounced = 'high';
    game.showBanner('High tide', 'The flats are flooded — ground fires drown');
    game.sound.tideBell();
    statusEl.textContent = 'High tide. The flats are flooded.';
  } else if (level < 0.14 && game.tideAnnounced !== 'low') {
    game.tideAnnounced = 'low';
    game.showBanner('Low tide', 'Shells and clay lie bare on the flats');
    game.sound.tideBell();
    statusEl.textContent = 'Low tide. Shells and clay lie bare.';
  } else if (level > 0.3 && level < 0.7) {
    game.tideAnnounced = null;
  }
  if (game.night && !game.wasNight) {
    game.showBanner(`Night ${game.day}`, 'Mudlurkers hunt in the dark — stay in the light');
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
    const labels = {
      berry: 'E — Gather berries', fiber: 'E — Gather fiber', driftwood: 'E — Take driftwood',
      rock: 'E — Chip stone', fish: target.r.markedT > 0 ? 'E — Catch fish (egret-marked!)' : 'E — Catch fish',
      crab: 'E — Catch crab', hermit: 'E — Catch hermit crab', clay: 'E — Dig clay',
      shells: 'E — Gather shells', coconut: 'E — Shake coconut', feather: 'E — Take feather',
    };
    game.prompt = labels[target.kind];
    return;
  }
  const trap = nearestStructure(game, 'fishtrap', 62);
  if (trap && trap.fish > 0) { game.prompt = `E — Empty fish trap (${trap.fish} fish)`; return; }
  const barrel = nearestStructure(game, 'rainbarrel', 62);
  if (barrel) { game.prompt = barrel.water >= 1 ? 'E — Drink (+45 stamina)' : 'Rain barrel refilling…'; return; }
  const foods = foodCounts(game);
  const fire = nearestStructure(game, 'campfire', 62);
  if (fire && fire.drowned) { game.prompt = 'Fire drowned — it relights when the tide falls'; return; }
  if (fire && foods.raw > 0 && !game.cooking) { game.prompt = p.gear.pot ? 'E — Cook two portions' : 'E — Cook raw food'; return; }
  if (nearestStructure(game, 'shelter', 70) && (game.night || game.cycleT > 0.5)) { game.prompt = 'E — Sleep until dawn'; return; }
  game.prompt = null;
}

/** One simulation step. */
function update(dt) {
  game.time += dt;
  game.mouseWorld = {
    x: game.cam.x + 640 + (game.mouse.x - 640) / VIEW_ZOOM,
    y: game.cam.y + 360 + (game.mouse.y - 360) / VIEW_ZOOM,
  };
  const newDay = updateClock(dt);
  const hungerMultiplier = updateWeather(game, dt);
  updatePlayer(game, dt, hungerMultiplier);
  updateCreatures(game, dt);
  updateResources(game.world, dt, newDay);
  updateStructures(game, dt);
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
  const targetX = clampCamX(game.player.x - 640 + lookX);
  const targetY = clampCamY(game.player.y - 360 + lookY);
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
    const sx = viewX(game.cam, light.x), sy = viewY(game.cam, light.y), r = light.r * VIEW_ZOOM;
    const grad = ctx.createRadialGradient(sx, sy, 8, sx, sy, r);
    grad.addColorStop(0, 'rgba(255,170,70,0.30)');
    grad.addColorStop(1, 'rgba(255,170,70,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.2832); ctx.fill();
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
    const sx = viewX(game.cam, light.x) / 2, sy = viewY(game.cam, light.y) / 2, r = (light.r * VIEW_ZOOM) / 2;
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
  // The world is drawn through the camera zoom; everything below until the
  // matching restore uses pre-zoom coordinates (world − cam).
  ctx.translate(640, 360);
  ctx.scale(VIEW_ZOOM, VIEW_ZOOM);
  ctx.translate(-640, -360);
  drawTerrain(ctx, game.world, game.cam);
  drawTideWater(ctx, game.world, game.cam, game.time);
  // Water rings where anything stands in the flood.
  const ringFor = (x, y, rx, phase) => drawWaterRing(ctx, x - game.cam.x, y - game.cam.y + 6, rx, game.time, phase);
  for (const s of game.structures) {
    if (depthAt(game.world, s.x, s.y) > 0) ringFor(s.x, s.y, 26, s.flicker);
  }
  for (const c of game.creatures) {
    if (depthAt(game.world, c.x, c.y) > 0) ringFor(c.x, c.y, c.radius * 0.95, c.wobble);
  }
  const p = game.player;
  const playerDepth = depthAt(game.world, p.x, p.y);
  if (playerDepth > 0 && !p.gear.raft) ringFor(p.x, p.y, 20, 0);
  // The raft waits at the nearest water edge while the survivor works ashore.
  if (p.gear.raft && playerDepth <= 0) {
    let best = null, bestScore = 1e9;
    for (let a = 0; a < 16; a++) {
      for (const rr of [52, 84, 116, 150, 190]) {
        const mx = p.x + Math.cos(a * 0.3927) * rr, my = p.y + Math.sin(a * 0.3927) * rr * 0.7;
        if (depthAt(game.world, mx, my) <= 0.04) continue;
        const score = rr - (my > p.y ? 24 : 0); // prefer the near shore, south side first
        if (score < bestScore) { bestScore = score; best = { x: mx, y: my }; }
      }
    }
    if (best) drawMooredRaft(ctx, best.x - game.cam.x, best.y - game.cam.y, game.time);
  }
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
  drawBuildGhost(ctx, game);
  ctx.restore();
  // Screen-space overlays map world positions through viewX/viewY.
  ctx.save();
  if (game.shake > 0.2) ctx.translate((game.rng() - 0.5) * game.shake, (game.rng() - 0.5) * game.shake);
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
    ctx.beginPath(); ctx.arc(viewX(game.cam, pt.x), viewY(game.cam, pt.y), 3.4, 0, 6.2832); ctx.fill();
    ctx.globalAlpha = 1;
  }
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
  game.cam.x = clampCamX(camp.x - 640);
  game.cam.y = clampCamY(camp.y - 360);
  game.titleT = 0;
  // Tide-aware placement helpers: depth at a given water level, nearest tile
  // matching a depth/elevation test, and a cover-spot search that wants a
  // flooded frame with dry high ground for the fire.
  const depthAtLevel = (x, y, level) => level - elevationAt(game.world, x, y);
  const findNear = (ax, ay, maxDist, pred, bias) => {
    let best = null, bestScore = 1e9;
    const tx0 = Math.max(0, Math.floor((ax - maxDist) / TILE)), tx1 = Math.min(59, Math.floor((ax + maxDist) / TILE));
    const ty0 = Math.max(0, Math.floor((ay - maxDist) / TILE)), ty1 = Math.min(39, Math.floor((ay + maxDist) / TILE));
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let ty = ty0; ty <= ty1; ty++) {
        const x = tx * TILE + TILE / 2, y = ty * TILE + TILE / 2;
        const d = dist(ax, ay, x, y);
        if (d > maxDist) continue;
        if (!pred(elevationAt(game.world, x, y), x, y)) continue;
        const score = d + (bias ? bias(x, y) : 0);
        if (score < bestScore) { bestScore = score; best = { x, y }; }
      }
    }
    return best;
  };
  const findCoverSpot = (level) => {
    let best = null, bestScore = -1e9;
    for (let tx = 2; tx < 58; tx++) {
      for (let ty = 2; ty < 38; ty++) {
        const x = tx * TILE + TILE / 2, y = ty * TILE + TILE / 2;
        let flooded = 0, total = 0;
        for (let sx = tx - 11; sx <= tx + 11; sx += 2) {
          for (let sy = ty - 6; sy <= ty + 6; sy += 2) {
            if (sx < 0 || sy < 0 || sx > 59 || sy > 39) continue;
            total++;
            if (depthAtLevel(sx * TILE + 20, sy * TILE + 20, level) > 0.02) flooded++;
          }
        }
        const frac = total ? flooded / total : 0;
        // Aim for a frame that is mostly flood: the camp must read as an
        // island in high water, not as dry land with puddles.
        let score = -Math.abs(frac - 0.52) * 70;
        if (findNear(x, y, 220, (e) => e > 0.9)) score += 14; else score -= 30;
        if (findNear(x, y, 320, (e) => { const d = level - e; return d > 0.15 && d < 0.75; })) score += 8;
        if (findNear(x, y, 360, (e) => level - e > 0.8)) score += 6;
        score += depthAtLevel(x, y, level) <= 0 ? 8 : -10;
        score -= dist(camp.x, camp.y, x, y) * 0.008;
        if (score > bestScore) { bestScore = score; best = { x, y }; }
      }
    }
    return best;
  };
  const put = (type, spot, extra = {}) => {
    if (!spot) return null;
    const hp = { campfire: 60, shelter: 140, wall: 90, gate: 70, lanternpost: 80, fishtrap: 50, rainbarrel: 70 }[type];
    const s = { type, x: spot.x, y: spot.y, hp, maxHp: hp, flicker: 1.3, ...extra };
    game.structures.push(s);
    return s;
  };
  let anchor = null;
  if (n === 1) { // COVER: high tide at golden dusk, the stilt camp ringed by flood water
    game.cycleT = 0.60; game.day = 1;
    const L = tideLevelAt(0.60); // 1.0 — full high tide
    anchor = findCoverSpot(L);
    // The survivor stands on the lowest dry patch in reach — a spit the
    // flood laps on every side — so the water visibly rings the stance.
    const stance = findNear(anchor.x, anchor.y, 150, (e) => L - e <= 0, (x, y) => elevationAt(game.world, x, y) * 90) || anchor;
    p.x = stance.x; p.y = stance.y;
    // Everything is placed relative to the survivor's stance so the whole camp
    // reads inside the frame: fire low-left, shelter upper-left, palisade right.
    // The fire keeps its dry high ground but hugs the waterline, and the
    // shelter's stilts stand IN the flood — the cover's whole story.
    const fire = put('campfire', findNear(p.x - 115, p.y + 55, 220, (e) => e > 0.9, (x, y) => elevationAt(game.world, x, y) * 70), { drowned: false });
    const shelter = put('shelter', findNear(p.x - 185, p.y - 95, 220, (e) => { const d = L - e; return d > 0.05 && d < 0.4; })
      || findNear(p.x - 185, p.y - 95, 220, (e) => { const d = L - e; return d > -0.15 && d < 0.45; }));
    if (fire) put('lanternpost', findNear(fire.x + 75, fire.y - 45, 140, (e) => L - e < 0.8));
    const wall = put('wall', findNear(p.x + 175, p.y + 35, 150, (e) => L - e < 0.8));
    if (wall) put('gate', findNear(wall.x + 58, wall.y + 10, 110, (e) => L - e < 0.8));
    // The fish trap must sit in shallows the camera can actually see, clear of
    // the title card and the shelter.
    let trapSpot = null, trapScore = 1e9;
    for (let tx = 0; tx < 60; tx++) {
      for (let ty = 0; ty < 40; ty++) {
        const x = tx * TILE + TILE / 2, y = ty * TILE + TILE / 2;
        if (x < p.x - 330 || x > p.x + 430 || y < p.y - 170 || y > p.y + 150) continue;
        const d = L - elevationAt(game.world, x, y);
        if (d <= 0.15 || d >= 0.78) continue;
        const sx = 640 + (x - p.x - 86) * 1.4, sy = 360 + (y - p.y - 50) * 1.4;
        if (sx > 440 && sx < 840 && sy > 70 && sy < 215) continue; // title card zone
        const score = dist(p.x + 210, p.y - 90, x, y) + (x < p.x ? 260 : 0);
        if (score < trapScore) { trapScore = score; trapSpot = { x, y }; }
      }
    }
    put('fishtrap', trapSpot || findNear(p.x + 210, p.y - 90, 340, (e) => { const d = L - e; return d > 0.2 && d < 0.7; }), { fish: 2, trapT: 0 });
    if (shelter) put('rainbarrel', findNear(shelter.x + 50, shelter.y + 70, 130, (e) => L - e < 0.5), { water: 1, refillT: 0 });
    Object.assign(p.inv, { wood: 8, stone: 5, fiber: 6, berries: 4, crabCooked: 2, fishCooked: 1, meatRaw: 1, bandage: 1, shells: 3, clay: 2, coconut: 1, feather: 1 });
    p.gear.spear = true; p.gear.torch = true; p.gear.pot = true; p.gear.raft = true;
    p.hp = 84; p.hunger = 66; p.stamina = 80; p.selectedSlot = 4;
    game.stats.woodGained = 12; game.stats.tideGathered = 7; game.stats.crafted = 9; game.stats.built = 7; game.stats.cooked = 3;
    game.objectiveIndex = 8;
    game.cam.x = clampCamX(p.x - 554);
    game.cam.y = clampCamY(p.y - 410);
    game.mouse = { x: 920, y: 360 };
    game.titleT = 4;
  } else if (n === 2) { // Low tide morning: clay and shells bare on the flats, storm overhead
    game.cycleT = 0.24; game.day = 1;
    const L = tideLevelAt(0.24); // ~0.18 — the flats lie open
    let clay = null, bestScore = -1e9;
    for (const r of game.world.resources) {
      if (r.type !== 'claybed' || depthAtLevel(r.x, r.y, L) > 0) continue;
      let score = -dist(camp.x, camp.y, r.x, r.y) * 0.01;
      for (const o of game.world.resources) {
        const d = dist(r.x, r.y, o.x, o.y);
        if (o.type === 'shellbed' && d < 300) score += 10;
        if (o.type === 'fishspot' && d < 360) score += 8;
        if (o.type === 'berry' && d < 300) score += 3;
      }
      if (score > bestScore) { bestScore = score; clay = r; }
    }
    anchor = { x: clay.x, y: clay.y };
    p.x = clay.x - 46; p.y = clay.y + 36;
    game.cam.x = clampCamX(clay.x - 640);
    game.cam.y = clampCamY(clay.y - 330);
    Object.assign(p.inv, { wood: 2, stone: 1, fiber: 2, berries: 2, clay: 2, shells: 1 });
    p.hp = 100; p.hunger = 88; p.stamina = 92;
    game.stats.woodGained = 5; game.stats.tideGathered = 2;
    game.objectiveIndex = 3;
    game.mouse = { x: viewX(game.cam, clay.x), y: viewY(game.cam, clay.y) };
    // A squall is overhead: the storm system fills the frame with rain as the
    // scene settles, and its banner goes up with the final pose below.
    game.weather.storm = true;
    game.weather.stormT = 40;
    game.weather.rain = [];
  } else if (n === 3) { // Night flood tide: lantern posts and firelight hold the camp
    game.cycleT = 0.78; game.day = 2; game.stats.nightsSurvived = 1;
    const L = tideLevelAt(0.78); // ~0.72 — the night water is up
    anchor = findCoverSpot(L);
    const stance = findNear(anchor.x, anchor.y, 150, (e) => L - e <= 0) || anchor;
    p.x = stance.x; p.y = stance.y;
    // The survivor stands in front of the fire with the shelter behind-left, so
    // nobody hides behind a roof: fire, lanterns and gate all read at a glance.
    const clearOfPalms = (x, y) => !game.world.resources.some((r) => (r.type === 'palm' || r.type === 'mangrove') && dist(x, y, r.x, r.y) < 56);
    const fire = put('campfire', findNear(p.x - 130, p.y + 30, 210, (e, x, y) => e > 0.85 && clearOfPalms(x, y)), { drowned: false });
    if (fire) put('lanternpost', findNear(fire.x - 65, fire.y + 35, 130, (e) => L - e < 0.8));
    put('lanternpost', findNear(p.x + 155, p.y - 45, 140, (e) => L - e < 0.8));
    put('shelter', findNear(p.x - 195, p.y - 115, 220, (e) => { const d = L - e; return d > -0.15 && d < 0.45; }));
    put('gate', findNear(p.x + 215, p.y + 45, 150, (e) => L - e < 0.8));
    Object.assign(p.inv, { wood: 5, stone: 3, fiber: 4, berries: 3, crabCooked: 1, fishRaw: 1, bandage: 1, shells: 2, clay: 1 });
    p.gear.spear = true; p.gear.torch = true; p.gear.pot = true;
    p.hp = 55; p.hunger = 47; p.stamina = 70; p.selectedSlot = 4;
    game.stats.woodGained = 16; game.stats.tideGathered = 9; game.stats.crafted = 8; game.stats.built = 6; game.stats.cooked = 4; game.stats.kills = 2;
    game.objectiveIndex = 9;
    game.cam.x = clampCamX(p.x - 583);
    game.cam.y = clampCamY(p.y - 403);
    game.mouse = { x: 940, y: 330 };
    game.showBanner('Night 2', 'Stay in the light');
    game.banner.t = 0.4;
  } else if (n === 4) { // Crafting: twelve recipes open, survivor and lantern ghost beside the menu
    game.cycleT = 0.36; game.day = 1;
    const L = tideLevelAt(0.36);
    // Anchor the scene on a dry tile far enough east that the camera never
    // clamps: the survivor must land in the clear strip right of the menu.
    const stance = findNear(1604, 794, 260, (e) => L - e <= 0) || camp;
    p.x = stance.x; p.y = stance.y;
    anchor = stance;
    put('campfire', findNear(p.x + 7, p.y + 80, 120, (e) => L - e <= 0.12), { drowned: false, flicker: 2.1 });
    Object.assign(p.inv, { wood: 9, stone: 4, fiber: 7, berries: 3, crabRaw: 2, shells: 2, clay: 3, feather: 1, coconut: 1 });
    p.hp = 96; p.hunger = 74; p.stamina = 88;
    game.stats.woodGained = 11; game.stats.tideGathered = 5; game.stats.crafted = 2; game.stats.built = 1;
    game.objectiveIndex = 4;
    game.ui.craftOpen = true;
    game.ui.build = { type: 'lanternpost' };
    // Frame the survivor low in the strip right of the menu, head clear of
    // the tide gauge, with the ghost beside them and the fire at their feet.
    game.cam.x = clampCamX(p.x - 997);
    game.cam.y = clampCamY(p.y - 499);
    let ghost = null;
    for (let dy = -32; dy <= 8 && !ghost; dy += 6) {
      for (let dx = 50; dx <= 82; dx += 6) {
        const wx = p.x + dx, wy = p.y + dy;
        if (!placementValid(game, 'lanternpost', wx, wy)) continue;
        const sx = viewX(game.cam, wx), labelY = viewY(game.cam, wy) - 73;
        if (sx < 1150 || sx > 1220 || labelY < 405 || labelY > 505) continue;
        ghost = { x: wx, y: wy }; break;
      }
    }
    if (ghost) game.mouse = { x: viewX(game.cam, ghost.x), y: viewY(game.cam, ghost.y) };
  }
  // Settle the scene with fixed steps, then pose the final beats and freeze.
  for (let i = 0; i < 40; i++) update(1 / 60);
  if (n === 1) {
    // Dusk has not turned to night yet, so the staged hunters are placed after
    // settling, wading in the flood: a telegraphing lurker mid-right, the tide
    // brute at the lower-right edge, a jellyfish glowing in the channel.
    const L = tideLevelAt(game.cycleT);
    // Frame the survivor large at (520, 430), clear of the title card above.
    game.cam.x = clampCamX(p.x - 554);
    game.cam.y = clampCamY(p.y - 410);
    game.creatures = [];
    // Both hunters wade in honest shallows (bodies above the surface, rings
    // at their feet) rather than vanishing into the deep channel.
    const lurkerSpot = findNear(p.x + 255, p.y - 15, 150, (e) => { const d = L - e; return d > 0.12 && d < 0.75; })
      || findNear(p.x + 255, p.y - 15, 150, (e) => L - e > 0.05) || { x: p.x + 255, y: p.y - 15 };
    const lurker = createCreature('mudlurker', lurkerSpot.x, lurkerSpot.y);
    lurker.state = 'telegraph'; lurker.stateT = 0.3; lurker.telegraphT = 0.65;
    const bruteSpot = findNear(p.x + 295, p.y + 85, 170, (e) => { const d = L - e; return d > 0.15 && d < 0.85; })
      || findNear(p.x + 295, p.y + 85, 170, (e) => L - e > 0.1) || { x: p.x + 295, y: p.y + 85 };
    const brute = createCreature('tidebrute', bruteSpot.x, bruteSpot.y);
    brute.state = 'stalk';
    game.creatures.push(lurker, brute);
    // The jellyfish glows in a deep channel the camera can see.
    let jellySpot = null, jellyScore = 1e9;
    for (let tx = 0; tx < 60; tx++) {
      for (let ty = 0; ty < 40; ty++) {
        const x = tx * TILE + TILE / 2, y = ty * TILE + TILE / 2;
        if (x < p.x - 330 || x > p.x + 430 || y < p.y - 170 || y > p.y + 150) continue;
        if (L - elevationAt(game.world, x, y) <= 0.8) continue;
        const score = dist(p.x - 240, p.y + 120, x, y);
        if (score < jellyScore) { jellyScore = score; jellySpot = { x, y }; }
      }
    }
    if (!jellySpot) jellySpot = findNear(p.x, p.y, 420, (e) => L - e > 0.8);
    if (jellySpot) game.creatures.push(createCreature('jellyfish', jellySpot.x, jellySpot.y));
    const crabSpot = findNear(p.x - 200, p.y + 60, 130, (e) => L - e <= 0);
    if (crabSpot) game.creatures.push(createCreature('crab', crabSpot.x, crabSpot.y));
    game.mouse = { x: viewX(game.cam, lurker.x), y: viewY(game.cam, lurker.y) };
    game.titleT = 4;
    // The high-tide banner fired during settling and its text peeked out
    // from behind the title card: the cover carries the card alone.
    game.banner = null;
    game.tideAnnounced = 'high';
  }
  if (n === 2) {
    game.player.swingT = 0.17;
    game.player.swingCooldown = 0.3;
    game.addPopup(anchor.x, anchor.y - 40, '+2 Clay', '#e8c96a');
    game.sparkle(game.player.x + 30, game.player.y - 26, '#a7f3a0');
    // The egret wades at its fishing spot and a hermit crab picks over the shells.
    game.creatures = game.creatures.filter((c) => c.kind !== 'egret' && c.kind !== 'hermitcrab');
    let fishspot = null, shellbed = null, bestD = 1e9, bestS = 1e9;
    for (const r of game.world.resources) {
      const d = dist(anchor.x, anchor.y, r.x, r.y);
      if (r.type === 'fishspot' && d < bestD) { bestD = d; fishspot = r; }
      if (r.type === 'shellbed' && d < bestS) { bestS = d; shellbed = r; }
    }
    if (fishspot) game.creatures.push(createCreature('egret', fishspot.x + 30, fishspot.y + 24));
    if (shellbed) game.creatures.push(createCreature('hermitcrab', shellbed.x + 26, shellbed.y + 18));
    game.showBanner('Storm rolling in', 'Hunger falls faster in the rain');
    game.banner.t = 0.4;
  }
  if (n === 3) {
    const L = tideLevelAt(game.cycleT);
    game.cam.x = clampCamX(p.x - 583);
    game.cam.y = clampCamY(p.y - 403);
    game.creatures = [];
    const l1Spot = findNear(p.x + 285, p.y - 35, 160, (e) => L - e > 0.05) || { x: p.x + 285, y: p.y - 35 };
    const l1 = createCreature('mudlurker', l1Spot.x, l1Spot.y);
    l1.state = 'telegraph'; l1.stateT = 0.35; l1.telegraphT = 0.65;
    const l2Spot = findNear(p.x - 265, p.y - 95, 160, (e) => L - e > 0.05) || { x: p.x - 265, y: p.y - 95 };
    const l2 = createCreature('mudlurker', l2Spot.x, l2Spot.y);
    l2.state = 'stalk';
    const bruteSpot = findNear(p.x + 330, p.y + 140, 170, (e) => L - e > 0.1) || { x: p.x + 330, y: p.y + 140 };
    const brute = createCreature('tidebrute', bruteSpot.x, bruteSpot.y);
    brute.state = 'stalk';
    game.creatures.push(l1, l2, brute);
    const jellySpot = findNear(p.x - 260, p.y + 95, 210, (e) => L - e > 0.8) || findNear(p.x, p.y, 420, (e) => L - e > 0.8);
    if (jellySpot) game.creatures.push(createCreature('jellyfish', jellySpot.x, jellySpot.y));
    game.mouse = { x: viewX(game.cam, l1.x), y: viewY(game.cam, l1.y) };
    game.showBanner('Night 2', 'Stay in the light');
    game.banner.t = 0.4;
  }
  if (n === 4) {
    // The camera drifted during settling; re-frame so the survivor stands
    // low in the strip right of the menu, head clear of the tide gauge,
    // with the lantern ghost beside them, label clear of every panel.
    game.cam.x = clampCamX(p.x - 997);
    game.cam.y = clampCamY(p.y - 499);
    let ghost = null;
    for (let dy = -32; dy <= 8 && !ghost; dy += 6) {
      for (let dx = 50; dx <= 82; dx += 6) {
        const wx = p.x + dx, wy = p.y + dy;
        if (!placementValid(game, 'lanternpost', wx, wy)) continue;
        const sx = viewX(game.cam, wx), labelY = viewY(game.cam, wy) - 73;
        if (sx < 1150 || sx > 1220 || labelY < 405 || labelY > 505) continue;
        ghost = { x: wx, y: wy }; break;
      }
    }
    if (ghost) game.mouse = { x: viewX(game.cam, ghost.x), y: viewY(game.cam, ghost.y) };
  }
  game.mouseWorld = {
    x: game.cam.x + 640 + (game.mouse.x - 640) / VIEW_ZOOM,
    y: game.cam.y + 360 + (game.mouse.y - 360) / VIEW_ZOOM,
  };
  game.player.aimAngle = Math.atan2(game.mouseWorld.y - game.player.y, game.mouseWorld.x - game.player.x);
  game.player.facing = Math.cos(game.player.aimAngle) >= 0 ? 1 : -1;
  updateObjective();
  updatePrompt();
  if (n === 1) game.prompt = null; // the cover stays clean of prompts
  if (n === 4) game.prompt = null; // the ghost's own label speaks; a prompt would slide under the menu
  render();
  game.shotFrozen = true;
  window.__shotReady = true;
}

// ------------------------------------------------------------------ debug handle

/** A readable snapshot of the run, for play-testing tools. */
function snapshot() {
  const counts = {};
  for (const c of game.creatures) counts[c.kind] = (counts[c.kind] || 0) + 1;
  const tide = tideStateAt(game.cycleT);
  return {
    player: { x: Math.round(game.player.x), y: Math.round(game.player.y), hp: Math.round(game.player.hp), hunger: Math.round(game.player.hunger), stamina: Math.round(game.player.stamina), dead: game.player.dead, depth: Number(depthAt(game.world, game.player.x, game.player.y).toFixed(2)), stingT: Number(game.player.stingT.toFixed(2)) },
    inv: { ...game.player.inv },
    gear: { ...game.player.gear },
    day: game.day, cycleT: Number(game.cycleT.toFixed(3)), phase: phaseAt(game.cycleT), night: game.night,
    tide: { level: Number(tide.level.toFixed(3)), label: tide.label, rising: tide.rising },
    creatures: counts,
    structures: game.structures.map((s) => s.type),
    structureDetail: game.structures.map((s) => ({ type: s.type, x: Math.round(s.x), y: Math.round(s.y), hp: s.hp, drowned: !!s.drowned, fish: s.fish || 0, water: s.water === undefined ? null : Number(s.water.toFixed(2)) })),
    objective: game.objective.text, objectiveIndex: game.objectiveIndex,
    stats: { ...game.stats }, craftOpen: game.ui.craftOpen, build: game.ui.build ? game.ui.build.type : null,
    prompt: game.prompt, storm: game.weather.storm, over: game.over,
  };
}

window.MUARA = {
  game, snapshot, craftRowRect,
  hotbar: { x: HOTBAR_X, y: HOTBAR_Y, slot: SLOT, gap: SLOT_GAP },
  debug: {
    setCycle(t) { game.cycleT = t; game.world.tideLevel = tideLevelAt(t); },
    give(item, n) { game.player.inv[item] = (game.player.inv[item] || 0) + n; },
    teleport(x, y) { game.player.x = x; game.player.y = y; },
    spawn(kind, x, y) { const c = createCreature(kind, x, y); game.creatures.push(c); return c.kind; },
    place(type, x, y) {
      const hp = { campfire: 60, shelter: 140, wall: 90, gate: 70, lanternpost: 80, fishtrap: 50, rainbarrel: 70 }[type] || 60;
      const s = { type, x, y, hp, maxHp: hp, flicker: 1.1 };
      if (type === 'campfire') s.drowned = false;
      if (type === 'fishtrap') { s.fish = 0; s.trapT = 0; }
      if (type === 'rainbarrel') { s.water = 1; s.refillT = 0; }
      game.structures.push(s);
      return game.structures.length;
    },
    canPlace(type, x, y) { return placementValid(game, type, x, y); },
    depthAt(x, y) { return depthAt(game.world, x, y); },
    resources(type) { return game.world.resources.filter((r) => r.type === type).map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), amount: r.amount, markedT: r.markedT || 0 })); },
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
statusEl.textContent = 'MUARA: Pasang Surut — ride the tide, craft, and survive the night.';
