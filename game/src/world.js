// world.js — the tidal delta itself: seeded terrain generation (water channels, sand bars,
// mangrove flats, grass), per-tile elevation the tide floods against, resource placement,
// the pre-rendered channel beds and ground, terrain queries, and the day-night light curve.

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

  const world = { tiles, shade, elev: computeElevation(tiles, shade), tideLevel: 0.35, resources: [], ground: null, seed };
  placeResources(world, rng);
  world.ground = renderGround(world, rng);
  return world;
}

/**
 * Per-tile elevation the tide floods against: channel beds sit lowest, grass flats
 * highest, with smooth noise so sand bars and mudflats rise and drown in coherent
 * patches instead of checkerboard. Depth at any moment is tideLevel − elevation.
 */
function computeElevation(tiles, shade) {
  const smooth = new Float32Array(COLS * ROWS);
  for (let tx = 0; tx < COLS; tx++) {
    for (let ty = 0; ty < ROWS; ty++) {
      let sum = 0, n = 0;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const nx = tx + dx, ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          sum += shade[tileIndex(nx, ny)]; n++;
        }
      }
      smooth[tileIndex(tx, ty)] = sum / n;
    }
  }
  const BASE = {
    [T_DEEP]: [-0.55, 0.25],    // channel bed: holds water even at dead low tide
    [T_SHALLOW]: [0.02, 0.30],  // channel margins: bare mud at low tide, water at high
    [T_MUD]: [0.22, 0.33],      // mudflats: clay country, floods from mid tide up
    [T_SAND]: [0.52, 0.53],     // sand bars: the high ones stay dry islands at high tide
    [T_GRASS]: [0.82, 0.33],    // grass flats: fire-safe high ground
  };
  const elev = new Float32Array(COLS * ROWS);
  for (let i = 0; i < elev.length; i++) {
    const [lo, spread] = BASE[tiles[i]];
    elev[i] = lo + smooth[i] * spread;
  }
  return elev;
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
  // The tide's own harvest: clay beds and shell beds on the flats the low water bares,
  // and coconut palms leaning over the shores.
  for (let n = 0; n < 15; n++) { const p = randomTileOfKind([T_MUD, T_SHALLOW]); if (p) put('claybed', p.x, p.y, { amount: 2 }); }
  for (let n = 0; n < 17; n++) {
    const p = randomTileOfKind([T_SAND, T_MUD, T_SHALLOW]);
    if (p && nearKind(p.x, p.y, T_SHALLOW, 2)) put('shellbed', p.x, p.y, { amount: 2 });
  }
  for (let n = 0; n < 10; n++) {
    const p = randomTileOfKind([T_SAND, T_GRASS]);
    if (p && nearKind(p.x, p.y, T_SHALLOW, 3)) put('palm', p.x, p.y, { amount: 1 });
  }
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
      // Fire-safe high ground within reach scores: a campfire there survives high tide.
      let highGround = false, channelNear = false;
      for (let dx = -6; dx <= 6; dx++) {
        for (let dy = -6; dy <= 6; dy++) {
          const nx = tx + dx, ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          if (world.elev[tileIndex(nx, ny)] > 0.8) highGround = true;
          if (world.tiles[tileIndex(nx, ny)] === T_DEEP) channelNear = true;
        }
      }
      if (highGround) score += 5;
      if (channelNear) score += 3;
      score -= Math.abs(tx - COLS / 2) * 0.05 + Math.abs(ty - ROWS / 2) * 0.05;
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
  }
  return best || { x: WORLD_W / 2, y: WORLD_H / 2 };
}

// ------------------------------------------------------------------ ground art

