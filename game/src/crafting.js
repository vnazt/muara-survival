// crafting.js — gathering turned into safety: the inventory, the twelve recipes, build
// mode with its ghost preview, the structures themselves (campfire, palisade and gate,
// stilt shelter, fish trap, lantern post, rain barrel), cooking over a fire (two
// portions at once with a clay pot), fires the flood can drown, and sleeping through
// the night.

import { clamp, dist } from './world.js';
import { depthAt, isShallowsAt, DEEP_DEPTH, DROWN_DEPTH } from './tide.js';

/** Every carryable thing, with the icon kind the HUD draws for it. */
export const ITEM_INFO = {
  wood:       { name: 'Wood',        icon: 'wood' },
  stone:      { name: 'Stone',       icon: 'stone' },
  fiber:      { name: 'Fiber',       icon: 'fiber' },
  berries:    { name: 'Berries',     icon: 'berries' },
  shells:     { name: 'Shells',      icon: 'shells' },
  clay:       { name: 'Clay',        icon: 'clay' },
  coconut:    { name: 'Coconut',     icon: 'coconut' },
  feather:    { name: 'Feather',     icon: 'feather' },
  crabRaw:    { name: 'Raw crab',    icon: 'crab' },
  crabCooked: { name: 'Cooked crab', icon: 'crab' },
  fishRaw:    { name: 'Raw fish',    icon: 'fish' },
  fishCooked: { name: 'Cooked fish', icon: 'fish' },
  meatRaw:    { name: 'Raw meat',    icon: 'meat' },
  meatCooked: { name: 'Cooked meat', icon: 'meat' },
  bandage:    { name: 'Bandage',     icon: 'bandage' },
};

/** The twelve recipes. Placeables enter build mode; gear equips at once; a bandage is carried. */
export const RECIPES = [
  { id: 'campfire',    name: 'Campfire',      cost: { wood: 3, stone: 2 },            placeable: true,  icon: 'campfire',    desc: 'Cook food · firelight repels night creatures' },
  { id: 'spear',       name: 'Spear',         cost: { wood: 2, stone: 1 },            placeable: false, icon: 'spear',       desc: 'Harder hits, longer reach, sure fishing' },
  { id: 'torch',       name: 'Torch',         cost: { wood: 1, fiber: 1 },            placeable: false, icon: 'torch',       desc: 'Your own light · lurkers keep their distance' },
  { id: 'wall',        name: 'Palisade wall', cost: { wood: 2 },                      placeable: true,  icon: 'wall',        desc: 'Blocks creatures · they must chew through' },
  { id: 'shelter',     name: 'Stilt shelter', cost: { wood: 6, fiber: 4 },            placeable: true,  icon: 'shelter',     desc: 'Sleep at it to skip the night · stilts beat the flood' },
  { id: 'bandage',     name: 'Bandage',       cost: { fiber: 2 },                     placeable: false, icon: 'bandage',     desc: 'Restores 35 health when used (H)' },
  { id: 'fishtrap',    name: 'Fish trap',     cost: { wood: 3, fiber: 2, feather: 1 }, placeable: true,  icon: 'fishtrap',    desc: 'Catches fish on its own in the shallows' },
  { id: 'lanternpost', name: 'Lantern post',  cost: { wood: 2, fiber: 1, shells: 1 },  placeable: true,  icon: 'lanternpost', desc: 'Standing light · shines through the flood' },
  { id: 'claypot',     name: 'Clay pot',      cost: { clay: 3 },                      placeable: false, icon: 'claypot',     desc: 'Cooks two portions at once' },
  { id: 'raft',        name: 'Raft',          cost: { wood: 5, fiber: 3 },            placeable: false, icon: 'raft',        desc: 'Cross deep channels fast' },
  { id: 'gate',        name: 'Fence gate',    cost: { wood: 2, fiber: 1 },            placeable: true,  icon: 'gate',        desc: 'A palisade door only you can pass' },
  { id: 'rainbarrel',  name: 'Rain barrel',   cost: { wood: 3, clay: 1 },             placeable: true,  icon: 'rainbarrel',  desc: 'Drink to restore stamina · refills in rain' },
];

