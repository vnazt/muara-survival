// creatures.js — everything that moves in the delta besides the player: shore crabs and
// hermit crabs by the waterline, territorial boars, stinging jellyfish drifting the
// channels, egrets that mark the fishing spots when startled, and at night the
// mudlurkers and the tide brute, whose glowing eyes telegraph every lunge so the
// player can read the danger before it lands.

import { clamp, dist, viewX, viewY, VIEW_ZOOM } from './world.js';
import { depthAt, isDeepAt, DEEP_DEPTH } from './tide.js';
import { inSafeLight, addItem } from './crafting.js';
import { damagePlayer } from './player.js';

const CREATURE_STATS = {
  crab:       { hp: 8,   speed: 42,  radius: 16 },
  hermitcrab: { hp: 8,   speed: 64,  radius: 15 },
  boar:       { hp: 48,  speed: 92,  radius: 28 },
  jellyfish:  { hp: 14,  speed: 26,  radius: 20 },
  egret:      { hp: 10,  speed: 72,  radius: 18 },
  mudlurker:  { hp: 32,  speed: 86,  radius: 31 },
  tidebrute:  { hp: 115, speed: 58,  radius: 52 },
};

/** Create one creature of a kind at a position. */
export function createCreature(kind, x, y) {
  const s = CREATURE_STATS[kind];
  return {
    kind, x, y, vx: 0, vy: 0, hp: s.hp, maxHp: s.hp, radius: s.radius,
    state: 'wander', stateT: 0, wanderX: x, wanderY: y,
    telegraphT: 0, lungeX: 0, lungeY: 0, hitDone: false,
    flashT: 0, wobble: Math.random() * 6.28, facing: 1,
    stingT: 0, alt: 0, markSpot: null, featherDropped: false,
  };
}

/** Keep the delta populated: shore life always, egrets and boars by day, hunters by night. */
export function updateSpawning(game, dt) {
  const night = game.night;
  const count = (kind) => game.creatures.filter((c) => c.kind === kind).length;
  // Shore crabs drift around the crab holes.
  if (count('crab') < 6 && game.rng() < dt * 0.5) {
    const holes = game.world.resources.filter((r) => r.type === 'crabhole');
    if (holes.length) {
      const hole = holes[Math.floor(game.rng() * holes.length)];
      game.creatures.push(createCreature('crab', hole.x + (game.rng() - 0.5) * 60, hole.y + (game.rng() - 0.5) * 40));
    }
  }
  // Hermit crabs scavenge the shell beds and the waterline.
  if (count('hermitcrab') < 4 && game.rng() < dt * 0.2) {
    const beds = game.world.resources.filter((r) => r.type === 'shellbed');
    if (beds.length) {
      const bed = beds[Math.floor(game.rng() * beds.length)];
      game.creatures.push(createCreature('hermitcrab', bed.x + (game.rng() - 0.5) * 70, bed.y + (game.rng() - 0.5) * 50));
    }
  }
  // Jellyfish pulse through the channels, day and night alike.
  if (count('jellyfish') < 5 && game.rng() < dt * 0.15) {
    const spot = spawnPointNear(game, 260, 620, (x, y) => depthAt(game.world, x, y) > 0.15);
    if (spot) game.creatures.push(createCreature('jellyfish', spot.x, spot.y));
  }
  if (!night && count('boar') < 3 && game.rng() < dt * 0.08) {
    const spot = spawnPointNear(game, 520, 760, (x, y) => depthAt(game.world, x, y) <= 0);
    if (spot) game.creatures.push(createCreature('boar', spot.x, spot.y));
  }
  if (!night && count('egret') < 3 && game.rng() < dt * 0.1) {
    const spots = game.world.resources.filter((r) => r.type === 'fishspot');
    if (spots.length) {
      const spot = spots[Math.floor(game.rng() * spots.length)];
      game.creatures.push(createCreature('egret', spot.x + (game.rng() - 0.5) * 90, spot.y + (game.rng() - 0.5) * 60));
    }
  }
  if (night) {
    const lurkerCap = Math.min(2 + game.day, 6);
    if (count('mudlurker') < lurkerCap && game.rng() < dt * 0.22) {
      const spot = spawnPointNear(game, 300, 430, () => true);
      if (spot) {
        game.creatures.push(createCreature('mudlurker', spot.x, spot.y));
        game.sparkle(spot.x, spot.y, '#7dd3fc');
      }
    }
    if (game.day >= 2 && count('tidebrute') < 1 && game.rng() < dt * 0.03) {
      const spot = spawnPointNear(game, 420, 560, () => true);
      if (spot) {
        game.creatures.push(createCreature('tidebrute', spot.x, spot.y));
        game.showBanner('The tide brute rises', 'Its shell turns bare hands aside — bring a spear');
        game.sound.nightSting();
      }
    }
  }
}

