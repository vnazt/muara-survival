// crafting.js — gathering turned into safety: the inventory, the six recipes, build mode
// with its ghost preview, the structures themselves (campfire, wall, stilt shelter),
// cooking raw food over a fire, and sleeping through the night.

import { clamp, dist, isDeepWater } from './world.js';

/** Every carryable thing, with the icon kind the HUD draws for it. */
export const ITEM_INFO = {
  wood:       { name: 'Wood',        icon: 'wood' },
  stone:      { name: 'Stone',       icon: 'stone' },
  fiber:      { name: 'Fiber',       icon: 'fiber' },
  berries:    { name: 'Berries',     icon: 'berries' },
  crabRaw:    { name: 'Raw crab',    icon: 'crab' },
  crabCooked: { name: 'Cooked crab', icon: 'crab' },
  fishRaw:    { name: 'Raw fish',    icon: 'fish' },
  fishCooked: { name: 'Cooked fish', icon: 'fish' },
  meatRaw:    { name: 'Raw meat',    icon: 'meat' },
  meatCooked: { name: 'Cooked meat', icon: 'meat' },
  bandage:    { name: 'Bandage',     icon: 'bandage' },
};

/** The six recipes. Placeables enter build mode; gear equips at once; a bandage is carried. */
export const RECIPES = [
  { id: 'campfire', name: 'Campfire',      cost: { wood: 3, stone: 2 }, placeable: true,  icon: 'campfire', desc: 'Cook food · firelight repels night creatures' },
  { id: 'spear',    name: 'Spear',         cost: { wood: 2, stone: 1 }, placeable: false, icon: 'spear',    desc: 'Harder hits, longer reach, sure fishing' },
  { id: 'torch',    name: 'Torch',         cost: { wood: 1, fiber: 1 }, placeable: false, icon: 'torch',    desc: 'Your own light · lurkers keep their distance' },
  { id: 'wall',     name: 'Palisade wall', cost: { wood: 2 },           placeable: true,  icon: 'wall',     desc: 'Blocks creatures · they must chew through' },
  { id: 'shelter',  name: 'Stilt shelter', cost: { wood: 6, fiber: 4 }, placeable: true,  icon: 'shelter',  desc: 'Sleep at it to skip the night' },
  { id: 'bandage',  name: 'Bandage',       cost: { fiber: 2 },          placeable: false, icon: 'bandage',  desc: 'Restores 35 health when used (H)' },
];

/** A fresh empty inventory. */
export function createInventory() {
  return { wood: 0, stone: 0, fiber: 0, berries: 0, crabRaw: 0, crabCooked: 0, fishRaw: 0, fishCooked: 0, meatRaw: 0, meatCooked: 0, bandage: 0 };
}

/** Add (or remove, with a negative n) an item, never below zero. */
export function addItem(game, item, n) {
  game.player.inv[item] = Math.max(0, (game.player.inv[item] || 0) + n);
}

/** How many of an item the player carries. */
export function itemCount(game, item) { return game.player.inv[item] || 0; }

/** Cooked and raw food totals for the hotbar's food slot. */
export function foodCounts(game) {
  const inv = game.player.inv;
  return {
    cooked: inv.crabCooked + inv.fishCooked + inv.meatCooked,
    raw: inv.crabRaw + inv.fishRaw + inv.meatRaw,
  };
}

/** True when the player can pay a recipe's cost. */
export function canAfford(game, recipe) {
  return Object.entries(recipe.cost).every(([item, n]) => itemCount(game, item) >= n);
}

