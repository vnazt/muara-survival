// player.js — the survivor: WASD movement with a stamina sprint, wading the shallows
// and rafting the deep channels as the tide allows, mouse-aimed swings that chop and
// fight, contextual gathering with E (including the low tide's clay and shells),
// eating and bandaging, and the health / hunger / stamina pressures that make the
// delta a survival game.

import { clamp, dist } from './world.js';
import { depthAt, DEEP_DEPTH } from './tide.js';
import { addItem, itemCount, startCooking, sleepAtShelter, nearestStructure, collectTrap, drinkFromBarrel } from './crafting.js';
import { damageCreature } from './creatures.js';

/** A fresh survivor standing at (x, y) with empty pockets and full bars. */
export function createPlayer(x, y) {
  return {
    x, y, vx: 0, vy: 0,
    hp: 100, hunger: 100, stamina: 100,
    facing: 1, aimAngle: 0,
    swingT: 0, swingCooldown: 0, hurtT: 0, stingT: 0, walkPhase: 0, moving: false,
    inv: null, // set by main from crafting.createInventory
    gear: { spear: false, torch: false, pot: false, raft: false },
    selectedSlot: 3, // hotbar selection (berries by default)
    dead: false,
  };
}

/** Hurt the player: knockback, red flash, screen shake, and death at zero health. */
export function damagePlayer(game, amount, fromX, fromY) {
  const p = game.player;
  if (p.dead) return;
  p.hp = clamp(p.hp - amount, 0, 100);
  p.hurtT = 0.35;
  const d = Math.max(1, dist(p.x, p.y, fromX, fromY));
  p.x += ((p.x - fromX) / d) * 16;
  p.y += ((p.y - fromY) / d) * 16;
  game.shake = Math.min(10, game.shake + 6);
  game.sound.hurt();
  game.sparkle(p.x, p.y - 20, '#fca5a5');
  if (p.hp <= 0) {
    p.dead = true;
    game.over = true;
    game.showBanner('The delta claims another', `You survived ${game.stats.nightsSurvived} night${game.stats.nightsSurvived === 1 ? '' : 's'} — press Enter to try again`);
  }
}

/** Eat the best food carried: cooked first, then berries, then raw at a risk. */
export function eatFood(game) {
  const p = game.player;
  const cooked = [['meatCooked', 40, 4], ['crabCooked', 30, 2], ['fishCooked', 28, 2]];
  for (const [item, hunger, hp] of cooked) {
    if (itemCount(game, item) > 0) {
      addItem(game, item, -1);
      p.hunger = clamp(p.hunger + hunger, 0, 100);
      p.hp = clamp(p.hp + hp, 0, 100);
      game.sound.eat();
      game.addPopup(p.x, p.y - 48, `+${hunger} Hunger`, '#fbbf24');
      return true;
    }
  }
  if (itemCount(game, 'coconut') > 0) {
    addItem(game, 'coconut', -1);
    p.hunger = clamp(p.hunger + 18, 0, 100);
    p.stamina = clamp(p.stamina + 14, 0, 100);
    game.sound.eat();
    game.addPopup(p.x, p.y - 48, '+18 Hunger', '#fbbf24');
    game.addPopup(p.x, p.y - 66, '+14 Stamina', '#7dd3fc');
    return true;
  }
  if (itemCount(game, 'berries') > 0) {
    addItem(game, 'berries', -1);
    p.hunger = clamp(p.hunger + 12, 0, 100);
    game.sound.eat();
    game.addPopup(p.x, p.y - 48, '+12 Hunger', '#c4b5fd');
    return true;
  }
  const raw = [['meatRaw', 12], ['crabRaw', 10], ['fishRaw', 10]];
  for (const [item, hunger] of raw) {
    if (itemCount(game, item) > 0) {
      addItem(game, item, -1);
      p.hunger = clamp(p.hunger + hunger, 0, 100);
      game.sound.eat();
      if (game.rng() < 0.25) {
        p.hp = clamp(p.hp - 6, 0, 100);
        game.addPopup(p.x, p.y - 48, 'Spoiled! -6 Health', '#fca5a5');
      } else {
        game.addPopup(p.x, p.y - 48, `+${hunger} Hunger`, '#fbbf24');
      }
      return true;
    }
  }
  game.addPopup(p.x, p.y - 48, 'No food — gather berries or fish', '#f5e6c8');
  return false;
}