/** A spawn point at a ring distance from the player that passes a terrain test. */
function spawnPointNear(game, minD, maxD, ok) {
  for (let n = 0; n < 24; n++) {
    const a = game.rng() * 6.2832;
    const d = minD + game.rng() * (maxD - minD);
    const x = clamp(game.player.x + Math.cos(a) * d, 40, 2360);
    const y = clamp(game.player.y + Math.sin(a) * d, 40, 1560);
    if (ok(x, y)) return { x, y };
  }
  return null;
}

/** Move a creature, sliding along water it cannot enter and structures it cannot pass. */
function moveCreature(game, c, dx, dy, dt) {
  const nx = c.x + dx * dt, ny = c.y + dy * dt;
  const blocked = (x, y) => {
    const depth = depthAt(game.world, x, y);
    if (c.kind === 'jellyfish' && depth <= 0.05) return true; // jellyfish live in the water
    if ((c.kind === 'boar' || c.kind === 'crab' || c.kind === 'hermitcrab') && depth > DEEP_DEPTH) return true;
    if (c.kind === 'egret' && c.alt < 0.4 && depth > 0.55) return true; // wading legs, not swimming
    for (const s of game.structures) {
      if ((s.type === 'wall' || s.type === 'gate') && dist(x, y, s.x, s.y) < c.radius + 16) return s;
    }
    return false;
  };
  const hitX = blocked(nx, c.y), hitY = blocked(c.x, ny);
  if (!hitX) c.x = nx;
  if (!hitY) c.y = ny;
  c.x = clamp(c.x, 24, 2376); c.y = clamp(c.y, 24, 1576);
  return hitX || hitY;
}

/** Drop a loose feather where an egret took off, for the survivor to gather. */
function dropFeather(game, x, y) {
  game.world.resources.push({ type: 'feather', x, y, amount: 1, hp: 1, respawnT: 0, wobble: game.rng() * 6.28 });
  game.sparkle(x, y - 8, '#f8fafc');
}

/** Hurt a creature: flash, knockback, and loot on death. Egrets only lose a feather. */
export function damageCreature(game, c, amount, dirX, dirY) {
  if (c.kind === 'egret') {
    c.flashT = 0.14;
    game.sound.creatureHit();
    if (c.alt < 0.4) startleEgret(game, c);
    return;
  }
  c.hp -= amount;
  c.flashT = 0.14;
  c.x += dirX * 14; c.y += dirY * 14;
  game.sound.creatureHit();
  game.sparkle(c.x, c.y - 10, '#fca5a5');
  if (c.hp <= 0) {
    c.dead = true;
    if (c.kind === 'crab' || c.kind === 'mudlurker') { addItem(game, 'crabRaw', 1); game.addPopup(c.x, c.y - 30, '+1 Raw crab', '#ffb35c'); }
    if (c.kind === 'hermitcrab') { addItem(game, 'shells', 1); game.addPopup(c.x, c.y - 28, '+1 Shells', '#f6d9c8'); }
    if (c.kind === 'tidebrute') { addItem(game, 'crabRaw', 2); addItem(game, 'fiber', 1); game.addPopup(c.x, c.y - 44, '+2 Raw crab', '#ffb35c'); game.addPopup(c.x, c.y - 26, '+1 Fiber', '#a7f3a0'); }
    if (c.kind === 'boar') { addItem(game, 'meatRaw', 2); game.addPopup(c.x, c.y - 34, '+2 Raw meat', '#fca5a5'); }
    if (c.kind === 'jellyfish') { game.addPopup(c.x, c.y - 28, 'Jellyfish dispersed', '#a5f3fc'); }
    game.stats.kills++;
    game.sound.pickup();
  }
}

/** One frame of creature behaviour for the whole delta. */
export function updateCreatures(game, dt) {
  updateSpawning(game, dt);
  const p = game.player;
  for (const c of game.creatures) {
    if (c.flashT > 0) c.flashT -= dt;
    if (c.stingT > 0) c.stingT -= dt;
    c.stateT += dt;
    const d = dist(c.x, c.y, p.x, p.y);
    if (d < 900) c.facing = p.x >= c.x ? 1 : -1;
    if (c.kind === 'crab') updateShoreCrab(game, c, dt, d);
    else if (c.kind === 'hermitcrab') updateHermitCrab(game, c, dt, d);
    else if (c.kind === 'boar') updateBoar(game, c, dt, d);
    else if (c.kind === 'jellyfish') updateJellyfish(game, c, dt, d);
    else if (c.kind === 'egret') updateEgret(game, c, dt, d);
    else updateNightHunter(game, c, dt, d);
  }
  game.creatures = game.creatures.filter((c) => !c.dead);
  // Night hunters burrow away at dawn; boars and egrets vanish at dusk.
  if (!game.night) game.creatures = game.creatures.filter((c) => c.kind !== 'mudlurker' && c.kind !== 'tidebrute');
  else game.creatures = game.creatures.filter((c) => c.kind !== 'boar' && c.kind !== 'egret');
}