/** A fresh empty inventory. */
export function createInventory() {
  return {
    wood: 0, stone: 0, fiber: 0, berries: 0, shells: 0, clay: 0, coconut: 0, feather: 0,
    crabRaw: 0, crabCooked: 0, fishRaw: 0, fishCooked: 0, meatRaw: 0, meatCooked: 0, bandage: 0,
  };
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
  if (recipeId === 'claypot' && game.player.gear.pot) return false;
  if (recipeId === 'raft' && game.player.gear.raft) return false;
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
  } else if (recipeId === 'claypot') {
    game.player.gear.pot = true;
    game.addPopup(game.player.x, game.player.y - 46, 'Clay pot ready — cooks two at once', '#ffd9a8');
  } else if (recipeId === 'raft') {
    game.player.gear.raft = true;
    game.addPopup(game.player.x, game.player.y - 46, 'Raft lashed — deep water is yours', '#ffe9a8');
  } else if (recipeId === 'bandage') {
    addItem(game, 'bandage', 1);
    game.addPopup(game.player.x, game.player.y - 46, '+1 Bandage', '#c8f7c5');
  }
  game.sparkle(game.player.x, game.player.y - 20, '#ffe9a8');
  return true;
}

/** Whether a structure may stand at a world position, tide included. */
export function placementValid(game, type, x, y) {
  if (x < 30 || y < 30 || x > 2370 || y > 1570) return false;
  const depth = depthAt(game.world, x, y);
  if (type === 'fishtrap') {
    if (!isShallowsAt(game.world, x, y)) return false; // a trap fishes only in the shallows
  } else if (type === 'campfire') {
    if (depth > DROWN_DEPTH) return false; // too wet to light
  } else if (depth > DEEP_DEPTH) return false; // nothing stands in the deep channel
  if (dist(x, y, game.player.x, game.player.y) > 240) return false;
  for (const s of game.structures) if (dist(x, y, s.x, s.y) < 52) return false;
  for (const r of game.world.resources) {
    if (r.type === 'mangrove' && r.hp > 0 && dist(x, y, r.x, r.y) < 34) return false;
    if (r.type === 'palm' && dist(x, y, r.x, r.y) < 30) return false;
    if (r.type === 'rock' && dist(x, y, r.x, r.y) < 30) return false;
  }
  return true;
}

const STRUCTURE_HP = { campfire: 60, wall: 90, gate: 70, shelter: 140, lanternpost: 50, fishtrap: 40, rainbarrel: 50 };
const STRUCTURE_LABEL = {
  campfire: 'Campfire lit', wall: 'Wall built', gate: 'Gate hung', shelter: 'Shelter built',
  lanternpost: 'Lantern post raised', fishtrap: 'Fish trap set', rainbarrel: 'Rain barrel set',
};

