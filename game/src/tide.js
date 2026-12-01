// tide.js — the pasang surut, the delta's breathing heart: a tide clock tied to the day
// (low water at dawn bares the flats, high water at dusk floods them), per-tile water
// depth from terrain elevation, the living water surface drawn over the channel beds,
// and the flood rules the rest of the game obeys (drowned fires, wading, raft water).

import { TILE, COLS, ROWS, clamp } from './world.js';

// The tide turns once a day, locked to the sun: dead low at dawn (cycleT 0.10) when the
// flats lie bare for gathering, dead high at dusk (cycleT 0.60) when the flood rolls in
// just as night falls. Level runs 0 (low) to 1 (high).
const TIDE_PHASE = 0.35;

/** Tide level 0..1 at a day-cycle position. */
export function tideLevelAt(cycleT) {
  return 0.5 + 0.5 * Math.sin(6.2832 * (cycleT - TIDE_PHASE));
}

/** True while the water is still coming in at a day-cycle position. */
export function tideRisingAt(cycleT) {
  return Math.cos(6.2832 * (cycleT - TIDE_PHASE)) > 0;
}

/** The tide's spoken state: level, direction, and the label the HUD shows. */
export function tideStateAt(cycleT) {
  const level = tideLevelAt(cycleT);
  const rising = tideRisingAt(cycleT);
  let label;
  if (level > 0.86) label = 'High tide';
  else if (level < 0.14) label = 'Low tide';
  else label = rising ? 'Rising tide' : 'Falling tide';
  return { level, rising, label };
}

// ------------------------------------------------------------------ depth

// Water depth at a tile is the tide level minus the tile's elevation: at or below zero
// the tile is dry land, up to DEEP_DEPTH it is wadeable shallows, beyond that it is
// channel water only a raft crosses. A ground fire drowns once the water tops DROWN_DEPTH.
export const DEEP_DEPTH = 0.8;
export const DROWN_DEPTH = 0.12;

/** Elevation of the tile under a world point (higher is drier). */
export function elevationAt(world, x, y) {
  const tx = clamp(Math.floor(x / TILE), 0, COLS - 1);
  const ty = clamp(Math.floor(y / TILE), 0, ROWS - 1);
  return world.elev[ty * COLS + tx];
}

/** Water depth at a world point under the world's current tide level. */
export function depthAt(world, x, y) {
  return world.tideLevel - elevationAt(world, x, y);
}

/** True when a world point is dry land right now. */
export function isDryAt(world, x, y) { return depthAt(world, x, y) <= 0; }

/** True when a world point is wadeable shallows right now. */
export function isShallowsAt(world, x, y) {
  const d = depthAt(world, x, y);
  return d > 0 && d <= DEEP_DEPTH;
}

/** True when a world point is deep channel water right now. */
export function isDeepAt(world, x, y) { return depthAt(world, x, y) > DEEP_DEPTH; }

/** True when any water covers a world point right now. */
export function isFloodedAt(world, x, y) { return depthAt(world, x, y) > 0; }

// ------------------------------------------------------------------ water surface

