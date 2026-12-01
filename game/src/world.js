// world.js — the tidal delta itself: seeded terrain generation (water channels, sand bars,
// mangrove flats, grass), resource placement, the pre-rendered ground, terrain queries the
// rest of the game collides with, and the day-night light curve.

export const WORLD_W = 2400;
export const WORLD_H = 1600;
export const TILE = 40;
export const COLS = WORLD_W / TILE;
export const ROWS = WORLD_H / TILE;

// The camera looks at the world through a 1.4× zoom: the visible window is
// 1280/VIEW_ZOOM × 720/VIEW_ZOOM world pixels, centred on cam + (640, 360).
// World drawing happens in pre-zoom coordinates (world − cam) under a canvas
// transform; anything drawn in screen space maps through viewX/viewY.
export const VIEW_ZOOM = 1.4;

/** Screen x of a world x, for overlays drawn outside the zoom transform. */
export function viewX(cam, wx) { return 640 + (wx - cam.x - 640) * VIEW_ZOOM; }

/** Screen y of a world y, for overlays drawn outside the zoom transform. */
export function viewY(cam, wy) { return 360 + (wy - cam.y - 360) * VIEW_ZOOM; }

/** Keep the zoomed view window inside the world horizontally. */
export function clampCamX(x) { return clamp(x, 640 / VIEW_ZOOM - 640, WORLD_W - 640 / VIEW_ZOOM - 640); }

/** Keep the zoomed view window inside the world vertically. */
export function clampCamY(y) { return clamp(y, 360 / VIEW_ZOOM - 360, WORLD_H - 360 / VIEW_ZOOM - 360); }

// Terrain kinds stored per tile.
export const T_DEEP = 0;    // deep channel water: blocks walking
export const T_SHALLOW = 1; // wadeable water: slows the player, fish live here
export const T_SAND = 2;    // golden sand bars and shores
export const T_GRASS = 3;   // grass flats
export const T_MUD = 4;     // wet mudflat beside the channels

/** Deterministic seeded random generator (mulberry32). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clamp a number into [lo, hi]. */
export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

/** Distance between two points. */
export function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }

/** Linear interpolation. */
export function lerp(a, b, t) { return a + (b - a) * t; }

// ------------------------------------------------------------------ day cycle

// One full day lasts CYCLE_SECONDS of play. Cycle position t runs 0..1:
// dawn 0.00, morning 0.12, midday 0.30, dusk 0.56, nightfall 0.68, deep night 0.80.
export const CYCLE_SECONDS = 150;

/** The named phase of the day at cycle position t. */
export function phaseAt(t) {
  if (t < 0.10) return 'Dawn';
  if (t < 0.30) return 'Morning';
  if (t < 0.52) return 'Midday';
  if (t < 0.66) return 'Dusk';
  return 'Night';
}

/** True when the night creatures hunt. */
export function isNightAt(t) { return t >= 0.66; }

/** How dark the world is at cycle position t: 0 in full day, up to 0.62 at deep night. */
export function darknessAt(t) {
  if (t < 0.10) return lerp(0.30, 0.02, t / 0.10);          // dawn lifts
  if (t < 0.52) return 0.0;                                  // full day
  if (t < 0.66) return lerp(0.02, 0.55, (t - 0.52) / 0.14);  // dusk falls
  if (t < 0.94) return lerp(0.55, 0.62, (t - 0.66) / 0.28);  // deep night
  return lerp(0.62, 0.30, (t - 0.94) / 0.06);                // first light
}

/** The colour wash of the sky light at cycle position t (drawn over the world). */
export function skyTintAt(t) {
  if (t < 0.10) return 'rgba(255,176,84,0.16)';   // dawn gold
  if (t < 0.52) return 'rgba(255,244,190,0.04)';  // bright day
  if (t < 0.66) return 'rgba(255,116,44,0.24)';   // dusk orange
  return 'rgba(24,44,128,0.14)';                  // night blue
}

// ------------------------------------------------------------------ terrain

/** Tile index helpers. */
export function tileIndex(tx, ty) { return ty * COLS + tx; }
export function tileAt(world, x, y) {
  const tx = clamp(Math.floor(x / TILE), 0, COLS - 1);
  const ty = clamp(Math.floor(y / TILE), 0, ROWS - 1);
  return world.tiles[tileIndex(tx, ty)];
}
export function isDeepWater(world, x, y) { return tileAt(world, x, y) === T_DEEP; }
export function isShallowWater(world, x, y) { return tileAt(world, x, y) === T_SHALLOW; }
export function isWater(world, x, y) { const k = tileAt(world, x, y); return k === T_DEEP || k === T_SHALLOW; }