function updateShoreCrab(game, c, dt, dToPlayer) {
  const p = game.player;
  if (dToPlayer < 70) { // scuttle away sideways, crabs being crabs
    const a = Math.atan2(c.y - p.y, c.x - p.x) + 1.2;
    moveCreature(game, c, Math.cos(a) * 130, Math.sin(a) * 130, dt);
    return;
  }
  if (c.stateT > 2.4) {
    c.stateT = 0;
    c.wanderX = c.x + (game.rng() - 0.5) * 160;
    c.wanderY = c.y + (game.rng() - 0.5) * 110;
  }
  const d = dist(c.x, c.y, c.wanderX, c.wanderY);
  if (d > 8) moveCreature(game, c, ((c.wanderX - c.x) / d) * 40, ((c.wanderY - c.y) / d) * 40, dt);
}

function updateHermitCrab(game, c, dt, dToPlayer) {
  const p = game.player;
  if (dToPlayer < 95) { // a hermit crab guards its shell: it bolts, fast
    const a = Math.atan2(c.y - p.y, c.x - p.x) + (game.rng() - 0.5) * 0.7;
    moveCreature(game, c, Math.cos(a) * 175, Math.sin(a) * 175, dt);
    return;
  }
  if (c.stateT > 2.0) {
    c.stateT = 0;
    c.wanderX = c.x + (game.rng() - 0.5) * 200;
    c.wanderY = c.y + (game.rng() - 0.5) * 140;
  }
  const d = dist(c.x, c.y, c.wanderX, c.wanderY);
  if (d > 8) moveCreature(game, c, ((c.wanderX - c.x) / d) * 58, ((c.wanderY - c.y) / d) * 58, dt);
}

/** A jellyfish pulses through the channel; its sting is the price of wading carelessly. */
function updateJellyfish(game, c, dt, dToPlayer) {
  const p = game.player;
  if (c.stateT > 3.2) {
    c.stateT = 0;
    // Drift toward deeper water when the tide leaves it stranded.
    c.wanderX = c.x + (game.rng() - 0.5) * 260;
    c.wanderY = c.y + (game.rng() - 0.5) * 200;
    if (depthAt(game.world, c.wanderX, c.wanderY) <= 0.05) { c.wanderX = c.x; c.wanderY = c.y; }
  }
  const pulse = 0.55 + 0.45 * Math.sin(game.time * 2.6 + c.wobble);
  const d = dist(c.x, c.y, c.wanderX, c.wanderY);
  if (d > 10) moveCreature(game, c, ((c.wanderX - c.x) / d) * 30 * pulse, ((c.wanderY - c.y) / d) * 30 * pulse, dt);
  // The sting: only bites a survivor who is in the water with it, on a cooldown.
  if (c.stingT <= 0 && dToPlayer < c.radius + 17 && depthAt(game.world, p.x, p.y) > 0 && !p.dead) {
    c.stingT = 2.6;
    p.stingT = 2.0;
    damagePlayer(game, 6, c.x, c.y);
    game.sound.sting();
    game.addPopup(p.x, p.y - 52, 'Stung!', '#a5f3fc');
  }
}

/** Startle an egret into flight: a feather falls, and it goes to mark a fishing spot. */
function startleEgret(game, c) {
  c.state = 'fly'; c.stateT = 0;
  dropFeather(game, c.x, c.y + 6);
  game.sound.egretCall();
  // It circles the nearest stocked fish spot, marking it for a sure catch.
  let best = null, bestD = 1e9;
  for (const r of game.world.resources) {
    if (r.type !== 'fishspot' || r.amount <= 0) continue;
    const d = dist(c.x, c.y, r.x, r.y);
    if (d < bestD) { bestD = d; best = r; }
  }
  c.markSpot = best;
  if (best) {
    c.wanderX = best.x; c.wanderY = best.y;
    if (bestD < 700) game.addPopup(c.x, c.y - 44, 'The egret marks a fishing spot', '#f8fafc');
  } else {
    const a = Math.atan2(c.y - game.player.y, c.x - game.player.x);
    c.wanderX = clamp(c.x + Math.cos(a) * 420, 60, 2340);
    c.wanderY = clamp(c.y + Math.sin(a) * 320, 60, 1540);
  }
}