/** Use a bandage to restore health. */
export function useBandage(game) {
  const p = game.player;
  if (itemCount(game, 'bandage') <= 0) { game.addPopup(p.x, p.y - 48, 'No bandage — craft one from fiber', '#f5e6c8'); return false; }
  if (p.hp >= 100) { game.addPopup(p.x, p.y - 48, 'Health is full', '#f5e6c8'); return false; }
  addItem(game, 'bandage', -1);
  p.hp = clamp(p.hp + 35, 0, 100);
  game.sound.eat();
  game.addPopup(p.x, p.y - 48, '+35 Health', '#fca5a5');
  game.sparkle(p.x, p.y - 24, '#fca5a5');
  return true;
}

/** The nearest gatherable thing within reach, with what E would do to it. */
export function gatherTarget(game) {
  const p = game.player;
  let best = null, bestD = 52;
  for (const r of game.world.resources) {
    const d = dist(p.x, p.y, r.x, r.y);
    if (d >= bestD) continue;
    if (r.type === 'berry' && r.amount > 0) { best = { kind: 'berry', r }; bestD = d; }
    else if (r.type === 'fiber' && r.amount > 0) { best = { kind: 'fiber', r }; bestD = d; }
    else if (r.type === 'driftwood' && r.amount > 0) { best = { kind: 'driftwood', r }; bestD = d; }
    else if (r.type === 'rock' && r.amount > 0) { best = { kind: 'rock', r }; bestD = d; }
    else if (r.type === 'fishspot' && r.amount > 0) { best = { kind: 'fish', r }; bestD = d; }
    else if (r.type === 'claybed' && r.amount > 0 && depthAt(game.world, r.x, r.y) <= 0) { best = { kind: 'clay', r }; bestD = d; }
    else if (r.type === 'shellbed' && r.amount > 0 && depthAt(game.world, r.x, r.y) <= 0) { best = { kind: 'shells', r }; bestD = d; }
    else if (r.type === 'palm' && r.amount > 0) { best = { kind: 'coconut', r }; bestD = d; }
    else if (r.type === 'feather' && r.amount > 0) { best = { kind: 'feather', r }; bestD = d; }
  }
  for (const c of game.creatures) {
    if (c.kind !== 'crab' && c.kind !== 'hermitcrab') continue;
    const d = dist(p.x, p.y, c.x, c.y);
    if (d < 46 && d < bestD) { best = { kind: c.kind === 'crab' ? 'crab' : 'hermit', c }; bestD = d; }
  }
  return best;
}