/** Place the structure build mode is holding, if the ghost spot is valid. */
export function placeStructure(game) {
  const build = game.ui.build;
  if (!build) return false;
  const { x, y } = game.mouseWorld;
  if (!placementValid(game, build.type, x, y)) { game.sound.hurt(); return false; }
  const hp = STRUCTURE_HP[build.type] || 60;
  const s = { type: build.type, x, y, hp, maxHp: hp, flicker: game.rng() * 6.28 };
  if (build.type === 'campfire') s.drowned = false;
  if (build.type === 'fishtrap') { s.fish = 0; s.trapT = 0; }
  if (build.type === 'rainbarrel') { s.water = 1; s.refillT = 0; }
  game.structures.push(s);
  game.ui.build = null;
  game.stats.built++;
  game.sound.place();
  game.sparkle(x, y - 14, '#ffe9a8');
  game.addPopup(x, y - 40, STRUCTURE_LABEL[build.type] || 'Built', '#ffe9a8');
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

/** Light sources for the night: lit campfires, lantern posts, the torch, a faint player glow. */
export function lightSources(game) {
  const lights = [];
  for (const s of game.structures) {
    if (s.type === 'campfire' && !s.drowned) lights.push({ x: s.x, y: s.y - 6, r: 218 + Math.sin(game.time * 9 + s.flicker) * 10, strong: true });
    if (s.type === 'lanternpost') lights.push({ x: s.x, y: s.y - 34, r: 158 + Math.sin(game.time * 7 + s.flicker) * 5, strong: true });
  }
  if (game.player.gear.torch) lights.push({ x: game.player.x, y: game.player.y - 18, r: 132, strong: false });
  lights.push({ x: game.player.x, y: game.player.y - 14, r: 52, strong: false });
  return lights;
}

/** True when a point stands in light the night creatures will not enter. */
export function inSafeLight(game, x, y) {
  for (const s of game.structures) {
    if (s.type === 'campfire' && !s.drowned && dist(x, y, s.x, s.y) < 205) return true;
    if (s.type === 'lanternpost' && dist(x, y, s.x, s.y) < 150) return true;
  }
  return false;
}

/** Start cooking raw food at a nearby lit campfire; a clay pot cooks two portions at once. */
export function startCooking(game) {
  const fire = nearestStructure(game, 'campfire', 62);
  if (!fire || fire.drowned || game.cooking) return false;
  const pairs = [['crabRaw', 'crabCooked'], ['fishRaw', 'fishCooked'], ['meatRaw', 'meatCooked']];
  for (const [raw, cooked] of pairs) {
    const have = itemCount(game, raw);
    if (have > 0) {
      const count = game.player.gear.pot ? Math.min(2, have) : 1;
      game.cooking = { t: 0, need: count === 2 ? 2.6 : 2.0, raw, cooked, count, fire };
      return true;
    }
  }
  return false;
}

/** Advance cooking; finished portions pop with a chime. A drowned fire ends the cooking. */
export function updateCooking(game, dt) {
  if (!game.cooking) return;
  const c = game.cooking;
  if (c.fire.drowned || dist(game.player.x, game.player.y, c.fire.x, c.fire.y) > 80) { game.cooking = null; return; }
  c.t += dt;
  if (c.t >= c.need) {
    addItem(game, c.raw, -c.count);
    addItem(game, c.cooked, c.count);
    game.stats.cooked += c.count;
    game.sound.cookDone();
    game.addPopup(c.fire.x, c.fire.y - 44, `+${c.count} ${ITEM_INFO[c.cooked].name}`, '#ffd27a');
    game.sparkle(c.fire.x, c.fire.y - 16, '#ffb35c');
    game.cooking = null;
  }
}

/**
 * One frame of structure life: the flood drowns ground fires and the ebb relights them,
 * fish traps fill while they stand in the shallows, rain barrels refill (fast in a
 * storm), and anything chewed to nothing falls.
 */
export function updateStructures(game, dt) {
  for (const s of game.structures) {
    if (s.type === 'campfire') {
      const depth = depthAt(game.world, s.x, s.y);
      if (!s.drowned && depth > DROWN_DEPTH) {
        s.drowned = true;
        game.sound.splash();
        game.addPopup(s.x, s.y - 44, 'The flood drowned the fire!', '#bae6fd');
        game.sparkle(s.x, s.y - 14, '#cbd5e1');
      } else if (s.drowned && depth <= DROWN_DEPTH * 0.5) {
        s.drowned = false;
        game.sound.craft();
        game.addPopup(s.x, s.y - 44, 'Fire relit', '#ffd27a');
        game.sparkle(s.x, s.y - 14, '#ffb35c');
      }
    } else if (s.type === 'fishtrap') {
      if (isShallowsAt(game.world, s.x, s.y) && s.fish < 3) {
        s.trapT += dt;
        if (s.trapT >= 24) {
          s.trapT = 0;
          s.fish++;
          game.ripple(s.x, s.y);
          if (dist(game.player.x, game.player.y, s.x, s.y) < 320) game.addPopup(s.x, s.y - 36, 'Trap caught a fish', '#7dd3fc');
        }
      }
    } else if (s.type === 'rainbarrel') {
      if (s.water < 1) {
        s.refillT += dt * (game.weather.storm ? 6 : 1);
        if (s.refillT >= 25) { s.water = 1; s.refillT = 0; }
      }
    }
  }
  const fallen = game.structures.filter((s) => s.hp <= 0);
  if (fallen.length) {
    for (const s of fallen) {
      game.addPopup(s.x, s.y - 40, `${STRUCTURE_LABEL[s.type] ? s.type : 'Structure'} destroyed`, '#fca5a5');
      game.sparkle(s.x, s.y - 16, '#d9b380');
    }
    game.structures = game.structures.filter((s) => s.hp > 0);
  }
}

/** Empty a stocked fish trap into the pack. */
export function collectTrap(game) {
  const trap = nearestStructure(game, 'fishtrap', 62);
  if (!trap || trap.fish <= 0) return false;
  addItem(game, 'fishRaw', trap.fish);
  game.stats.gathered += trap.fish;
  game.addPopup(trap.x, trap.y - 36, `+${trap.fish} Raw fish`, '#7dd3fc');
  game.sound.pickup();
  game.sparkle(trap.x, trap.y - 10, '#7dd3fc');
  trap.fish = 0;
  return true;
}

/** Drink from a rain barrel: fresh water back into the legs. */
export function drinkFromBarrel(game) {
  const barrel = nearestStructure(game, 'rainbarrel', 62);
  if (!barrel || barrel.water < 1) return false;
  barrel.water = 0;
  barrel.refillT = 0;
  game.player.stamina = clamp(game.player.stamina + 45, 0, 100);
  game.sound.drink();
  game.addPopup(game.player.x, game.player.y - 48, '+45 Stamina', '#7dd3fc');
  game.sparkle(game.player.x, game.player.y - 20, '#7dd3fc');
  return true;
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
  game.creatures = game.creatures.filter((c) => c.kind === 'crab' || c.kind === 'boar' || c.kind === 'hermitcrab' || c.kind === 'jellyfish');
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
  else if (s.type === 'gate') drawGate(ctx, s, sx, sy);
  else if (s.type === 'shelter') drawShelter(ctx, s, sx, sy);
  else if (s.type === 'lanternpost') drawLanternPost(ctx, s, sx, sy, time);
  else if (s.type === 'fishtrap') drawFishTrap(ctx, s, sx, sy, time);
  else if (s.type === 'rainbarrel') drawRainBarrel(ctx, s, sx, sy);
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
  ctx.strokeStyle = s.drowned ? '#3d2c1e' : '#6b4a2f'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx - 13, sy + 3); ctx.lineTo(sx + 12, sy - 3); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx - 11, sy - 4); ctx.lineTo(sx + 13, sy + 3); ctx.stroke();
  if (s.drowned) {
    // Cold wet logs with steam still curling off them: the flood got this fire.
    for (let i = 0; i < 3; i++) {
      const rise = ((time * 0.5 + i * 0.33 + s.flicker) % 1);
      ctx.fillStyle = `rgba(220,230,235,${0.4 * (1 - rise)})`;
      ctx.beginPath(); ctx.ellipse(sx + Math.sin(time * 2 + i * 2.1) * 4, sy - 8 - rise * 22, 6 + rise * 5, 4 + rise * 3, 0, 0, 6.2832); ctx.fill();
    }
    return;
  }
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