function updateEgret(game, c, dt, dToPlayer) {
  if (c.state === 'wander' || c.state === 'wade') {
    c.state = 'wade';
    c.alt = Math.max(0, c.alt - dt * 2.2);
    if (c.stateT > 2.6) {
      c.stateT = 0;
      c.wanderX = c.x + (game.rng() - 0.5) * 150;
      c.wanderY = c.y + (game.rng() - 0.5) * 110;
    }
    const d = dist(c.x, c.y, c.wanderX, c.wanderY);
    if (d > 8) moveCreature(game, c, ((c.wanderX - c.x) / d) * 34, ((c.wanderY - c.y) / d) * 34, dt);
    if (dToPlayer < 118) startleEgret(game, c);
  } else if (c.state === 'fly') {
    c.alt = Math.min(1, c.alt + dt * 1.9);
    const d = Math.max(1, dist(c.x, c.y, c.wanderX, c.wanderY));
    moveCreature(game, c, ((c.wanderX - c.x) / d) * 235, ((c.wanderY - c.y) / d) * 235, dt);
    if (d < 46) { c.state = c.markSpot ? 'circle' : 'land'; c.stateT = 0; }
  } else if (c.state === 'circle') {
    // Two slow rings over the spot, then the mark is set and it glides off to land.
    const spot = c.markSpot;
    if (!spot) { c.state = 'land'; c.stateT = 0; return; }
    const a = game.time * 1.7 + c.wobble;
    const tx = spot.x + Math.cos(a) * 52, ty = spot.y + Math.sin(a) * 30;
    moveCreature(game, c, (tx - c.x) * 3.2, (ty - c.y) * 3.2, dt);
    if (c.stateT > 3.4) {
      spot.markedT = 25;
      game.sparkle(spot.x, spot.y - 6, '#fde68a');
      c.markSpot = null;
      c.state = 'land'; c.stateT = 0;
      c.wanderX = clamp(spot.x + (game.rng() - 0.5) * 500, 60, 2340);
      c.wanderY = clamp(spot.y + (game.rng() - 0.5) * 360, 60, 1540);
    }
  } else if (c.state === 'land') {
    const d = Math.max(1, dist(c.x, c.y, c.wanderX, c.wanderY));
    moveCreature(game, c, ((c.wanderX - c.x) / d) * 200, ((c.wanderY - c.y) / d) * 200, dt);
    if (d < 60) c.alt = Math.max(0, c.alt - dt * 1.8);
    if (d < 40 && c.alt <= 0.05) { c.state = 'wade'; c.stateT = 0; }
  }
}

function updateBoar(game, c, dt, dToPlayer) {
  const p = game.player;
  if (c.state === 'wander') {
    if (c.stateT > 3) {
      c.stateT = 0;
      c.wanderX = c.x + (game.rng() - 0.5) * 260;
      c.wanderY = c.y + (game.rng() - 0.5) * 190;
    }
    const d = dist(c.x, c.y, c.wanderX, c.wanderY);
    if (d > 10) moveCreature(game, c, ((c.wanderX - c.x) / d) * 46, ((c.wanderY - c.y) / d) * 46, dt);
    if (dToPlayer < 135) { c.state = 'warn'; c.stateT = 0; }
  } else if (c.state === 'warn') { // pawing the ground: the readable telegraph
    if (c.stateT > 0.55) {
      c.state = 'charge'; c.stateT = 0; c.hitDone = false;
      const d = Math.max(1, dToPlayer);
      c.lungeX = ((p.x - c.x) / d) * 330; c.lungeY = ((p.y - c.y) / d) * 330;
    }
  } else if (c.state === 'charge') {
    const wall = moveCreature(game, c, c.lungeX, c.lungeY, dt);
    if (wall && (wall.type === 'wall' || wall.type === 'gate')) { wall.hp -= 14; c.state = 'wander'; c.stateT = 0; game.sparkle(wall.x, wall.y - 20, '#d9b380'); }
    if (!c.hitDone && dToPlayer < c.radius + 20) { c.hitDone = true; damagePlayer(game, 10, c.x, c.y); }
    if (c.stateT > 0.55) { c.state = 'wander'; c.stateT = 0; }
  }
}