/** Pressing E: gather the nearest thing, else tend structures (trap, barrel, fire, shelter). */
export function interact(game) {
  const p = game.player;
  const target = gatherTarget(game);
  if (target) {
    const { kind, r, c } = target;
    if (kind === 'berry') {
      r.amount = 0; r.respawnT = 55;
      addItem(game, 'berries', 2); game.stats.gathered++;
      game.addPopup(r.x, r.y - 26, '+2 Berries', '#c4b5fd');
      game.sound.pickup(); game.sparkle(r.x, r.y - 12, '#a78bfa');
    } else if (kind === 'fiber') {
      r.amount = 0; r.respawnT = 40;
      addItem(game, 'fiber', 1); game.stats.gathered++;
      game.addPopup(r.x, r.y - 26, '+1 Fiber', '#a7f3a0');
      game.sound.pickup(); game.sparkle(r.x, r.y - 12, '#8fd06a');
    } else if (kind === 'driftwood') {
      r.amount = 0;
      addItem(game, 'wood', 1); game.stats.gathered++; game.stats.woodGained++;
      game.addPopup(r.x, r.y - 22, '+1 Wood', '#e8c96a');
      game.sound.pickup(); game.sparkle(r.x, r.y - 8, '#e8c96a');
    } else if (kind === 'rock') {
      r.amount--;
      addItem(game, 'stone', 1); game.stats.gathered++;
      game.addPopup(r.x, r.y - 28, '+1 Stone', '#cbd5e1');
      game.sound.chop(); game.sparkle(r.x, r.y - 12, '#cbd5e1');
    } else if (kind === 'clay') {
      r.amount = 0; r.respawnT = 50;
      addItem(game, 'clay', 2); game.stats.gathered++; game.stats.tideGathered = (game.stats.tideGathered || 0) + 2;
      game.addPopup(r.x, r.y - 26, '+2 Clay', '#d6c7a8');
      game.sound.pickup(); game.sparkle(r.x, r.y - 10, '#d6c7a8');
    } else if (kind === 'shells') {
      r.amount = 0; r.respawnT = 50;
      addItem(game, 'shells', 2); game.stats.gathered++; game.stats.tideGathered = (game.stats.tideGathered || 0) + 2;
      game.addPopup(r.x, r.y - 26, '+2 Shells', '#f6d9c8');
      game.sound.pickup(); game.sparkle(r.x, r.y - 10, '#f6d9c8');
    } else if (kind === 'coconut') {
      r.amount = 0; r.respawnT = 45;
      addItem(game, 'coconut', 1); game.stats.gathered++;
      game.addPopup(r.x, r.y - 64, '+1 Coconut', '#d9b380');
      game.sound.pickup(); game.sparkle(r.x, r.y - 52, '#d9b380');
    } else if (kind === 'feather') {
      r.amount = 0;
      addItem(game, 'feather', 1); game.stats.gathered++;
      game.addPopup(r.x, r.y - 24, '+1 Feather', '#f8fafc');
      game.sound.pickup(); game.sparkle(r.x, r.y - 10, '#f8fafc');
    } else if (kind === 'fish') {
      const caught = p.gear.spear || r.markedT > 0 || game.rng() < 0.62;
      r.amount = 0; r.respawnT = 18; r.markedT = 0;
      if (caught) {
        addItem(game, 'fishRaw', 1); game.stats.gathered++;
        game.addPopup(r.x, r.y - 22, '+1 Raw fish', '#7dd3fc');
        game.sound.splash(); game.sound.pickup();
      } else {
        game.addPopup(r.x, r.y - 22, 'It slipped away…', '#bae6fd');
        game.sound.splash();
      }
      game.ripple(r.x, r.y);
    } else if (kind === 'crab') {
      c.dead = true;
      addItem(game, 'crabRaw', 1); game.stats.gathered++;
      game.addPopup(c.x, c.y - 24, '+1 Raw crab', '#ffb35c');
      game.sound.pickup(); game.sparkle(c.x, c.y - 8, '#ffb35c');
    } else if (kind === 'hermit') {
      c.dead = true;
      addItem(game, 'shells', 1); game.stats.gathered++; game.stats.tideGathered = (game.stats.tideGathered || 0) + 1;
      game.addPopup(c.x, c.y - 24, '+1 Shells', '#f6d9c8');
      game.sound.pickup(); game.sparkle(c.x, c.y - 8, '#f6d9c8');
    }
    return true;
  }
  if (collectTrap(game)) return true;
  if (drinkFromBarrel(game)) return true;
  if (startCooking(game)) { game.addPopup(p.x, p.y - 48, 'Cooking…', '#ffd27a'); return true; }
  if (nearestStructure(game, 'shelter', 70) && (game.night || game.cycleT > 0.5)) return sleepAtShelter(game);
  return false;
}

/** One swing toward the mouse: chops mangroves, strikes creatures, costs stamina. */
export function playerAttack(game) {
  const p = game.player;
  if (p.swingCooldown > 0 || p.dead) return;
  p.swingCooldown = 0.34;
  p.swingT = 0.26;
  p.stamina = clamp(p.stamina - 5, 0, 100);
  game.sound.swing();
  const range = p.gear.spear ? 88 : 64;
  const damage = p.gear.spear ? 20 : 12;
  const inArc = (x, y, slack) => {
    const d = dist(p.x, p.y, x, y);
    if (d > range + slack) return false;
    const a = Math.atan2(y - p.y, x - p.x);
    let diff = Math.abs(a - p.aimAngle);
    if (diff > Math.PI) diff = 6.2832 - diff;
    return diff < 1.05;
  };
  let hitSomething = false;
  for (const c of game.creatures) {
    if (c.kind === 'crab') continue;
    if (inArc(c.x, c.y, c.radius)) {
      const d = Math.max(1, dist(p.x, p.y, c.x, c.y));
      damageCreature(game, c, damage, (c.x - p.x) / d, (c.y - p.y) / d);
      hitSomething = true;
    }
  }
  for (const r of game.world.resources) {
    if (r.type === 'mangrove' && r.hp > 0 && inArc(r.x, r.y, 14)) {
      r.hp--;
      hitSomething = true;
      game.sound.chop();
      game.sparkle(r.x, r.y - 24, '#a7f3a0');
      if (r.hp <= 0) {
        addItem(game, 'wood', r.amount);
        game.stats.gathered++; game.stats.woodGained += r.amount;
        game.addPopup(r.x, r.y - 60, `+${r.amount} Wood`, '#e8c96a');
        game.sound.pickup();
      } else {
        game.addPopup(r.x, r.y - 60, 'Chop!', '#f5e6c8');
      }
    } else if (r.type === 'rock' && r.amount > 0 && inArc(r.x, r.y, 10)) {
      r.amount--;
      addItem(game, 'stone', 1); game.stats.gathered++;
      game.addPopup(r.x, r.y - 28, '+1 Stone', '#cbd5e1');
      game.sound.chop(); hitSomething = true;
    } else if (r.type === 'driftwood' && r.amount > 0 && inArc(r.x, r.y, 8)) {
      r.amount = 0;
      addItem(game, 'wood', 1); game.stats.gathered++; game.stats.woodGained++;
      game.addPopup(r.x, r.y - 22, '+1 Wood', '#e8c96a');
      game.sound.pickup(); hitSomething = true;
    }
  }
  if (!hitSomething && depthAt(game.world, game.mouseWorld.x, game.mouseWorld.y) > 0) game.ripple(game.mouseWorld.x, game.mouseWorld.y);
}