/** Craft a recipe by id: pay the cost, then equip, carry, or enter build mode. */
export function craftRecipe(game, recipeId) {
  const recipe = RECIPES.find((r) => r.id === recipeId);
  if (!recipe || !canAfford(game, recipe)) { game.sound.hurt(); return false; }
  if (recipeId === 'spear' && game.player.gear.spear) return false;
  if (recipeId === 'torch' && game.player.gear.torch) return false;
  for (const [item, n] of Object.entries(recipe.cost)) addItem(game, item, -n);
  game.stats.crafted++;
  game.sound.craft();
  if (recipe.placeable) {
    game.ui.build = { type: recipe.id };
    game.ui.craftOpen = false;
    game.addPopup(game.player.x, game.player.y - 46, `Place the ${recipe.name.toLowerCase()}`, '#ffe9a8');
  } else if (recipeId === 'spear') {
    game.player.gear.spear = true;
    game.addPopup(game.player.x, game.player.y - 46, 'Spear equipped', '#ffe9a8');
  } else if (recipeId === 'torch') {
    game.player.gear.torch = true;
    game.addPopup(game.player.x, game.player.y - 46, 'Torch lit', '#ffd27a');
  } else if (recipeId === 'bandage') {
    addItem(game, 'bandage', 1);
    game.addPopup(game.player.x, game.player.y - 46, '+1 Bandage', '#c8f7c5');
  }
  game.sparkle(game.player.x, game.player.y - 20, '#ffe9a8');
  return true;
}

/** Whether a structure may stand at a world position. */
export function placementValid(game, type, x, y) {
  if (x < 30 || y < 30 || x > 2370 || y > 1570) return false;
  if (isDeepWater(game.world, x, y)) return false;
  if (dist(x, y, game.player.x, game.player.y) > 240) return false;
  for (const s of game.structures) if (dist(x, y, s.x, s.y) < 52) return false;
  for (const r of game.world.resources) {
    if (r.type === 'mangrove' && r.hp > 0 && dist(x, y, r.x, r.y) < 34) return false;
    if (r.type === 'rock' && dist(x, y, r.x, r.y) < 30) return false;
  }
  return true;
}

/** Place the structure build mode is holding, if the ghost spot is valid. */
export function placeStructure(game) {
  const build = game.ui.build;
  if (!build) return false;
  const { x, y } = game.mouseWorld;
  if (!placementValid(game, build.type, x, y)) { game.sound.hurt(); return false; }
  const hp = build.type === 'wall' ? 90 : build.type === 'shelter' ? 140 : 60;
  game.structures.push({ type: build.type, x, y, hp, maxHp: hp, flicker: game.rng() * 6.28 });
  game.ui.build = null;
  game.stats.built++;
  game.sound.place();
  game.sparkle(x, y - 14, '#ffe9a8');
  game.addPopup(x, y - 40, build.type === 'campfire' ? 'Campfire lit' : build.type === 'wall' ? 'Wall built' : 'Shelter built', '#ffe9a8');
  return true;
}