/** A stable per-tile sparkle seed, so the water shimmers without random flicker. */
function tileSparkle(tx, ty, time) {
  const v = Math.sin(tx * 12.9898 + ty * 78.233 + Math.floor(time * 2.2) * 0.37) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Draw the living water over the visible channel beds: translucent teal whose depth
 * follows the tide, foam along every shoreline, and slow sparkles on the surface.
 * Drawn in pre-zoom coordinates (world − cam), over the pre-rendered bed ground.
 */
export function drawTideWater(ctx, world, cam, time) {
  const level = world.tideLevel;
  const tx0 = clamp(Math.floor((cam.x - 60) / TILE), 0, COLS - 1);
  const ty0 = clamp(Math.floor((cam.y - 60) / TILE), 0, ROWS - 1);
  const tx1 = clamp(Math.ceil((cam.x + 1340) / TILE), 0, COLS - 1);
  const ty1 = clamp(Math.ceil((cam.y + 780) / TILE), 0, ROWS - 1);
  const depthOf = (tx, ty) => level - world.elev[ty * COLS + tx];
  // Pass 1: the water body. Colour and opacity ride the depth smoothly, with a
  // whisper of per-tile variation so the surface never reads as flat panels.
  // The palette is a saturated blue-teal with a high opacity floor: flood water
  // over pale sand and grass must read as WATER at a glance, even under the
  // dusk-orange sky wash, never as a pale stain on dry land.
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const depth = depthOf(tx, ty);
      if (depth <= 0.004) continue;
      const sx = tx * TILE - cam.x, sy = ty * TILE - cam.y;
      const f = Math.min(1, depth / 0.85); // 0 at the shoreline, 1 in the channel
      const jitter = (tileSparkle(tx, ty, 0) - 0.5) * 0.05;
      const r = Math.round(36 - f * 22), g = Math.round(168 - f * 58), b = Math.round(198 - f * 38);
      const alpha = 0.78 + f * 0.2 + jitter;
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
      ctx.fillRect(sx - 0.5, sy - 0.5, TILE + 1, TILE + 1);
      // A darker core once the water has real depth, so flooded flats and
      // channels gain body instead of reading as one flat sheet.
      if (depth > 0.32) {
        ctx.fillStyle = `rgba(10,92,142,${0.16 + f * 0.16})`;
        ctx.fillRect(sx + 3, sy + 3, TILE - 6, TILE - 6);
      }
      // Slow wave dashes drifting across every flooded tile: the surface
      // moves, which is what tells the eye "water" before colour does.
      const wavePhase = tileSparkle(tx, ty, 0);
      const drift = ((time * 9 + wavePhase * 40) % 34) - 6;
      ctx.strokeStyle = `rgba(238,255,252,${0.16 + f * 0.2})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(sx + 4 + drift * 0.4, sy + 12 + wavePhase * 16);
      ctx.lineTo(sx + 17 + drift * 0.4, sy + 12 + wavePhase * 16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx + 16 - drift * 0.3, sy + 26 - wavePhase * 10);
      ctx.lineTo(sx + 28 - drift * 0.3, sy + 26 - wavePhase * 10);
      ctx.stroke();
    }
  }
  // Pass 2: foam only where water meets dry land — the moving shoreline.
  // Drawn bright and thick: the white edge is what makes the flood's extent
  // legible when the frame shrinks, so it never whispers.
  ctx.lineCap = 'round';
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const depth = depthOf(tx, ty);
      if (depth <= 0.004) continue;
      const sx = tx * TILE - cam.x, sy = ty * TILE - cam.y;
      const cx = sx + TILE / 2, cy = sy + TILE / 2;
      const neighbours = [[0, -1], [0, 1], [-1, 0], [1, 0]];
      for (const [dx, dy] of neighbours) {
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        if (depthOf(nx, ny) > 0.004) continue;
        const wobble = Math.sin(time * 1.6 + tx * 1.7 + ty * 2.3) * 1.6;
        const ex = cx + dx * (17 + wobble), ey = cy + dy * (17 + wobble);
        ctx.strokeStyle = 'rgba(245,255,252,0.55)';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(ex - (dy !== 0 ? 19 : 0), ey - (dx !== 0 ? 19 : 0));
        ctx.lineTo(ex + (dy !== 0 ? 19 : 0), ey + (dx !== 0 ? 19 : 0));
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(ex - (dy !== 0 ? 16 : 0), ey - (dx !== 0 ? 16 : 0));
        ctx.lineTo(ex + (dy !== 0 ? 16 : 0), ey + (dx !== 0 ? 16 : 0));
        ctx.stroke();
      }
      // Slow surface sparkles, two per tile at most.
      const spark = tileSparkle(tx, ty, time);
      if (spark > 0.66) {
        ctx.strokeStyle = `rgba(230,255,250,${0.18 + (spark - 0.66) * 0.55})`;
        ctx.lineWidth = 2;
        const px = sx + 6 + spark * 22, py = sy + 8 + ((spark * 37) % 1) * 22;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + 7 + spark * 6, py); ctx.stroke();
      }
    }
  }
}

/** A soft ripple ring where something stands in the water (feet, stilts, hulls). */
export function drawWaterRing(ctx, sx, sy, rx, time, seed) {
  const phase = (time * 0.55 + (seed || 0)) % 1;
  ctx.strokeStyle = `rgba(238,255,252,${0.72 * (1 - phase)})`;
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.ellipse(sx, sy, rx * (0.7 + phase * 0.7), rx * 0.34 * (0.7 + phase * 0.7), 0, 0, 6.2832); ctx.stroke();
  ctx.strokeStyle = 'rgba(238,255,252,0.5)';
  ctx.beginPath(); ctx.ellipse(sx, sy, rx * 0.8, rx * 0.27, 0, 0, 6.2832); ctx.stroke();
}