/** Can the player stand at (x, y)? Deep water (without a raft), trunks, rocks, structures block. Gates do not. */
function playerBlocked(game, x, y) {
  if (!game.player.gear.raft && depthAt(game.world, x, y) > DEEP_DEPTH) return true;
  for (const r of game.world.resources) {
    if (r.type === 'mangrove' && r.hp > 0 && dist(x, y, r.x, r.y) < 15) return true;
    if (r.type === 'palm' && dist(x, y, r.x, r.y) < 13) return true;
    if (r.type === 'rock' && dist(x, y, r.x, r.y) < 17) return true;
  }
  for (const s of game.structures) {
    if (s.type === 'campfire' && dist(x, y, s.x, s.y) < 17) return true;
    if (s.type === 'wall' && dist(x, y, s.x, s.y) < 20) return true;
    if (s.type === 'shelter' && dist(x, y, s.x, s.y) < 22) return true;
    if (s.type === 'lanternpost' && dist(x, y, s.x, s.y) < 13) return true;
    if (s.type === 'rainbarrel' && dist(x, y, s.x, s.y) < 18) return true;
    // gates and fish traps never block the survivor
  }
  return false;
}

/** One frame of the survivor: movement, stamina, hunger pressure, recovery. */
export function updatePlayer(game, dt, hungerMultiplier) {
  const p = game.player;
  if (p.dead) return;
  const input = game.input;
  let mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let my = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  const len = Math.hypot(mx, my) || 1;
  mx /= len; my /= len;
  p.moving = mx !== 0 || my !== 0;
  const sprinting = input.sprint && p.moving && p.stamina > 1;
  // The water sets the pace: dry land is quick, wading is slow, a raft is swift.
  const depth = depthAt(game.world, p.x, p.y);
  let speed;
  if (depth > DEEP_DEPTH) speed = 208;                    // rafting the channel
  else if (depth > 0) speed = p.gear.raft ? 192 : 88;     // rafting or wading the shallows
  else speed = sprinting ? 248 : 158;
  if (p.stingT > 0) { speed *= 0.55; p.stingT -= dt; }    // a jellyfish sting numbs the legs
  if (sprinting) p.stamina = clamp(p.stamina - 17 * dt, 0, 100);
  else p.stamina = clamp(p.stamina + (p.moving ? 7 : 15) * dt, 0, 100);

  const nx = clamp(p.x + mx * speed * dt, 24, 2376);
  const ny = clamp(p.y + my * speed * dt, 24, 1576);
  if (!playerBlocked(game, nx, p.y)) p.x = nx;
  if (!playerBlocked(game, p.x, ny)) p.y = ny;
  if (p.moving) {
    p.walkPhase += dt * (sprinting ? 13 : 9);
    if (depthAt(game.world, p.x, p.y) > 0 && Math.random() < dt * 6) game.ripple(p.x, p.y + 8);
  }
  p.aimAngle = Math.atan2(game.mouseWorld.y - p.y, game.mouseWorld.x - p.x);
  p.facing = Math.cos(p.aimAngle) >= 0 ? 1 : -1;
  if (p.swingT > 0) p.swingT -= dt;
  if (p.swingCooldown > 0) p.swingCooldown -= dt;
  if (p.hurtT > 0) p.hurtT -= dt;

  // Hunger always falls; starvation bites health; a full belly heals.
  p.hunger = clamp(p.hunger - 0.42 * hungerMultiplier * dt * (sprinting ? 1.5 : 1), 0, 100);
  if (p.hunger <= 0) {
    p.hp = clamp(p.hp - 1.3 * dt, 0, 100);
    if (p.hp <= 0) damagePlayer(game, 1, p.x, p.y - 1);
  } else if (p.hunger > 62 && p.hp < 100) {
    p.hp = clamp(p.hp + 0.7 * dt, 0, 100);
  }
}