// The pre-rendered ground paints the channel BEDS, not water: the living water surface
// is drawn each frame by tide.js at whatever depth the tide currently holds, so the
// beds show through as wet mud and sand when the water falls.
const TILE_COLOURS = {
  [T_DEEP]: ['#4f6b5e', '#4a6659', '#546f63'],
  [T_SHALLOW]: ['#b49a68', '#ac9161', '#bca171'],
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
  // Wet bed detailing: dark damp rims where the bed meets dry land, ripple marks
  // pressed into the exposed mud, and pale shell flecks on the shallow flats.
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
        ctx.fillStyle = 'rgba(90,72,44,0.35)';
        ctx.beginPath();
        ctx.ellipse(cx + dx * 17, cy + dy * 17, dx === 0 ? 20 : 5, dy === 0 ? 20 : 5, 0, 0, 6.2832);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(120,96,58,0.30)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy + 4);
      ctx.quadraticCurveTo(cx, cy + 1, cx + 12, cy + 4);
      ctx.stroke();
    }
  }
  // Speckles: grass blades, sand dots, mud flecks, shell flecks on the beds.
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
      if (rng() < 0.45) {
        ctx.fillStyle = 'rgba(90,70,44,0.35)';
        ctx.beginPath(); ctx.arc(x, y, 2 + rng() * 3, 0, 6.2832); ctx.fill();
      } else if (kind === T_SHALLOW) {
        ctx.fillStyle = 'rgba(250,240,220,0.55)';
        ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 6.2832); ctx.fill();
      }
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
  else if (r.type === 'claybed') drawClayBed(ctx, r, sx, sy);
  else if (r.type === 'shellbed') drawShellBed(ctx, r, sx, sy);
  else if (r.type === 'palm') drawPalm(ctx, r, sx, sy, sway);
  else if (r.type === 'feather') drawFeather(ctx, r, sx, sy, sway);
  ctx.restore();
}