/** A palisade gate: the same stakes as a wall, with a door the survivor slips through. */
function drawGate(ctx, s, sx, sy) {
  ctx.fillStyle = 'rgba(60,40,20,0.28)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 8, 30, 8, 0, 0, 6.2832); ctx.fill();
  for (const i of [-2, 2]) { // fixed stakes either side of the door
    const x = sx + i * 11;
    ctx.fillStyle = i % 2 ? '#8a6238' : '#7a5636';
    ctx.fillRect(x - 5, sy - 34 + Math.abs(i) * 2, 10, 40 - Math.abs(i) * 2);
    ctx.beginPath();
    ctx.moveTo(x - 5, sy - 34 + Math.abs(i) * 2); ctx.lineTo(x, sy - 42 + Math.abs(i) * 2); ctx.lineTo(x + 5, sy - 34 + Math.abs(i) * 2);
    ctx.closePath(); ctx.fill();
  }
  // The door itself, ajar on its hinge, crossbar and rope latch showing.
  ctx.save();
  ctx.translate(sx - 15, sy + 4);
  ctx.rotate(-0.16);
  ctx.fillStyle = '#a97c50';
  ctx.fillRect(0, -36, 27, 38);
  ctx.strokeStyle = 'rgba(90,64,38,0.7)'; ctx.lineWidth = 2;
  for (let i = 1; i < 3; i++) { ctx.beginPath(); ctx.moveTo(i * 9, -36); ctx.lineTo(i * 9, 2); ctx.stroke(); }
  ctx.fillStyle = '#7a5636';
  ctx.fillRect(-1, -26, 29, 5);
  ctx.fillRect(-1, -10, 29, 5);
  ctx.fillStyle = '#e8c96a';
  ctx.beginPath(); ctx.arc(23, -17, 3, 0, 6.2832); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#c9a876'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(sx - 26, sy - 22); ctx.lineTo(sx - 16, sy - 22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx + 16, sy - 22); ctx.lineTo(sx + 26, sy - 22); ctx.stroke();
}