/** Carve one meandering channel of water through the tile grid. */
function carveChannel(tiles, rng, horizontal, base, amp, freq, phase, halfWidth) {
  for (let tx = 0; tx < COLS; tx++) {
    for (let ty = 0; ty < ROWS; ty++) {
      const along = horizontal ? tx : ty;
      const across = horizontal ? ty : tx;
      const centre = base + Math.sin(along * freq + phase) * amp + Math.sin(along * freq * 2.7 + phase * 2.1) * amp * 0.35;
      const w = halfWidth * (0.8 + 0.4 * Math.sin(along * 0.11 + phase));
      const d = Math.abs(across - centre);
      const i = tileIndex(tx, ty);
      if (d < w * 0.55) tiles[i] = T_DEEP;
      else if (d < w && tiles[i] !== T_DEEP) tiles[i] = T_SHALLOW;
    }
  }
}

/** Generate the delta: tiles, a pre-rendered ground canvas, and every gatherable resource. */
export function createWorld(seed) {
  const rng = mulberry32(seed);
  const tiles = new Uint8Array(COLS * ROWS).fill(T_GRASS);
  const shade = new Float32Array(COLS * ROWS);
  for (let i = 0; i < shade.length; i++) shade[i] = rng();

  // Three channels and a lagoon shape the delta.
  carveChannel(tiles, rng, true, ROWS * 0.62, 3.2, 0.16, rng() * 6.28, 3.4);
  carveChannel(tiles, rng, true, ROWS * 0.24, 2.4, 0.21, rng() * 6.28, 2.2);
  carveChannel(tiles, rng, false, COLS * 0.78, 2.6, 0.19, rng() * 6.28, 2.6);
  const lagoonX = COLS * 0.18, lagoonY = ROWS * 0.78;
  for (let tx = 0; tx < COLS; tx++) {
    for (let ty = 0; ty < ROWS; ty++) {
      const d = Math.hypot((tx - lagoonX) / 7.5, (ty - lagoonY) / 4.6);
      const i = tileIndex(tx, ty);
      if (d < 0.62) tiles[i] = T_DEEP;
      else if (d < 1.0 && tiles[i] !== T_DEEP) tiles[i] = T_SHALLOW;
    }
  }
  // Shores: sand beside water, mud in wet patches beside shallow water.
  const base = Uint8Array.from(tiles);
  for (let tx = 0; tx < COLS; tx++) {
    for (let ty = 0; ty < ROWS; ty++) {
      const i = tileIndex(tx, ty);
      if (base[i] !== T_GRASS) continue;
      let nearWater = false, nearShallow = false;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const nx = tx + dx, ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          const k = base[tileIndex(nx, ny)];
          if (k === T_DEEP || k === T_SHALLOW) nearWater = true;
          if (k === T_SHALLOW) nearShallow = true;
        }
      }
      if (nearShallow && shade[i] < 0.55) tiles[i] = T_MUD;
      else if (nearWater) tiles[i] = T_SAND;
    }
  }

  const world = { tiles, shade, resources: [], ground: null, seed };
  placeResources(world, rng);
  world.ground = renderGround(world, rng);
  return world;
}