function updateNightHunter(game, c, dt, dToPlayer) {
  const p = game.player;
  const brute = c.kind === 'tidebrute';
  const speed = brute ? 58 : 92;
  const telegraphTime = brute ? 1.0 : 0.65;
  const lungeSpeed = brute ? 380 : 430;
  const damage = brute ? 22 : 12;
  // Safe light is safety: hunters circle outside it instead of entering.
  const playerLit = inSafeLight(game, p.x, p.y);
  const selfLit = inSafeLight(game, c.x, c.y);
  const torchHolds = !brute && p.gear.torch && dToPlayer < 130;

  if (c.state === 'wander' || c.state === 'stalk') {
    c.state = 'stalk';
    let tx = p.x, ty = p.y;
    if (playerLit || selfLit || torchHolds) {
      // Circle at the edge of the light, waiting for the player to step out.
      const a = Math.atan2(c.y - p.y, c.x - p.x) + dt * 0.7;
      const keep = brute ? 210 : 175;
      tx = p.x + Math.cos(a) * keep; ty = p.y + Math.sin(a) * keep;
      if (selfLit) { tx = c.x + (c.x - p.x); ty = c.y + (c.y - p.y); }
    }
    const d = Math.max(1, dist(c.x, c.y, tx, ty));
    const wall = moveCreature(game, c, ((tx - c.x) / d) * speed, ((ty - c.y) / d) * speed, dt);
    if (wall && (wall.type === 'wall' || wall.type === 'gate') && c.stateT > 0.4) {
      wall.hp -= brute ? 16 : 8; c.stateT = 0;
      game.sparkle(wall.x, wall.y - 22, '#d9b380');
      if (wall.hp <= 0) game.addPopup(wall.x, wall.y - 40, wall.type === 'gate' ? 'Gate smashed' : 'Wall smashed', '#fca5a5');
    }
    const lungeRange = brute ? 150 : 120;
    if (!playerLit && !torchHolds && dToPlayer < lungeRange && c.stateT > 0.3) {
      c.state = 'telegraph'; c.stateT = 0; c.telegraphT = telegraphTime;
    }
  } else if (c.state === 'telegraph') {
    // Eyes flare, body crouches: the moment to step aside.
    if (c.stateT >= c.telegraphT) {
      c.state = 'lunge'; c.stateT = 0; c.hitDone = false;
      const d = Math.max(1, dToPlayer);
      c.lungeX = ((p.x - c.x) / d) * lungeSpeed; c.lungeY = ((p.y - c.y) / d) * lungeSpeed;
    }
  } else if (c.state === 'lunge') {
    moveCreature(game, c, c.lungeX, c.lungeY, dt);
    if (!c.hitDone && dToPlayer < c.radius + 18) { c.hitDone = true; damagePlayer(game, damage, c.x, c.y); }
    if (c.stateT > 0.38) { c.state = 'recover'; c.stateT = 0; }
  } else if (c.state === 'recover') {
    if (c.stateT > (brute ? 1.1 : 0.8)) { c.state = 'stalk'; c.stateT = 0; }
  }
}

// ------------------------------------------------------------------ creature art

/** Draw one creature at screen position (sx, sy). */
export function drawCreature(ctx, c, sx, sy, time) {
  if (c.kind === 'crab') drawShoreCrab(ctx, c, sx, sy, time);
  else if (c.kind === 'hermitcrab') drawHermitCrab(ctx, c, sx, sy, time);
  else if (c.kind === 'boar') drawBoar(ctx, c, sx, sy, time);
  else if (c.kind === 'jellyfish') drawJellyfish(ctx, c, sx, sy, time);
  else if (c.kind === 'egret') drawEgret(ctx, c, sx, sy, time);
  else drawNightHunter(ctx, c, sx, sy, time);
  if (c.flashT > 0) {
    ctx.fillStyle = 'rgba(255,240,240,0.45)';
    ctx.beginPath(); ctx.arc(sx, sy - 12, c.radius + 4, 0, 6.2832); ctx.fill();
  }
  if ((c.kind === 'mudlurker' || c.kind === 'tidebrute' || c.kind === 'boar') && c.hp < c.maxHp) {
    ctx.fillStyle = 'rgba(30,20,10,0.65)';
    ctx.fillRect(sx - 20, sy - c.radius - 26, 40, 5);
    ctx.fillStyle = '#e5484d';
    ctx.fillRect(sx - 19, sy - c.radius - 25, 38 * (c.hp / c.maxHp), 3);
  }
}

function drawShoreCrab(ctx, c, sx, sy, time) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1.25, 1.25);
  sx = 0; sy = 0;
  ctx.fillStyle = 'rgba(60,40,20,0.25)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 4, 15, 5, 0, 0, 6.2832); ctx.fill();
  const scuttle = Math.sin(time * 14 + c.wobble) * 2;
  ctx.strokeStyle = '#c2571b'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(sx + side * 8, sy + i * 3 - 2);
      ctx.lineTo(sx + side * (16 + (i === 1 ? scuttle : -scuttle)), sy + 2 + i * 3);
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#e8762c';
  ctx.beginPath(); ctx.ellipse(sx, sy, 12, 8, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#f59e4c';
  ctx.beginPath(); ctx.ellipse(sx, sy - 2, 8, 5, 0, 0, 6.2832); ctx.fill();
  for (const side of [-1, 1]) { // claws
    ctx.fillStyle = '#e8762c';
    ctx.beginPath(); ctx.arc(sx + side * 13, sy - 6, 4.6, 0, 6.2832); ctx.fill();
  }
  ctx.fillStyle = '#26221f';
  ctx.beginPath(); ctx.arc(sx - 3, sy - 7, 1.7, 0, 6.2832); ctx.arc(sx + 3, sy - 7, 1.7, 0, 6.2832); ctx.fill();
  ctx.restore();
}