/** The nearest structure of a type within reach, or null. */
export function nearestStructure(game, type, range) {
  let best = null, bestD = range;
  for (const s of game.structures) {
    if (s.type !== type) continue;
    const d = dist(game.player.x, game.player.y, s.x, s.y);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

/** Light sources for the night: every campfire, the torch, and a faint glow on the player. */
export function lightSources(game) {
  const lights = [];
  for (const s of game.structures) {
    if (s.type === 'campfire') lights.push({ x: s.x, y: s.y - 6, r: 218 + Math.sin(game.time * 9 + s.flicker) * 10, strong: true });
  }
  if (game.player.gear.torch) lights.push({ x: game.player.x, y: game.player.y - 18, r: 132, strong: false });
  lights.push({ x: game.player.x, y: game.player.y - 14, r: 52, strong: false });
  return lights;
}

/** True when a point is inside a campfire's creature-repelling light. */
export function inFirelight(game, x, y) {
  for (const s of game.structures) {
    if (s.type === 'campfire' && dist(x, y, s.x, s.y) < 205) return true;
  }
  return false;
}

/** Start cooking one raw item at a nearby campfire; returns false when nothing can cook. */
export function startCooking(game) {
  const fire = nearestStructure(game, 'campfire', 62);
  if (!fire || game.cooking) return false;
  const pairs = [['crabRaw', 'crabCooked'], ['fishRaw', 'fishCooked'], ['meatRaw', 'meatCooked']];
  for (const [raw, cooked] of pairs) {
    if (itemCount(game, raw) > 0) {
      game.cooking = { t: 0, need: 2.0, raw, cooked, fire };
      return true;
    }
  }
  return false;
}

/** Advance cooking; a finished item pops with a chime. */
export function updateCooking(game, dt) {
  if (!game.cooking) return;
  const c = game.cooking;
  if (dist(game.player.x, game.player.y, c.fire.x, c.fire.y) > 80) { game.cooking = null; return; }
  c.t += dt;
  if (c.t >= c.need) {
    addItem(game, c.raw, -1);
    addItem(game, c.cooked, 1);
    game.stats.cooked++;
    game.sound.cookDone();
    game.addPopup(c.fire.x, c.fire.y - 44, `+1 ${ITEM_INFO[c.cooked].name}`, '#ffd27a');
    game.sparkle(c.fire.x, c.fire.y - 16, '#ffb35c');
    game.cooking = null;
  }
}

/** Sleep at a stilt shelter: dawn comes at once, at the price of hunger. */
export function sleepAtShelter(game) {
  const shelter = nearestStructure(game, 'shelter', 70);
  if (!shelter) return false;
  game.cycleT = 0.03;
  game.day++;
  game.stats.nightsSurvived++;
  game.player.hunger = clamp(game.player.hunger - 18, 0, 100);
  game.player.hp = clamp(game.player.hp + 12, 0, 100);
  game.creatures = game.creatures.filter((c) => c.kind === 'crab' || c.kind === 'boar');
  game.showBanner(`Day ${game.day}`, 'You slept under the thatch until dawn');
  game.sound.dawnChime();
  return true;
}

// ------------------------------------------------------------------ structure art

/** Draw a built structure at screen position (sx, sy). */
export function drawStructure(ctx, s, sx, sy, time) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1.3, 1.3);
  sx = 0; sy = 0;
  if (s.type === 'campfire') drawCampfire(ctx, s, sx, sy, time);
  else if (s.type === 'wall') drawWall(ctx, s, sx, sy);
  else if (s.type === 'shelter') drawShelter(ctx, s, sx, sy);
  if (s.hp < s.maxHp) { // damage cracks show as a small health tick
    ctx.fillStyle = 'rgba(30,20,10,0.65)';
    ctx.fillRect(sx - 18, sy - 58, 36, 5);
    ctx.fillStyle = '#e8c96a';
    ctx.fillRect(sx - 17, sy - 57, 34 * (s.hp / s.maxHp), 3);
  }
  ctx.restore();
}

function drawCampfire(ctx, s, sx, sy, time) {
  ctx.fillStyle = 'rgba(60,40,20,0.3)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 6, 30, 9, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#8d97a3';
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * 6.2832;
    ctx.beginPath(); ctx.arc(sx + Math.cos(a) * 20, sy + Math.sin(a) * 8 + 2, 5.5, 0, 6.2832); ctx.fill();
  }
  ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx - 13, sy + 3); ctx.lineTo(sx + 12, sy - 3); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx - 11, sy - 4); ctx.lineTo(sx + 13, sy + 3); ctx.stroke();
  const flick = Math.sin(time * 11 + s.flicker) * 2 + Math.sin(time * 23 + s.flicker * 2) * 1.2;
  const flame = (w, h, colour) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(sx - w, sy + 2);
    ctx.quadraticCurveTo(sx - w * 0.4, sy - h * 0.55, sx + flick * 0.5, sy - h);
    ctx.quadraticCurveTo(sx + w * 0.5, sy - h * 0.5, sx + w, sy + 2);
    ctx.quadraticCurveTo(sx, sy + 6, sx - w, sy + 2);
    ctx.fill();
  };
  flame(11, 30 + flick, '#f97316');
  flame(7, 21 + flick * 0.7, '#fbbf24');
  flame(3.6, 12 + flick * 0.5, '#fef3c7');
  ctx.fillStyle = 'rgba(255,190,90,0.20)';
  ctx.beginPath(); ctx.arc(sx, sy - 8, 34 + flick, 0, 6.2832); ctx.fill();
}