/** Scatter mangroves, rocks, berry bushes, fiber tufts, driftwood, crab holes and fish spots. */
function placeResources(world, rng) {
  const put = (type, x, y, extra) => world.resources.push(Object.assign(
    { type, x, y, amount: 1, hp: 1, respawnT: 0, wobble: rng() * 6.28 }, extra || {}));
  const randomTileOfKind = (kinds, tries) => {
    for (let n = 0; n < (tries || 60); n++) {
      const tx = 2 + Math.floor(rng() * (COLS - 4));
      const ty = 2 + Math.floor(rng() * (ROWS - 4));
      if (kinds.includes(world.tiles[tileIndex(tx, ty)])) {
        return { x: tx * TILE + 8 + rng() * 24, y: ty * TILE + 8 + rng() * 24 };
      }
    }
    return null;
  };
  const nearKind = (x, y, kind, radiusTiles) => {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    for (let dx = -radiusTiles; dx <= radiusTiles; dx++) {
      for (let dy = -radiusTiles; dy <= radiusTiles; dy++) {
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        if (world.tiles[tileIndex(nx, ny)] === kind) return true;
      }
    }
    return false;
  };

  // Mangrove clusters on mud and sand beside the water.
  for (let c = 0; c < 13; c++) {
    const centre = randomTileOfKind([T_MUD, T_SAND]);
    if (!centre) continue;
    const trees = 3 + Math.floor(rng() * 4);
    for (let n = 0; n < trees; n++) {
      const x = centre.x + (rng() - 0.5) * 150;
      const y = centre.y + (rng() - 0.5) * 110;
      if (!isDeepWater(world, x, y)) put('mangrove', x, y, { hp: 3, amount: 2 + Math.floor(rng() * 2) });
    }
  }
  for (let n = 0; n < 24; n++) { const p = randomTileOfKind([T_GRASS, T_SAND]); if (p) put('rock', p.x, p.y, { amount: 3 }); }
  for (let n = 0; n < 17; n++) { const p = randomTileOfKind([T_GRASS]); if (p) put('berry', p.x, p.y, { amount: 2 }); }
  for (let n = 0; n < 32; n++) { const p = randomTileOfKind([T_GRASS, T_SAND]); if (p) put('fiber', p.x, p.y, { amount: 1 }); }
  for (let n = 0; n < 20; n++) {
    const p = randomTileOfKind([T_SAND]);
    if (p && nearKind(p.x, p.y, T_SHALLOW, 2)) put('driftwood', p.x, p.y, { amount: 1 });
  }
  for (let n = 0; n < 11; n++) {
    const p = randomTileOfKind([T_SAND, T_MUD]);
    if (p && nearKind(p.x, p.y, T_SHALLOW, 2)) put('crabhole', p.x, p.y, { amount: 1 });
  }
  for (let n = 0; n < 9; n++) { const p = randomTileOfKind([T_SHALLOW]); if (p) put('fishspot', p.x, p.y, { amount: 1 }); }
}