function drawHermitCrab(ctx, c, sx, sy, time) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1.3, 1.3);
  sx = 0; sy = 0;
  ctx.fillStyle = 'rgba(60,40,20,0.25)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 5, 16, 5, 0, 0, 6.2832); ctx.fill();
  const scuttle = Math.sin(time * 16 + c.wobble) * 2.2;
  ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(sx + side * 7, sy + i * 3);
      ctx.lineTo(sx + side * (15 + (i === 1 ? scuttle : -scuttle)), sy + 3 + i * 3);
      ctx.stroke();
    }
  }
  // The borrowed shell: a pale spiral the crab hauls everywhere.
  ctx.fillStyle = '#f6d9c8';
  ctx.beginPath(); ctx.arc(sx - 3, sy - 4, 10.5, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = '#c98a6a'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(sx - 3, sy - 4, 6.8, 0.4, 4.8); ctx.stroke();
  ctx.beginPath(); ctx.arc(sx - 3, sy - 4, 3.4, 0.4, 4.8); ctx.stroke();
  ctx.fillStyle = '#e8762c';
  ctx.beginPath(); ctx.ellipse(sx + 7, sy - 2, 6.4, 4.8, 0, 0, 6.2832); ctx.fill();
  ctx.beginPath(); ctx.arc(sx + 13, sy - 5, 3.8, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#26221f';
  ctx.beginPath(); ctx.arc(sx + 8, sy - 7, 1.6, 0, 6.2832); ctx.arc(sx + 12, sy - 7, 1.6, 0, 6.2832); ctx.fill();
  ctx.restore();
}

/** A jellyfish: translucent bell, trailing tentacles, a glow that warns before the sting. */
function drawJellyfish(ctx, c, sx, sy, time) {
  const pulse = 0.5 + 0.5 * Math.sin(time * 2.6 + c.wobble);
  const R = c.radius * (0.88 + pulse * 0.18);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1.25, 1.25);
  sx = 0; sy = 0;
  // The warning glow: brighter as the survivor closes in.
  const glow = c.stingT > 0 ? 0.10 : 0.20 + pulse * 0.10;
  ctx.fillStyle = `rgba(125,211,252,${glow})`;
  ctx.beginPath(); ctx.arc(sx, sy - 2, R * 1.5, 0, 6.2832); ctx.fill();
  // Tentacles trail below the bell.
  ctx.strokeStyle = 'rgba(165,243,252,0.75)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  for (let i = -2; i <= 2; i++) {
    const sway = Math.sin(time * 3.2 + c.wobble + i * 1.3) * 3.4;
    ctx.beginPath();
    ctx.moveTo(sx + i * 5.4, sy + 2);
    ctx.quadraticCurveTo(sx + i * 5.4 + sway, sy + 11, sx + i * 5.4 - sway, sy + 19 + (i % 2) * 4);
    ctx.stroke();
  }
  // The bell: a glassy dome with a bright heart.
  ctx.fillStyle = 'rgba(186,230,253,0.55)';
  ctx.beginPath(); ctx.arc(sx, sy, R * 0.82, Math.PI, 0); ctx.quadraticCurveTo(sx, sy + 5, sx - R * 0.82, sy); ctx.fill();
  ctx.fillStyle = 'rgba(224,242,254,0.75)';
  ctx.beginPath(); ctx.arc(sx, sy - 2, R * 0.5, Math.PI, 0); ctx.quadraticCurveTo(sx, sy + 3, sx - R * 0.5, sy - 2); ctx.fill();
  ctx.fillStyle = `rgba(56,189,248,${0.55 + pulse * 0.3})`;
  ctx.beginPath(); ctx.arc(sx, sy - 4, R * 0.24, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = 'rgba(240,249,255,0.8)'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(sx, sy, R * 0.82, Math.PI * 1.15, Math.PI * 1.6); ctx.stroke();
  ctx.restore();
}