// ------------------------------------------------------------------ survivor art

/** Draw the survivor at screen position (sx, sy): straw hat, teal shirt, backpack, spear. */
export function drawPlayer(ctx, game, sx, sy) {
  const p = game.player;
  const f = p.facing;
  const depth = depthAt(game.world, p.x, p.y);
  const rafting = p.gear.raft && depth > 0;
  // A pale ground ring keeps the survivor readable against any terrain.
  ctx.strokeStyle = 'rgba(255,248,220,0.55)';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.ellipse(sx, sy + 7, 24, 8.5, 0, 0, 6.2832); ctx.stroke();
  if (rafting) drawRaftUnder(ctx, sx, sy, game.time, p.facing);
  // The survivor is drawn large: a chunky, readable figure at any shrink.
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1.8, 1.8);
  sx = 0; sy = 0;
  const bob = p.moving ? Math.abs(Math.sin(p.walkPhase)) * 3 : Math.sin(game.time * 2.2) * 0.8;
  const legSwing = p.moving ? Math.sin(p.walkPhase) * 7 : 0;
  ctx.fillStyle = 'rgba(30,50,30,0.3)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 6, 20, 7, 0, 0, 6.2832); ctx.fill();

  const y = sy - bob;
  // Legs and boots.
  ctx.strokeStyle = '#5d4230'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx - 4, y - 12); ctx.lineTo(sx - 5 + legSwing * 0.7, y + 4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(sx + 4, y - 12); ctx.lineTo(sx + 5 - legSwing * 0.7, y + 4); ctx.stroke();
  if (depth > 0 && !rafting) { // wading: the waterline swallows the boots
    ctx.fillStyle = 'rgba(70,181,171,0.5)';
    ctx.beginPath(); ctx.ellipse(sx, sy + 4, 15, 4.6, 0, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = 'rgba(235,255,250,0.5)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(sx, sy + 4, 15, 4.6, 0, 0, 6.2832); ctx.stroke();
  }
  // Backpack behind the body.
  ctx.fillStyle = '#b45309';
  ctx.fillRect(sx - 13 * f - 5, y - 34, 10, 18);
  ctx.fillStyle = '#92400e';
  ctx.fillRect(sx - 13 * f - 5, y - 34, 10, 5);
  // Body: teal shirt, belt, shorts.
  ctx.fillStyle = '#7c4a2d';
  ctx.fillRect(sx - 9, y - 16, 18, 7);
  ctx.fillStyle = '#14b8a6';
  ctx.beginPath();
  ctx.moveTo(sx - 11, y - 36); ctx.lineTo(sx + 11, y - 36); ctx.lineTo(sx + 9, y - 15); ctx.lineTo(sx - 9, y - 15);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#0f766e';
  ctx.fillRect(sx - 11, y - 20, 22, 3);
  // Head, hair, straw hat.
  ctx.fillStyle = '#f2c29b';
  ctx.beginPath(); ctx.arc(sx + 2 * f, y - 44, 9.5, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#26221f';
  ctx.beginPath(); ctx.arc(sx + 6 * f, y - 45, 1.8, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#e8c96a';
  ctx.beginPath(); ctx.ellipse(sx + 1 * f, y - 51, 15, 4.6, 0, 0, 6.2832); ctx.fill();
  ctx.beginPath(); ctx.arc(sx + 1 * f, y - 52, 8.5, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#c9a84c';
  ctx.fillRect(sx - 8 + f, y - 53, 17, 2.6);
  // Arm + tool: the swing sweeps an arc toward the mouse.
  const swingPhase = p.swingT > 0 ? 1 - p.swingT / 0.26 : 0;
  const armAngle = p.swingT > 0 ? p.aimAngle - 1.1 + swingPhase * 2.0 : p.aimAngle + 0.35;
  const handX = sx + Math.cos(armAngle) * 17, handY = y - 30 + Math.sin(armAngle) * 17;
  ctx.strokeStyle = '#f2c29b'; ctx.lineWidth = 5.5;
  ctx.beginPath(); ctx.moveTo(sx + 6 * f, y - 32); ctx.lineTo(handX, handY); ctx.stroke();
  if (p.swingT > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(sx, y - 28, p.gear.spear ? 46 : 34, p.aimAngle - 1.0, p.aimAngle - 1.0 + swingPhase * 2.0);
    ctx.stroke();
  }
  if (p.gear.spear) {
    const tipX = handX + Math.cos(armAngle) * 34, tipY = handY + Math.sin(armAngle) * 34;
    ctx.strokeStyle = '#8a6238'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(handX - Math.cos(armAngle) * 8, handY - Math.sin(armAngle) * 8); ctx.lineTo(tipX, tipY); ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(tipX + Math.cos(armAngle) * 8, tipY + Math.sin(armAngle) * 8);
    ctx.lineTo(tipX + Math.cos(armAngle + 2.4) * 5, tipY + Math.sin(armAngle + 2.4) * 5);
    ctx.lineTo(tipX + Math.cos(armAngle - 2.4) * 5, tipY + Math.sin(armAngle - 2.4) * 5);
    ctx.closePath(); ctx.fill();
  } else if (p.gear.torch) {
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(handX, handY + 4); ctx.lineTo(handX, handY - 10); ctx.stroke();
    const flick = Math.sin(game.time * 13) * 1.6;
    ctx.fillStyle = '#f97316';
    ctx.beginPath(); ctx.ellipse(handX, handY - 16, 5, 8 + flick, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.ellipse(handX, handY - 15, 2.6, 4.6 + flick * 0.5, 0, 0, 6.2832); ctx.fill();
  }
  if (p.hurtT > 0) {
    ctx.fillStyle = 'rgba(229,72,77,0.4)';
    ctx.beginPath(); ctx.arc(sx, y - 28, 26, 0, 6.2832); ctx.fill();
  }
  if (p.stingT > 0) {
    ctx.strokeStyle = `rgba(125,211,252,${0.35 + Math.sin(game.time * 14) * 0.2})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(sx, y - 28, 27, 0, 6.2832); ctx.stroke();
  }
  // Cooking progress ring while food is on the fire.
  if (game.cooking) {
    ctx.strokeStyle = 'rgba(30,20,10,0.6)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(sx, y - 66, 11, 0, 6.2832); ctx.stroke();
    ctx.strokeStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(sx, y - 66, 11, -1.57, -1.57 + 6.2832 * (game.cooking.t / game.cooking.need)); ctx.stroke();
  }
  ctx.restore();
}

/** Lashed logs under the survivor's feet, bobbing on the channel. */
function drawRaftUnder(ctx, sx, sy, time, facing) {
  const bob = Math.sin(time * 2.1) * 1.6;
  ctx.save();
  ctx.translate(sx, sy + 6 + bob);
  ctx.rotate(facing * 0.04);
  ctx.fillStyle = 'rgba(20,70,80,0.3)';
  ctx.beginPath(); ctx.ellipse(0, 5, 40, 9, 0, 0, 6.2832); ctx.fill();
  for (let i = -2; i <= 2; i++) {
    ctx.fillStyle = i % 2 ? '#a97c50' : '#96683e';
    ctx.beginPath(); ctx.ellipse(i * 11, Math.abs(i) * 1.6, 6.4, 15, 0, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = 'rgba(90,64,38,0.5)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(i * 11, Math.abs(i) * 1.6, 6.4, 15, 0, 0, 6.2832); ctx.stroke();
  }
  ctx.strokeStyle = '#c9a876'; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(-26, -6); ctx.lineTo(26, -6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-26, 7); ctx.lineTo(26, 7); ctx.stroke();
  ctx.restore();
}

/** The survivor's raft waiting at the shore while they work on land. */
export function drawMooredRaft(ctx, sx, sy, time) {
  drawRaftUnder(ctx, sx, sy, time, 1);
  ctx.strokeStyle = 'rgba(201,168,118,0.85)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(sx - 24, sy - 2); ctx.quadraticCurveTo(sx - 34, sy - 10, sx - 42, sy - 6); ctx.stroke();
}