/** Find a scenic camp spot: a clearing on sand beside shallow water, resources in a ring around it. */
export function findCampSpot(world) {
  let best = null, bestScore = -1;
  for (let tx = 4; tx < COLS - 4; tx++) {
    for (let ty = 4; ty < ROWS - 4; ty++) {
      const kind = world.tiles[tileIndex(tx, ty)];
      if (kind !== T_SAND && kind !== T_GRASS) continue;
      const x = tx * TILE + 20, y = ty * TILE + 20;
      let score = 0, blocked = false;
      for (const r of world.resources) {
        const d = dist(x, y, r.x, r.y);
        if (r.type === 'mangrove' && d < 120) { blocked = true; break; }
        if (d < 110 || d > 520) continue;
        if (r.type === 'mangrove') score += 3;
        else if (r.type === 'berry' || r.type === 'crabhole' || r.type === 'fishspot') score += 2;
        else score += 1;
      }
      if (blocked) continue;
      // A shoreline view scores: shallow water within 200px.
      let shore = false;
      for (let dx = -5; dx <= 5 && !shore; dx++) {
        for (let dy = -5; dy <= 5; dy++) {
          const nx = tx + dx, ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          if (world.tiles[tileIndex(nx, ny)] === T_SHALLOW) { shore = true; break; }
        }
      }
      if (shore) score += 6;
      score -= Math.abs(tx - COLS / 2) * 0.05 + Math.abs(ty - ROWS / 2) * 0.05;
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
  }
  return best || { x: WORLD_W / 2, y: WORLD_H / 2 };
}

// ------------------------------------------------------------------ ground art

const TILE_COLOURS = {
  [T_DEEP]: ['#16697c', '#186e80', '#156473'],
  [T_SHALLOW]: ['#46b5ab', '#4cbab0', '#43b0a6'],
  [T_SAND]: ['#e9cf8f', '#e7cb86', '#ecd398'],
  [T_GRASS]: ['#81b852', '#7db24d', '#85bc57'],
  [T_MUD]: ['#9e7d55', '#9a7950', '#a2825a'],
};

/** Paint the whole delta ground once onto an offscreen canvas. */
function renderGround(world, rng) {
  const canvas = document.createElement('canvas');
  canvas.width = WORLD_W; canvas.height = WORLD_H;
  const ctx = canvas.getContext('2d');
  // Smooth value noise: each tile's tone is the average of its neighbourhood, so colour
  // fields drift gently instead of stepping tile by tile.
  const smooth = new Float32Array(COLS * ROWS);
  for (let tx = 0; tx < COLS; tx++) {
    for (let ty = 0; ty < ROWS; ty++) {
      let sum = 0, n = 0;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const nx = tx + dx, ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          sum += world.shade[tileIndex(nx, ny)]; n++;
        }
      }
      smooth[tileIndex(tx, ty)] = sum / n;
    }
  }
  const mixColour = (a, b, t) => {
    const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
    const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
    return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
  };
  for (let tx = 0; tx < COLS; tx++) {
    for (let ty = 0; ty < ROWS; ty++) {
      const i = tileIndex(tx, ty);
      const tones = TILE_COLOURS[world.tiles[i]];
      ctx.fillStyle = mixColour(tones[2], tones[1], smooth[i]);
      ctx.fillRect(tx * TILE, ty * TILE, TILE, TILE);
    }
  }
  // Large soft tone drifts so big fields do not read as one flat colour.
  for (let n = 0; n < 90; n++) {
    const x = rng() * WORLD_W, y = rng() * WORLD_H;
    const kind = tileAt(world, x, y);
    if (kind !== T_GRASS && kind !== T_SAND) continue;
    ctx.fillStyle = kind === T_GRASS ? 'rgba(255,255,190,0.05)' : 'rgba(190,140,70,0.06)';
    ctx.beginPath();
    ctx.ellipse(x, y, 90 + rng() * 150, 50 + rng() * 80, rng() * 3.14, 0, 6.2832);
    ctx.fill();
  }
  // Shorelines: a pale sand lip where water meets sand or grass, and a foam waterline.
  for (let tx = 0; tx < COLS; tx++) {
    for (let ty = 0; ty < ROWS; ty++) {
      const kind = world.tiles[tileIndex(tx, ty)];
      if (kind !== T_SHALLOW && kind !== T_DEEP) continue;
      const cx = tx * TILE + TILE / 2, cy = ty * TILE + TILE / 2;
      const neighbours = [[0, -1], [0, 1], [-1, 0], [1, 0]];
      for (const [dx, dy] of neighbours) {
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        const nk = world.tiles[tileIndex(nx, ny)];
        if (nk === T_DEEP || nk === T_SHALLOW) continue;
        if (nk === T_SAND || nk === T_GRASS) {
          ctx.fillStyle = 'rgba(246,225,168,0.55)';
          ctx.beginPath();
          ctx.ellipse(cx + dx * 18, cy + dy * 18, dx === 0 ? 20 : 5, dy === 0 ? 20 : 5, 0, 0, 6.2832);
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(235,255,250,0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx + dx * 14 - (dy !== 0 ? 19 : 0), cy + dy * 14 - (dx !== 0 ? 19 : 0));
        ctx.lineTo(cx + dx * 14 + (dy !== 0 ? 19 : 0), cy + dy * 14 + (dx !== 0 ? 19 : 0));
        ctx.stroke();
      }
    }
  }
  // Speckles: grass blades, sand dots, water sparkles, mud flecks.
  for (let n = 0; n < 2400; n++) {
    const x = rng() * WORLD_W, y = rng() * WORLD_H;
    const kind = tileAt(world, x, y);
    if (kind === T_GRASS) {
      ctx.strokeStyle = 'rgba(46,110,36,0.4)';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rng() - 0.5) * 4, y - 4 - rng() * 4); ctx.stroke();
    } else if (kind === T_SAND) {
      ctx.fillStyle = 'rgba(160,120,60,0.3)';
      ctx.fillRect(x, y, 2.4, 2.4);
    } else if (kind === T_SHALLOW || kind === T_DEEP) {
      if (rng() < 0.55) continue;
      ctx.strokeStyle = 'rgba(220,255,250,0.28)';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 6 + rng() * 8, y); ctx.stroke();
    } else if (kind === T_MUD) {
      ctx.fillStyle = 'rgba(90,64,38,0.35)';
      ctx.beginPath(); ctx.arc(x, y, 2 + rng() * 3, 0, 6.2832); ctx.fill();
    }
  }
  return canvas;
}

/** Draw the visible slice of the pre-rendered ground. */
export function drawTerrain(ctx, world, cam) {
  ctx.drawImage(world.ground, cam.x, cam.y, 1280, 720, 0, 0, 1280, 720);
}

// ------------------------------------------------------------------ resource art