/** An egret: white wader with an S-neck by day, a flapping silhouette when startled. */
function drawEgret(ctx, c, sx, sy, time) {
  const f = c.facing;
  const lift = c.alt * 46;
  ctx.fillStyle = `rgba(40,60,40,${0.28 - c.alt * 0.12})`;
  ctx.beginPath(); ctx.ellipse(sx, sy + 8, 20 - c.alt * 5, 6 - c.alt * 2, 0, 0, 6.2832); ctx.fill();
  ctx.save();
  ctx.translate(sx, sy - lift);
  ctx.scale(1.3, 1.3);
  sx = 0; sy = 0;
  const flying = c.alt > 0.25;
  if (!flying) {
    // Long wading legs, stepping.
    const step = Math.sin(time * 6 + c.wobble) * 4;
    ctx.strokeStyle = '#3f3a33'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sx - 3, sy - 8); ctx.lineTo(sx - 3 + step * 0.5, sy + 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx + 4, sy - 8); ctx.lineTo(sx + 4 - step * 0.5, sy + 8); ctx.stroke();
  } else {
    // Wings beating wide.
    const flap = Math.sin(time * 15 + c.wobble) * 13;
    ctx.fillStyle = '#f8fafc';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sx, sy - 12);
      ctx.quadraticCurveTo(sx + side * 22, sy - 20 - flap, sx + side * 34, sy - 10 - flap * 0.7);
      ctx.quadraticCurveTo(sx + side * 16, sy - 4, sx, sy - 6);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(148,163,184,0.7)'; ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.strokeStyle = '#3f3a33'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sx - 8 * f, sy - 6); ctx.lineTo(sx - 20 * f, sy - 2); ctx.stroke();
  }
  // Body, S-neck, dagger bill.
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath(); ctx.ellipse(sx, sy - 12, 17, 9.5, 0, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = 'rgba(148,163,184,0.55)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.ellipse(sx, sy - 12, 17, 9.5, 0, 0, 6.2832); ctx.stroke();
  ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sx + 12 * f, sy - 14);
  ctx.quadraticCurveTo(sx + 20 * f, sy - 20, sx + 17 * f, sy - 27);
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath(); ctx.arc(sx + 18 * f, sy - 28, 5, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = '#26221f'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(sx + 22 * f, sy - 28); ctx.lineTo(sx + 33 * f, sy - 26); ctx.stroke();
  ctx.fillStyle = '#26221f';
  ctx.beginPath(); ctx.arc(sx + 19 * f, sy - 29, 1.6, 0, 6.2832); ctx.fill();
  if (!flying && c.state === 'wade') {
    // A fishing peck now and then.
    const peck = Math.max(0, Math.sin(time * 1.4 + c.wobble)) ** 6;
    if (peck > 0.4) {
      ctx.strokeStyle = 'rgba(230,255,250,0.6)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(sx + 26 * f, sy + 6, 6 * peck, 2.4 * peck, 0, 0, 6.2832); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawBoar(ctx, c, sx, sy, time) {
  const f = c.facing;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1.3, 1.3);
  sx = 0; sy = 0;
  ctx.fillStyle = 'rgba(50,40,20,0.28)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 8, 26, 8, 0, 0, 6.2832); ctx.fill();
  const pawing = c.state === 'warn' ? Math.sin(time * 30) * 3 : 0;
  ctx.strokeStyle = '#5d4230'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  for (const [dx, dy] of [[-14, 6], [12, 6], [-8, 8], [16, 8]]) {
    ctx.beginPath(); ctx.moveTo(sx + dx * f, sy + dy - 6); ctx.lineTo(sx + dx * f + (dx > 0 ? pawing : 0), sy + dy + 4); ctx.stroke();
  }
  ctx.fillStyle = '#7a5a3d';
  ctx.beginPath(); ctx.ellipse(sx, sy - 6, 26, 15, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#8a6a47';
  ctx.beginPath(); ctx.ellipse(sx - 4 * f, sy - 10, 18, 10, 0, 0, 6.2832); ctx.fill();
  // Head, snout, tusks, ear.
  ctx.fillStyle = '#7a5a3d';
  ctx.beginPath(); ctx.arc(sx + 24 * f, sy - 8, 11, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#c98a7d';
  ctx.beginPath(); ctx.ellipse(sx + 33 * f, sy - 6, 6, 5, 0, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = '#f5e6c8'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(sx + 30 * f, sy - 2); ctx.quadraticCurveTo(sx + 36 * f, sy - 8, sx + 33 * f, sy - 12); ctx.stroke();
  ctx.fillStyle = '#5d4230';
  ctx.beginPath(); ctx.moveTo(sx + 16 * f, sy - 16); ctx.lineTo(sx + 21 * f, sy - 22); ctx.lineTo(sx + 24 * f, sy - 15); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#26221f';
  ctx.beginPath(); ctx.arc(sx + 26 * f, sy - 11, 2, 0, 6.2832); ctx.fill();
  if (c.state === 'warn') {
    ctx.fillStyle = '#e5484d';
    ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('!', sx, sy - 34);
  }
  ctx.restore();
}

function drawNightHunter(ctx, c, sx, sy, time) {
  const brute = c.kind === 'tidebrute';
  const R = c.radius;
  const crouch = c.state === 'telegraph' ? 5 : 0;
  const shake = c.state === 'telegraph' ? Math.sin(time * 40) * 1.6 : 0;
  ctx.fillStyle = 'rgba(10,16,30,0.4)';
  ctx.beginPath(); ctx.ellipse(sx, sy + R * 0.35, R * 1.05, R * 0.3, 0, 0, 6.2832); ctx.fill();
  // Legs.
  ctx.strokeStyle = brute ? '#3d2c4a' : '#4a2c3a'; ctx.lineWidth = brute ? 6 : 4; ctx.lineCap = 'round';
  const scuttle = Math.sin(time * 10 + c.wobble) * 3;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(sx + side * R * 0.6, sy + i * 5 - 4 + crouch);
      ctx.lineTo(sx + side * (R * 1.25 + (i === 1 ? scuttle : -scuttle)), sy + R * 0.3 + i * 4);
      ctx.stroke();
    }
  }
  // Shell: dark, ridged, barnacled for the brute.
  ctx.fillStyle = brute ? '#4a3560' : '#5d3049';
  ctx.beginPath(); ctx.ellipse(sx + shake, sy - R * 0.25 + crouch, R, R * 0.72, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = brute ? '#5d4474' : '#713d58';
  ctx.beginPath(); ctx.ellipse(sx + shake, sy - R * 0.38 + crouch, R * 0.78, R * 0.5, 0, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = 'rgba(20,12,28,0.5)'; ctx.lineWidth = 2;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath(); ctx.arc(sx + shake + i * R * 0.3, sy - R * 0.3 + crouch, R * 0.34, 3.4, 6.0); ctx.stroke();
  }
  if (brute) {
    ctx.fillStyle = '#cbb8d9';
    for (const [dx, dy] of [[-18, -34], [8, -42], [22, -26], [-4, -24]]) {
      ctx.beginPath(); ctx.arc(sx + dx, sy + dy, 4.4, 0, 6.2832); ctx.fill();
    }
  }
  // Claws.
  for (const side of [-1, 1]) {
    ctx.fillStyle = brute ? '#4a3560' : '#5d3049';
    ctx.beginPath(); ctx.arc(sx + side * R * 0.95 + shake, sy - R * 0.45 + crouch, R * 0.3, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#2c1c34';
    ctx.beginPath(); ctx.arc(sx + side * R * 1.05 + shake, sy - R * 0.52 + crouch, R * 0.14, 0, 6.2832); ctx.fill();
  }
  // Glowing eyes on stalks: the telegraph flare is the danger read.
  const flare = c.state === 'telegraph' ? 1 + Math.sin(time * 26) * 0.35 + 0.7 : 1;
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#2c1c34'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(sx + side * R * 0.28, sy - R * 0.7 + crouch); ctx.lineTo(sx + side * R * 0.34, sy - R * 1.02 + crouch); ctx.stroke();
    ctx.fillStyle = 'rgba(255,180,60,0.30)';
    ctx.beginPath(); ctx.arc(sx + side * R * 0.34, sy - R * 1.05 + crouch, R * 0.2 * flare, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#ffc23d';
    ctx.beginPath(); ctx.arc(sx + side * R * 0.34, sy - R * 1.05 + crouch, R * 0.1 * flare, 0, 6.2832); ctx.fill();
  }
  if (c.state === 'telegraph') {
    ctx.fillStyle = '#ffc23d';
    ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('!', sx, sy - R * 1.35);
  }
}

/** Night glows through the darkness: hunter eyes and jellyfish light, drawn after the light overlay. */
export function drawHunterEyes(ctx, game) {
  for (const c of game.creatures) {
    if (c.kind === 'jellyfish') {
      const sx = viewX(game.cam, c.x), sy = viewY(game.cam, c.y);
      const pulse = 0.5 + 0.5 * Math.sin(game.time * 2.6 + c.wobble);
      ctx.fillStyle = `rgba(125,211,252,${0.16 + pulse * 0.12})`;
      ctx.beginPath(); ctx.arc(sx, sy - 2, c.radius * VIEW_ZOOM * 1.15, 0, 6.2832); ctx.fill();
      ctx.fillStyle = `rgba(186,230,253,${0.5 + pulse * 0.3})`;
      ctx.beginPath(); ctx.arc(sx, sy - 4, c.radius * VIEW_ZOOM * 0.3, 0, 6.2832); ctx.fill();
      continue;
    }
    if (c.kind !== 'mudlurker' && c.kind !== 'tidebrute') continue;
    const R = c.radius * VIEW_ZOOM;
    const crouch = (c.state === 'telegraph' ? 5 : 0) * VIEW_ZOOM;
    const sx = viewX(game.cam, c.x), sy = viewY(game.cam, c.y);
    const flare = c.state === 'telegraph' ? 1.7 + Math.sin(game.time * 26) * 0.35 : 1;
    for (const side of [-1, 1]) {
      const ex = sx + side * R * 0.34, ey = sy - R * 1.05 + crouch;
      ctx.fillStyle = 'rgba(255,180,60,0.28)';
      ctx.beginPath(); ctx.arc(ex, ey, R * 0.22 * flare, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#ffd23d';
      ctx.beginPath(); ctx.arc(ex, ey, R * 0.105 * flare, 0, 6.2832); ctx.fill();
    }
  }
}