/** A lantern post: a tall stake with a glowing shell lantern that the flood cannot reach. */
function drawLanternPost(ctx, s, sx, sy, time) {
  ctx.fillStyle = 'rgba(60,40,20,0.28)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 6, 20, 6, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#6b4a2f';
  ctx.fillRect(sx - 3.4, sy - 52, 6.8, 56);
  ctx.fillStyle = '#7a5636';
  ctx.fillRect(sx - 3.4, sy - 52, 3, 56);
  ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx, sy - 50); ctx.lineTo(sx + 15, sy - 46); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx, sy - 38); ctx.lineTo(sx + 13, sy - 46); ctx.stroke();
  // The shell lantern hangs from the arm, warm and steady.
  const flick = Math.sin(time * 8 + s.flicker) * 0.8;
  ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(sx + 15, sy - 46); ctx.lineTo(sx + 15, sy - 40); ctx.stroke();
  ctx.fillStyle = 'rgba(255,190,90,0.30)';
  ctx.beginPath(); ctx.arc(sx + 15, sy - 32, 17 + flick, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#f6d9c8';
  ctx.beginPath(); ctx.arc(sx + 15, sy - 32, 8.6, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = '#c98a6a'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(sx + 15, sy - 32, 5.2, 0.4, 4.6); ctx.stroke();
  ctx.beginPath(); ctx.arc(sx + 15, sy - 32, 2.4, 0.4, 4.6); ctx.stroke();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(sx + 15, sy - 32, 3.4, 0, 6.2832); ctx.fill();
}

/** A woven fish trap staked in the shallows; stocked fish show as pips above it. */
function drawFishTrap(ctx, s, sx, sy, time) {
  ctx.save();
  ctx.translate(sx, sy); ctx.scale(1.35, 1.35); ctx.translate(-sx, -sy);
  ctx.fillStyle = 'rgba(20,70,80,0.25)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 6, 26, 8, 0, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx - 14, sy + 6); ctx.lineTo(sx - 16, sy - 14); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx + 14, sy + 6); ctx.lineTo(sx + 16, sy - 14); ctx.stroke();
  // A marker pole so the trap reads from across the channel.
  ctx.beginPath(); ctx.moveTo(sx + 13, sy - 12); ctx.lineTo(sx + 15, sy - 30); ctx.stroke();
  // The woven funnel body, half sunk.
  ctx.fillStyle = '#a97c50';
  ctx.beginPath();
  ctx.moveTo(sx - 18, sy - 12); ctx.lineTo(sx + 18, sy - 12); ctx.lineTo(sx + 11, sy + 8); ctx.lineTo(sx - 11, sy + 8);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,64,38,0.75)'; ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(sx - 17 + i * 2, sy - 6 + i * 6); ctx.lineTo(sx + 17 - i * 2, sy - 6 + i * 6); ctx.stroke();
  }
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath(); ctx.moveTo(sx + i * 7, sy - 12); ctx.lineTo(sx + i * 4.6, sy + 8); ctx.stroke();
  }
  ctx.fillStyle = '#4a3823';
  ctx.beginPath(); ctx.ellipse(sx, sy - 12, 9, 3.4, 0, 0, 6.2832); ctx.fill();
  // A feather lure tied on the marker pole, and pips for the fish waiting inside.
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath(); ctx.ellipse(sx + 17, sy - 32 + Math.sin(time * 3 + s.flicker) * 1.4, 3.4, 7, 0.5, 0, 6.2832); ctx.fill();
  for (let i = 0; i < (s.fish || 0); i++) {
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath(); ctx.ellipse(sx - 9 + i * 9, sy - 24, 4.6, 2.2, 0, 0, 6.2832); ctx.fill();
    ctx.beginPath(); ctx.moveTo(sx - 13 + i * 9, sy - 24); ctx.lineTo(sx - 16 + i * 9, sy - 26); ctx.lineTo(sx - 16 + i * 9, sy - 22); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

/** A rain barrel: staved wood, iron bands, and the water level showing in its mouth. */
function drawRainBarrel(ctx, s, sx, sy) {
  ctx.fillStyle = 'rgba(60,40,20,0.28)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 8, 24, 7, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#8a6238';
  ctx.beginPath();
  ctx.moveTo(sx - 16, sy - 26); ctx.lineTo(sx + 16, sy - 26); ctx.lineTo(sx + 13, sy + 8); ctx.lineTo(sx - 13, sy + 8);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,64,38,0.7)'; ctx.lineWidth = 2;
  for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(sx + i * 6.4, sy - 26); ctx.lineTo(sx + i * 5.2, sy + 8); ctx.stroke(); }
  ctx.fillStyle = '#5d4230';
  ctx.fillRect(sx - 16.6, sy - 18, 33.2, 4.4);
  ctx.fillRect(sx - 14.6, sy - 2, 29.2, 4.4);
  // The mouth: bright water when full, dark and empty after a drink.
  ctx.fillStyle = '#4a3823';
  ctx.beginPath(); ctx.ellipse(sx, sy - 26, 16, 5, 0, 0, 6.2832); ctx.fill();
  if (s.water >= 1) {
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath(); ctx.ellipse(sx, sy - 26.6, 13.4, 3.8, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath(); ctx.ellipse(sx - 4, sy - 27.4, 5, 1.6, -0.2, 0, 6.2832); ctx.fill();
  }
  // A dipper cup hanging on the side.
  ctx.strokeStyle = '#c9a876'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(sx + 15, sy - 20); ctx.lineTo(sx + 19, sy - 12); ctx.stroke();
  ctx.fillStyle = '#a97c50';
  ctx.beginPath(); ctx.arc(sx + 19, sy - 10, 4, 0, Math.PI); ctx.fill();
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
  const type = game.ui.build.type;
  const ok = placementValid(game, type, x, y);
  ctx.save();
  ctx.globalAlpha = 0.62;
  drawStructure(ctx, { type, x, y, hp: 1, maxHp: 1, flicker: 0, fish: 0, water: 1 }, sx, sy, game.time);
  ctx.restore();
  ctx.strokeStyle = ok ? '#4ade80' : '#e5484d';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(sx, sy, 30, 0, 6.2832); ctx.stroke();
  ctx.fillStyle = ok ? '#d9ffd9' : '#ffd9d9';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const reason = ok ? 'Click to place'
    : type === 'fishtrap' ? 'Needs shallow water'
    : type === 'campfire' ? 'Too wet to light here'
    : 'Cannot build here';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(30,20,8,0.85)';
  ctx.strokeText(reason, sx, sy - 52);
  ctx.fillText(reason, sx, sy - 52);
}