/** Draw one gatherable resource at screen position (sx, sy), drawn chunky. */
export function drawResource(ctx, r, sx, sy, time) {
  const sway = Math.sin(time * 1.6 + r.wobble) * 2;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1.25, 1.25);
  sx = 0; sy = 0;
  if (r.type === 'mangrove') drawMangrove(ctx, r, sx, sy, sway);
  else if (r.type === 'rock') drawRock(ctx, r, sx, sy);
  else if (r.type === 'berry') drawBerryBush(ctx, r, sx, sy, sway);
  else if (r.type === 'fiber') drawFiberTuft(ctx, r, sx, sy, sway);
  else if (r.type === 'driftwood') drawDriftwood(ctx, r, sx, sy);
  else if (r.type === 'crabhole') drawCrabHole(ctx, r, sx, sy);
  else if (r.type === 'fishspot') drawFishSpot(ctx, r, sx, sy, time);
  ctx.restore();
}

function drawMangrove(ctx, r, sx, sy, sway) {
  ctx.fillStyle = 'rgba(40,60,30,0.25)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 6, 34, 10, 0, 0, 6.2832); ctx.fill();
  if (r.hp <= 0) { // felled: stump only
    ctx.fillStyle = '#7a5636';
    ctx.fillRect(sx - 7, sy - 8, 14, 10);
    ctx.fillStyle = '#a97c50';
    ctx.beginPath(); ctx.ellipse(sx, sy - 8, 7, 3, 0, 0, 6.2832); ctx.fill();
    return;
  }
  // Arched roots, trunk, then a big bright canopy.
  ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  for (const dx of [-16, -6, 6, 16]) {
    ctx.beginPath(); ctx.moveTo(sx + dx * 0.4, sy - 14);
    ctx.quadraticCurveTo(sx + dx, sy - 6, sx + dx * 1.25, sy + 4); ctx.stroke();
  }
  ctx.fillStyle = '#7a5636';
  ctx.fillRect(sx - 5, sy - 30, 10, 18);
  const lean = sway * 0.6;
  const greens = ['#2f7d3a', '#3f9e4d', '#57b24a'];
  const blobs = [[0, -48, 25], [-20, -37, 18], [20, -39, 19], [-9, -57, 17], [10, -59, 16]];
  blobs.forEach(([dx, dy, rad], i) => {
    ctx.fillStyle = greens[i % 3];
    ctx.beginPath(); ctx.arc(sx + dx + lean, sy + dy, rad, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = 'rgba(24,74,32,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx + dx + lean, sy + dy, rad - 1, 0, 6.2832); ctx.stroke();
  });
  ctx.fillStyle = 'rgba(190,255,170,0.35)';
  ctx.beginPath(); ctx.arc(sx - 7 + lean, sy - 54, 8.5, 0, 6.2832); ctx.fill();
  if (r.hp < 3) { // chop marks
    ctx.strokeStyle = '#d9b380'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sx - 4, sy - 20); ctx.lineTo(sx + 4, sy - 16); ctx.stroke();
  }
}