/** A loose egret feather resting on the flat, pale against any ground. */
function drawFeather(ctx, r, sx, sy, sway) {
  if (r.amount <= 0) return;
  ctx.fillStyle = 'rgba(90,70,40,0.22)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 3, 11, 3.6, 0, 0, 6.2832); ctx.fill();
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(-0.6 + sway * 0.04);
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath(); ctx.ellipse(0, -6, 4.6, 11, 0, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = 'rgba(148,163,184,0.8)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(0, -15); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(3.6, -12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -3); ctx.lineTo(-3.6, -7); ctx.stroke();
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
  // An egret's mark: a golden ring that promises a sure catch.
  if (r.markedT > 0) {
    const pulse = 0.6 + 0.4 * Math.sin(time * 4);
    ctx.strokeStyle = `rgba(253,224,71,${pulse})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(sx, sy, 24, 11, 0, 0, 6.2832); ctx.stroke();
    ctx.fillStyle = `rgba(253,224,71,${pulse})`;
    ctx.beginPath(); ctx.arc(sx, sy - 16, 3, 0, 6.2832); ctx.fill();
  }
}

/** A grey-brown clay bed the low tide bares: cracked wet clay, ready to dig. */
function drawClayBed(ctx, r, sx, sy) {
  ctx.fillStyle = 'rgba(70,55,35,0.25)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 4, 24, 8, 0, 0, 6.2832); ctx.fill();
  if (r.amount <= 0) {
    ctx.fillStyle = 'rgba(120,100,75,0.5)';
    ctx.beginPath(); ctx.ellipse(sx, sy, 16, 6, 0, 0, 6.2832); ctx.fill();
    return;
  }
  ctx.fillStyle = '#8a7a63';
  ctx.beginPath(); ctx.ellipse(sx, sy - 2, 21, 10, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#9c8a6e';
  ctx.beginPath(); ctx.ellipse(sx - 4, sy - 5, 14, 7, 0, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#a89a7d';
  ctx.beginPath(); ctx.ellipse(sx + 8, sy - 3, 9, 5, 0, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = 'rgba(70,58,40,0.65)'; ctx.lineWidth = 1.6;
  for (const [dx, dy, len] of [[-10, -3, 9], [2, -6, 7], [10, -1, 6]]) {
    ctx.beginPath(); ctx.moveTo(sx + dx, sy + dy); ctx.lineTo(sx + dx + len, sy + dy + 2); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(230,240,235,0.35)';
  ctx.beginPath(); ctx.ellipse(sx - 6, sy - 7, 6, 2.4, -0.3, 0, 6.2832); ctx.fill();
}

/** A scatter of shells the tide leaves behind: pale spirals and fans on the flat. */
function drawShellBed(ctx, r, sx, sy) {
  if (r.amount <= 0) return;
  ctx.fillStyle = 'rgba(120,95,55,0.22)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 3, 22, 7, 0, 0, 6.2832); ctx.fill();
  const shells = [[-13, 1], [-4, -3], [5, 2], [13, -2], [-8, 5], [9, 6], [0, -6]];
  shells.forEach(([dx, dy], i) => {
    if (i % 2 === 0) { // spiral shell
      ctx.fillStyle = i % 4 === 0 ? '#f6d9c8' : '#f3e5d3';
      ctx.beginPath(); ctx.arc(sx + dx, sy + dy, 4.6, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = '#c98a6a'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(sx + dx, sy + dy, 2.8, 0.4, 4.6); ctx.stroke();
      ctx.beginPath(); ctx.arc(sx + dx, sy + dy, 1.3, 0.4, 4.6); ctx.stroke();
    } else { // fan shell
      ctx.fillStyle = '#f9e8d8';
      ctx.beginPath();
      ctx.moveTo(sx + dx, sy + dy + 4);
      ctx.arc(sx + dx, sy + dy + 4, 5.4, Math.PI * 1.15, Math.PI * 1.85);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#d9a06a'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(sx + dx, sy + dy + 4); ctx.lineTo(sx + dx - 3, sy + dy - 1); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(sx + dx, sy + dy + 4); ctx.lineTo(sx + dx + 3, sy + dy - 1); ctx.stroke();
    }
  });
}

/** A leaning coconut palm: curved trunk, long fronds, nuts in the crown when ripe. */
function drawPalm(ctx, r, sx, sy, sway) {
  ctx.fillStyle = 'rgba(40,60,30,0.25)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 6, 30, 9, 0, 0, 6.2832); ctx.fill();
  const lean = (r.wobble % 1.4) - 0.7;
  const topX = sx + lean * 26 + sway * 0.7, topY = sy - 74;
  ctx.strokeStyle = '#8a6b44'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx, sy + 2); ctx.quadraticCurveTo(sx + lean * 8, sy - 38, topX, topY); ctx.stroke();
  ctx.strokeStyle = 'rgba(90,64,38,0.6)'; ctx.lineWidth = 2;
  for (let i = 1; i <= 4; i++) {
    const t = i / 5;
    const px = sx + lean * 26 * t * t, py = sy + 2 - 76 * t;
    ctx.beginPath(); ctx.moveTo(px - 4, py); ctx.lineTo(px + 4, py - 2); ctx.stroke();
  }
  // Fronds arching out of the crown.
  ctx.lineCap = 'round';
  const fronds = [[-46, -12], [-34, -26], [-12, -34], [14, -33], [36, -24], [48, -8]];
  fronds.forEach(([dx, dy], i) => {
    ctx.strokeStyle = i % 2 ? '#3f9e4d' : '#2f7d3a';
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(topX + dx * 0.6, topY + dy, topX + dx, topY + dy + 16);
    ctx.stroke();
  });
  if (r.amount > 0) {
    ctx.fillStyle = '#6b4a2f';
    for (const [dx, dy] of [[-6, 4], [5, 6], [0, 9]]) {
      ctx.beginPath(); ctx.arc(topX + dx, topY + dy, 5, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#7d5a38';
      ctx.beginPath(); ctx.arc(topX + dx - 1.6, topY + dy - 1.6, 2, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#6b4a2f';
    }
  }
}

/** Resources respawn on their own clocks: berries and fiber quickly, trees and rocks by the day. */
export function updateResources(world, dt, newDay) {
  for (const r of world.resources) {
    if (r.markedT > 0) r.markedT -= dt;
    if (r.respawnT > 0) {
      r.respawnT -= dt;
      if (r.respawnT <= 0) {
        if (r.type === 'berry') r.amount = 2;
        else if (r.type === 'fiber' || r.type === 'fishspot') r.amount = 1;
        else if (r.type === 'claybed' || r.type === 'shellbed') r.amount = 2;
        else if (r.type === 'palm') r.amount = 1;
      }
    }
    if (newDay) {
      if (r.type === 'mangrove' && r.hp <= 0) r.hp = 3;
      if (r.type === 'rock') r.amount = 3;
      if (r.type === 'driftwood') r.amount = 1;
      if (r.type === 'claybed' || r.type === 'shellbed') r.amount = 2;
      if (r.type === 'palm') r.amount = 1;
    }
  }
  // Loose feathers blow away by morning; gathered ones are already gone.
  if (newDay) world.resources = world.resources.filter((r) => r.type !== 'feather');
}