function drawWall(ctx, s, sx, sy) {
  ctx.fillStyle = 'rgba(60,40,20,0.28)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 8, 30, 8, 0, 0, 6.2832); ctx.fill();
  for (let i = -2; i <= 2; i++) {
    const x = sx + i * 11;
    ctx.fillStyle = i % 2 ? '#8a6238' : '#7a5636';
    ctx.fillRect(x - 5, sy - 34 + Math.abs(i) * 2, 10, 40 - Math.abs(i) * 2);
    ctx.beginPath();
    ctx.moveTo(x - 5, sy - 34 + Math.abs(i) * 2); ctx.lineTo(x, sy - 42 + Math.abs(i) * 2); ctx.lineTo(x + 5, sy - 34 + Math.abs(i) * 2);
    ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = '#c9a876'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(sx - 26, sy - 22); ctx.lineTo(sx + 26, sy - 22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx - 26, sy - 8); ctx.lineTo(sx + 26, sy - 8); ctx.stroke();
}

function drawShelter(ctx, s, sx, sy) {
  ctx.fillStyle = 'rgba(40,60,30,0.28)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 12, 52, 13, 0, 0, 6.2832); ctx.fill();
  // Stilts and platform.
  ctx.fillStyle = '#6b4a2f';
  for (const dx of [-34, -12, 12, 34]) ctx.fillRect(sx + dx - 3, sy - 26, 6, 38);
  ctx.fillStyle = '#8a6238';
  ctx.fillRect(sx - 46, sy - 32, 92, 8);
  // Ladder.
  ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(sx + 30, sy - 26); ctx.lineTo(sx + 38, sy + 12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx + 40, sy - 26); ctx.lineTo(sx + 48, sy + 12); ctx.stroke();
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(sx + 32 + i * 3, sy - 16 + i * 9); ctx.lineTo(sx + 42 + i * 3, sy - 16 + i * 9); ctx.stroke();
  }
  // Back wall and thatch roof.
  ctx.fillStyle = '#a97c50';
  ctx.fillRect(sx - 40, sy - 62, 80, 30);
  ctx.strokeStyle = 'rgba(90,64,38,0.6)'; ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(sx - 40, sy - 56 + i * 7); ctx.lineTo(sx + 40, sy - 56 + i * 7); ctx.stroke(); }
  ctx.fillStyle = '#d9a84e';
  ctx.beginPath();
  ctx.moveTo(sx - 54, sy - 58); ctx.lineTo(sx, sy - 88); ctx.lineTo(sx + 54, sy - 58);
  ctx.lineTo(sx + 46, sy - 52); ctx.lineTo(sx, sy - 78); ctx.lineTo(sx - 46, sy - 52);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(150,100,30,0.55)'; ctx.lineWidth = 2;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath(); ctx.moveTo(sx + i * 13, sy - 80 + Math.abs(i) * 5); ctx.lineTo(sx + i * 15, sy - 57); ctx.stroke();
  }
  // Hammock hint under the roof.
  ctx.strokeStyle = '#14b8a6'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(sx - 34, sy - 40); ctx.quadraticCurveTo(sx, sy - 30, sx + 34, sy - 40); ctx.stroke();
}

/** Draw the translucent build ghost at the mouse, green when the spot is valid. */
export function drawBuildGhost(ctx, game) {
  if (!game.ui.build) return;
  const { x, y } = game.mouseWorld;
  const sx = x - game.cam.x, sy = y - game.cam.y;
  const ok = placementValid(game, game.ui.build.type, x, y);
  ctx.save();
  ctx.globalAlpha = 0.62;
  drawStructure(ctx, { type: game.ui.build.type, x, y, hp: 1, maxHp: 1, flicker: 0 }, sx, sy, game.time);
  ctx.restore();
  ctx.strokeStyle = ok ? '#4ade80' : '#e5484d';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(sx, sy, 30, 0, 6.2832); ctx.stroke();
  ctx.fillStyle = ok ? '#d9ffd9' : '#ffd9d9';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(ok ? 'Click to place' : 'Cannot build here', sx, sy - 52);
}