function drawRock(ctx, r, sx, sy) {
  ctx.fillStyle = 'rgba(40,50,40,0.22)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 5, 20, 6, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = r.amount > 0 ? '#8d97a3' : '#6e767f';
  ctx.beginPath();
  ctx.moveTo(sx - 18, sy + 4); ctx.lineTo(sx - 12, sy - 12); ctx.lineTo(sx + 2, sy - 18);
  ctx.lineTo(sx + 16, sy - 8); ctx.lineTo(sx + 18, sy + 4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(230,238,245,0.55)';
  ctx.beginPath(); ctx.moveTo(sx - 12, sy - 12); ctx.lineTo(sx + 2, sy - 18); ctx.lineTo(sx + 6, sy - 8); ctx.lineTo(sx - 4, sy - 6); ctx.closePath(); ctx.fill();
}

function drawBerryBush(ctx, r, sx, sy, sway) {
  ctx.fillStyle = 'rgba(40,60,30,0.22)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 5, 22, 7, 0, 0, 6.2832); ctx.fill();
  const greens = ['#3f8f3f', '#4da34b', '#5cb85a'];
  [[0, -12, 17], [-13, -6, 12], [13, -7, 12]].forEach(([dx, dy, rad], i) => {
    ctx.fillStyle = greens[i % 3];
    ctx.beginPath(); ctx.arc(sx + dx + sway * 0.4, sy + dy, rad, 0, 6.2832); ctx.fill();
  });
  if (r.amount > 0) {
    ctx.fillStyle = '#7c3aed';
    for (const [dx, dy] of [[-9, -14], [4, -18], [10, -8], [-3, -6], [7, -13]]) {
      ctx.beginPath(); ctx.arc(sx + dx + sway * 0.4, sy + dy, 3.4, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#a78bfa';
      ctx.beginPath(); ctx.arc(sx + dx - 1 + sway * 0.4, sy + dy - 1, 1.3, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#7c3aed';
    }
  }
}

function drawFiberTuft(ctx, r, sx, sy, sway) {
  if (r.amount <= 0) return;
  ctx.strokeStyle = '#5da244'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(sx + i * 3, sy + 2);
    ctx.quadraticCurveTo(sx + i * 4 + sway, sy - 10, sx + i * 5 + sway * 1.6, sy - 18 - Math.abs(i) * -1.5);
    ctx.stroke();
  }
  ctx.strokeStyle = '#8fd06a';
  ctx.beginPath(); ctx.moveTo(sx, sy + 2); ctx.quadraticCurveTo(sx + sway, sy - 12, sx + sway * 1.8, sy - 22); ctx.stroke();
}

function drawDriftwood(ctx, r, sx, sy) {
  if (r.amount <= 0) return;
  ctx.fillStyle = 'rgba(90,70,40,0.25)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 4, 22, 5, 0, 0, 6.2832); ctx.fill();
  ctx.save();
  ctx.translate(sx, sy); ctx.rotate((r.wobble % 1.2) - 0.6);
  ctx.fillStyle = '#b08d5f';
  ctx.fillRect(-20, -4, 40, 8);
  ctx.fillStyle = '#c9a876';
  ctx.fillRect(-20, -4, 40, 3);
  ctx.fillStyle = '#8a6b44';
  ctx.beginPath(); ctx.ellipse(-20, 0, 3, 4, 0, 0, 6.2832); ctx.fill();
  ctx.restore();
}

function drawCrabHole(ctx, r, sx, sy) {
  ctx.fillStyle = '#8a6b44';
  ctx.beginPath(); ctx.ellipse(sx, sy, 13, 6, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#4a3823';
  ctx.beginPath(); ctx.ellipse(sx, sy - 1, 8, 4, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = 'rgba(160,120,70,0.6)';
  for (const [dx, dy] of [[-14, 3], [13, 4], [-8, 6], [9, 6]]) {
    ctx.beginPath(); ctx.arc(sx + dx, sy + dy, 2.2, 0, 6.2832); ctx.fill();
  }
}

function drawFishSpot(ctx, r, sx, sy, time) {
  if (r.amount <= 0) return;
  const phase = (time * 0.7 + r.wobble) % 1;
  ctx.strokeStyle = `rgba(230,255,250,${0.75 * (1 - phase)})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(sx, sy, 6 + phase * 20, 3 + phase * 9, 0, 0, 6.2832); ctx.stroke();
  ctx.strokeStyle = 'rgba(230,255,250,0.5)';
  ctx.beginPath(); ctx.ellipse(sx, sy, 4 + ((phase + 0.5) % 1) * 14, 2 + ((phase + 0.5) % 1) * 6, 0, 0, 6.2832); ctx.stroke();
  // A fish shadow gliding under the ripples.
  const fx = sx + Math.sin(time * 0.9 + r.wobble) * 12;
  ctx.fillStyle = 'rgba(20,80,90,0.55)';
  ctx.beginPath(); ctx.ellipse(fx, sy + 2, 8, 3, 0, 0, 6.2832); ctx.fill();
  ctx.beginPath(); ctx.moveTo(fx - 8, sy + 2); ctx.lineTo(fx - 13, sy - 1); ctx.lineTo(fx - 13, sy + 5); ctx.closePath(); ctx.fill();
}

/** Resources respawn on their own clocks: berries and fiber quickly, trees and rocks by the day. */
export function updateResources(world, dt, newDay) {
  for (const r of world.resources) {
    if (r.respawnT > 0) {
      r.respawnT -= dt;
      if (r.respawnT <= 0) {
        if (r.type === 'berry') r.amount = 2;
        else if (r.type === 'fiber' || r.type === 'fishspot') r.amount = 1;
      }
    }
    if (newDay) {
      if (r.type === 'mangrove' && r.hp <= 0) r.hp = 3;
      if (r.type === 'rock') r.amount = 3;
      if (r.type === 'driftwood') r.amount = 1;
    }
  }
}
