// hud.js — the wooden-panel HUD, drawn in the same art as the world: big survival bars
// with icons, a six-slot hotbar, the day dial, the tide gauge, a minimap that floods
// with the real water, the objective plaque, banners, floating gather popups, and the
// two-column crafting menu. Everything is sized to stay readable when the frame shrinks.

import { clamp, phaseAt, COLS, ROWS, TILE, viewX, viewY, VIEW_ZOOM } from './world.js';
import { tideStateAt, depthAt, DEEP_DEPTH } from './tide.js';
import { RECIPES, ITEM_INFO, canAfford, itemCount, foodCounts } from './crafting.js';

const WOOD_DARK = '#4a3220';
const WOOD_MID = '#6b4a2f';
const WOOD_LIGHT = '#8a6238';
const PARCHMENT = '#f5e6c8';
const GOLD = '#e8c96a';

/** A wooden panel with a carved border, the HUD's one material. */
export function drawWoodPanel(ctx, x, y, w, h) {
  ctx.fillStyle = WOOD_MID;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = WOOD_LIGHT;
  ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
  ctx.fillStyle = '#7a5636';
  ctx.fillRect(x + 8, y + 8, w - 16, h - 16);
  ctx.strokeStyle = WOOD_DARK;
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  ctx.fillStyle = WOOD_DARK;
  for (const [cx, cy] of [[x + 9, y + 9], [x + w - 9, y + 9], [x + 9, y + h - 9], [x + w - 9, y + h - 9]]) {
    ctx.beginPath(); ctx.arc(cx, cy, 3, 0, 6.2832); ctx.fill();
  }
}

/** Bold text with a dark outline so it reads over any terrain. */
export function drawOutlinedText(ctx, text, x, y, font, colour, align) {
  ctx.font = font;
  ctx.textAlign = align || 'left';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(30,20,8,0.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

// ------------------------------------------------------------------ item icons

/** Draw one inventory icon centred at (x, y) within a box of `size` pixels. */
export function drawItemIcon(ctx, kind, x, y, size) {
  const s = size / 40;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  if (kind === 'wood') {
    ctx.fillStyle = '#b08d5f'; ctx.fillRect(-15, -5, 30, 10);
    ctx.fillStyle = '#c9a876'; ctx.fillRect(-15, -5, 30, 4);
    ctx.fillStyle = '#8a6b44'; ctx.beginPath(); ctx.ellipse(-15, 0, 3.4, 5, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#a97c50'; ctx.beginPath(); ctx.ellipse(15, 0, 3.4, 5, 0, 0, 6.2832); ctx.fill();
  } else if (kind === 'stone') {
    ctx.fillStyle = '#8d97a3';
    ctx.beginPath(); ctx.moveTo(-14, 8); ctx.lineTo(-9, -8); ctx.lineTo(3, -13); ctx.lineTo(13, -5); ctx.lineTo(14, 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(230,238,245,0.6)';
    ctx.beginPath(); ctx.moveTo(-9, -8); ctx.lineTo(3, -13); ctx.lineTo(6, -4); ctx.lineTo(-3, -3); ctx.closePath(); ctx.fill();
  } else if (kind === 'fiber') {
    ctx.strokeStyle = '#5da244'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(i * 4, 12); ctx.quadraticCurveTo(i * 5, -2, i * 6, -13); ctx.stroke();
    }
    ctx.strokeStyle = '#8fd06a';
    ctx.beginPath(); ctx.moveTo(0, 12); ctx.quadraticCurveTo(2, -4, 3, -15); ctx.stroke();
  } else if (kind === 'berries') {
    ctx.fillStyle = '#3f8f3f';
    ctx.beginPath(); ctx.ellipse(4, -10, 8, 4.4, -0.5, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#7c3aed';
    for (const [dx, dy] of [[-7, 0], [5, -3], [0, 7], [-3, -8], [9, 5]]) {
      ctx.beginPath(); ctx.arc(dx, dy, 5.4, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#a78bfa'; ctx.beginPath(); ctx.arc(dx - 1.6, dy - 1.6, 1.8, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#7c3aed';
    }
  } else if (kind === 'crab') {
    ctx.strokeStyle = '#c2571b'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(side * 7, 2); ctx.lineTo(side * 15, 7); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(side * 7, 6); ctx.lineTo(side * 14, 11); ctx.stroke();
    }
    ctx.fillStyle = '#e8762c';
    ctx.beginPath(); ctx.ellipse(0, 0, 12, 8.4, 0, 0, 6.2832); ctx.fill();
    for (const side of [-1, 1]) { ctx.beginPath(); ctx.arc(side * 13, -7, 4.8, 0, 6.2832); ctx.fill(); }
    ctx.fillStyle = '#26221f';
    ctx.beginPath(); ctx.arc(-3, -8, 1.8, 0, 6.2832); ctx.arc(3, -8, 1.8, 0, 6.2832); ctx.fill();
  } else if (kind === 'fish') {
    ctx.fillStyle = '#38b6d3';
    ctx.beginPath(); ctx.ellipse(-1, 0, 13, 6.4, 0, 0, 6.2832); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(-18, -6); ctx.lineTo(-18, 6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath(); ctx.ellipse(1, -2, 8, 3.4, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#164e63';
    ctx.beginPath(); ctx.arc(8, -1, 1.9, 0, 6.2832); ctx.fill();
  } else if (kind === 'meat') {
    ctx.fillStyle = '#e5484d';
    ctx.beginPath(); ctx.ellipse(-3, -3, 11, 8.6, -0.6, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#f87171';
    ctx.beginPath(); ctx.ellipse(-5, -5, 6, 4, -0.6, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = '#f5e6c8'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(4, 3); ctx.lineTo(11, 10); ctx.stroke();
    ctx.fillStyle = '#f5e6c8';
    ctx.beginPath(); ctx.arc(12, 11, 3.2, 0, 6.2832); ctx.arc(9, 13, 2.8, 0, 6.2832); ctx.fill();
  } else if (kind === 'bandage') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-13, -7, 26, 14);
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(-13, -7, 26, 4);
    ctx.fillStyle = '#e5484d';
    ctx.fillRect(-2.4, -5, 4.8, 10); ctx.fillRect(-5, -2.4, 10, 4.8);
  } else if (kind === 'spear') {
    ctx.strokeStyle = '#8a6238'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-11, 12); ctx.lineTo(8, -8); ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath(); ctx.moveTo(8, -8); ctx.lineTo(15, -15); ctx.lineTo(13, -4); ctx.closePath(); ctx.fill();
  } else if (kind === 'torch') {
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 13); ctx.lineTo(0, -2); ctx.stroke();
    ctx.fillStyle = '#f97316';
    ctx.beginPath(); ctx.ellipse(0, -9, 6, 9, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.ellipse(0, -8, 3, 5, 0, 0, 6.2832); ctx.fill();
  } else if (kind === 'campfire') {
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-12, 10); ctx.lineTo(11, 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-11, 5); ctx.lineTo(12, 10); ctx.stroke();
    ctx.fillStyle = '#f97316';
    ctx.beginPath(); ctx.ellipse(0, -3, 7, 11, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.ellipse(0, -2, 4.2, 7, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#8d97a3';
    ctx.beginPath(); ctx.arc(-13, 11, 3.4, 0, 6.2832); ctx.arc(13, 11, 3.4, 0, 6.2832); ctx.fill();
  } else if (kind === 'wall') {
    for (let i = -1; i <= 1; i++) {
      ctx.fillStyle = i % 2 ? '#8a6238' : '#7a5636';
      ctx.fillRect(i * 10 - 4, -8, 8, 20);
      ctx.beginPath(); ctx.moveTo(i * 10 - 4, -8); ctx.lineTo(i * 10, -14); ctx.lineTo(i * 10 + 4, -8); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#c9a876'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-15, -2); ctx.lineTo(15, -2); ctx.stroke();
  } else if (kind === 'shelter') {
    ctx.fillStyle = '#6b4a2f';
    ctx.fillRect(-12, -2, 3.4, 14); ctx.fillRect(9, -2, 3.4, 14);
    ctx.fillStyle = '#d9a84e';
    ctx.beginPath(); ctx.moveTo(-16, -4); ctx.lineTo(0, -15); ctx.lineTo(16, -4); ctx.lineTo(12, -1); ctx.lineTo(0, -9); ctx.lineTo(-12, -1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a97c50'; ctx.fillRect(-11, -4, 22, 4);
  } else if (kind === 'shells') {
    ctx.fillStyle = '#f6d9c8';
    ctx.beginPath(); ctx.arc(-4, 2, 9, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = '#c98a6a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-4, 2, 5.6, 0.4, 4.6); ctx.stroke();
    ctx.beginPath(); ctx.arc(-4, 2, 2.4, 0.4, 4.6); ctx.stroke();
    ctx.fillStyle = '#f9e8d8';
    ctx.beginPath(); ctx.moveTo(9, 10); ctx.arc(9, 10, 8, Math.PI * 1.15, Math.PI * 1.85); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#d9a06a'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(9, 10); ctx.lineTo(5, 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9, 10); ctx.lineTo(13, 4); ctx.stroke();
  } else if (kind === 'clay') {
    ctx.fillStyle = '#8a7a63';
    ctx.beginPath(); ctx.ellipse(0, 4, 14, 8, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#9c8a6e';
    ctx.beginPath(); ctx.ellipse(-3, 0, 9, 6, 0, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = 'rgba(70,58,40,0.7)'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-8, 1); ctx.lineTo(-2, 3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(3, -2); ctx.lineTo(8, 0); ctx.stroke();
  } else if (kind === 'coconut') {
    ctx.fillStyle = '#6b4a2f';
    ctx.beginPath(); ctx.arc(0, 1, 11, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#7d5a38';
    ctx.beginPath(); ctx.arc(-3.4, -3.4, 5.4, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#3d2c1e';
    ctx.beginPath(); ctx.arc(-3, -6, 1.7, 0, 6.2832); ctx.arc(2.4, -7, 1.7, 0, 6.2832); ctx.arc(0, -3.4, 1.7, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = '#3f9e4d'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(2, -9); ctx.quadraticCurveTo(8, -15, 13, -13); ctx.stroke();
  } else if (kind === 'feather') {
    ctx.save(); ctx.rotate(-0.5);
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.ellipse(0, -3, 5.6, 13, 0, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.85)'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(0, -15); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4.4, -11); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-4.4, -5); ctx.stroke();
    ctx.restore();
  } else if (kind === 'fishtrap') {
    ctx.fillStyle = '#a97c50';
    ctx.beginPath(); ctx.moveTo(-13, -8); ctx.lineTo(13, -8); ctx.lineTo(8, 10); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,64,38,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(12, -2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-10, 4); ctx.lineTo(10, 4); ctx.stroke();
    ctx.fillStyle = '#4a3823';
    ctx.beginPath(); ctx.ellipse(0, -8, 7, 2.8, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.ellipse(6, -14, 2.6, 5.4, 0.5, 0, 6.2832); ctx.fill();
  } else if (kind === 'lanternpost') {
    ctx.fillStyle = '#6b4a2f'; ctx.fillRect(-2.4, -6, 4.8, 19);
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(10, -8); ctx.stroke();
    ctx.fillStyle = 'rgba(255,190,90,0.35)';
    ctx.beginPath(); ctx.arc(10, -1, 9, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#f6d9c8';
    ctx.beginPath(); ctx.arc(10, -1, 5.6, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath(); ctx.arc(10, -1, 2.4, 0, 6.2832); ctx.fill();
  } else if (kind === 'claypot') {
    ctx.fillStyle = '#b06a3b';
    ctx.beginPath();
    ctx.moveTo(-9, -8); ctx.lineTo(9, -8); ctx.quadraticCurveTo(14, 2, 9, 10); ctx.lineTo(-9, 10); ctx.quadraticCurveTo(-14, 2, -9, -8);
    ctx.fill();
    ctx.fillStyle = '#8a4f2a'; ctx.fillRect(-10, -11, 20, 4);
    ctx.fillStyle = '#5d4230';
    ctx.beginPath(); ctx.ellipse(0, -11, 10, 3, 0, 0, 6.2832); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,170,0.5)';
    ctx.beginPath(); ctx.ellipse(-4, 0, 3.4, 6, 0.2, 0, 6.2832); ctx.fill();
  } else if (kind === 'raft') {
    for (let i = -2; i <= 2; i++) {
      ctx.fillStyle = i % 2 ? '#a97c50' : '#96683e';
      ctx.beginPath(); ctx.ellipse(i * 6.4, Math.abs(i), 3.8, 11, 0, 0, 6.2832); ctx.fill();
    }
    ctx.strokeStyle = '#c9a876'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-15, -5); ctx.lineTo(15, -5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-15, 5); ctx.lineTo(15, 5); ctx.stroke();
  } else if (kind === 'gate') {
    for (const i of [-1, 1]) {
      ctx.fillStyle = '#7a5636'; ctx.fillRect(i * 11 - 3.4, -9, 6.8, 20);
      ctx.beginPath(); ctx.moveTo(i * 11 - 3.4, -9); ctx.lineTo(i * 11, -14); ctx.lineTo(i * 11 + 3.4, -9); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#a97c50'; ctx.fillRect(-8, -8, 16, 18);
    ctx.fillStyle = '#7a5636'; ctx.fillRect(-8, -3, 16, 3.4); ctx.fillRect(-8, 4, 16, 3.4);
    ctx.fillStyle = '#e8c96a'; ctx.beginPath(); ctx.arc(5.4, 1, 2.2, 0, 6.2832); ctx.fill();
  } else if (kind === 'rainbarrel') {
    ctx.fillStyle = '#8a6238';
    ctx.beginPath(); ctx.moveTo(-11, -9); ctx.lineTo(11, -9); ctx.lineTo(9, 12); ctx.lineTo(-9, 12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5d4230'; ctx.fillRect(-11.4, -4, 22.8, 3.2); ctx.fillRect(-10.2, 5, 20.4, 3.2);
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath(); ctx.ellipse(0, -9.6, 9.4, 3, 0, 0, 6.2832); ctx.fill();
  } else if (kind === 'heart') {
    ctx.fillStyle = '#e5484d';
    ctx.beginPath();
    ctx.moveTo(0, 12);
    ctx.bezierCurveTo(-16, 0, -11, -13, 0, -6);
    ctx.bezierCurveTo(11, -13, 16, 0, 0, 12);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath(); ctx.ellipse(-5, -6, 3.4, 2.2, -0.6, 0, 6.2832); ctx.fill();
  } else if (kind === 'bolt') {
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(3, -14); ctx.lineTo(-7, 2); ctx.lineTo(-1, 2); ctx.lineTo(-4, 14); ctx.lineTo(8, -3); ctx.lineTo(1, -3);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ survival bars

/** One survival bar: icon medallion, segmented fill, label and number. */
function drawSurvivalBar(ctx, x, y, w, value, colour, icon, label) {
  ctx.fillStyle = WOOD_DARK;
  ctx.beginPath(); ctx.arc(x + 15, y + 15, 15, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#f5e6c8';
  ctx.beginPath(); ctx.arc(x + 15, y + 15, 12.5, 0, 6.2832); ctx.fill();
  drawItemIcon(ctx, icon, x + 15, y + 15, 24);
  const bx = x + 36, bw = w - 36;
  ctx.fillStyle = 'rgba(30,20,8,0.85)';
  ctx.fillRect(bx, y + 4, bw, 22);
  ctx.fillStyle = colour;
  ctx.fillRect(bx + 2, y + 6, (bw - 4) * clamp(value / 100, 0, 1), 18);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(bx + 2, y + 6, (bw - 4) * clamp(value / 100, 0, 1), 6);
  ctx.strokeStyle = 'rgba(30,20,8,0.5)'; ctx.lineWidth = 1.4;
  for (let i = 1; i < 5; i++) {
    ctx.beginPath(); ctx.moveTo(bx + (bw / 5) * i, y + 5); ctx.lineTo(bx + (bw / 5) * i, y + 25); ctx.stroke();
  }
  ctx.strokeStyle = WOOD_DARK; ctx.lineWidth = 2;
  ctx.strokeRect(bx, y + 4, bw, 22);
  drawOutlinedText(ctx, `${label} ${Math.ceil(value)}`, bx + 8, y + 21, 'bold 15px system-ui, sans-serif', '#ffffff');
}

/** The three survival bars on their wooden panel, bottom-left. */
function drawSurvivalBars(ctx, game) {
  const p = game.player;
  drawWoodPanel(ctx, 14, 586, 336, 120);
  drawSurvivalBar(ctx, 26, 596, 312, p.hp, '#e5484d', 'heart', 'HEALTH');
  drawSurvivalBar(ctx, 26, 632, 312, p.hunger, '#f59e0b', 'meat', 'HUNGER');
  drawSurvivalBar(ctx, 26, 668, 312, p.stamina, '#4ade80', 'bolt', 'STAMINA');
  if (p.hunger <= 20 && !p.dead) {
    drawOutlinedText(ctx, 'Starving — eat something!', 26, 580, 'bold 16px system-ui, sans-serif', '#fca5a5');
  }
}

// ------------------------------------------------------------------ hotbar

export const HOTBAR_SLOTS = [
  { key: 'wood', label: 'Wood', icon: 'wood' },
  { key: 'stone', label: 'Stone', icon: 'stone' },
  { key: 'fiber', label: 'Fiber', icon: 'fiber' },
  { key: 'berries', label: 'Berries', icon: 'berries' },
  { key: 'food', label: 'Food', icon: 'meat' },
  { key: 'bandage', label: 'Bandage', icon: 'bandage' },
];
export const HOTBAR_X = 439, HOTBAR_Y = 642, SLOT = 62, SLOT_GAP = 6;

/** The six-slot hotbar with counts, plus spear/torch gear chips above it. */
function drawHotbar(ctx, game) {
  const p = game.player;
  const totalW = HOTBAR_SLOTS.length * SLOT + (HOTBAR_SLOTS.length - 1) * SLOT_GAP;
  drawWoodPanel(ctx, HOTBAR_X - 8, HOTBAR_Y - 8, totalW + 16, SLOT + 16);
  const foods = foodCounts(game);
  HOTBAR_SLOTS.forEach((slot, i) => {
    const x = HOTBAR_X + i * (SLOT + SLOT_GAP), y = HOTBAR_Y;
    ctx.fillStyle = '#5d4230';
    ctx.fillRect(x, y, SLOT, SLOT);
    ctx.fillStyle = '#6e5138';
    ctx.fillRect(x + 3, y + 3, SLOT - 6, SLOT - 6);
    if (p.selectedSlot === i) {
      ctx.strokeStyle = GOLD; ctx.lineWidth = 3.4;
      ctx.strokeRect(x + 1.5, y + 1.5, SLOT - 3, SLOT - 3);
    }
    drawItemIcon(ctx, slot.icon, x + SLOT / 2, y + 24, 36);
    let count, sub = '';
    if (slot.key === 'food') { count = foods.cooked; sub = foods.raw > 0 ? `${foods.raw} raw` : ''; }
    else count = itemCount(game, slot.key);
    drawOutlinedText(ctx, String(count), x + SLOT - 6, y + 26, 'bold 19px system-ui, sans-serif', count > 0 ? '#ffffff' : '#b8a888', 'right');
    drawOutlinedText(ctx, String(i + 1), x + 6, y + 16, 'bold 13px system-ui, sans-serif', GOLD);
    drawOutlinedText(ctx, slot.label, x + SLOT / 2, y + SLOT - 6, 'bold 12.5px system-ui, sans-serif', PARCHMENT, 'center');
    if (sub) drawOutlinedText(ctx, sub, x + SLOT / 2, y + 44, 'bold 11px system-ui, sans-serif', '#fca5a5', 'center');
  });
  // Gear chips: spear, torch, clay pot and raft light up once crafted.
  const chip = (x, icon, label, owned) => {
    ctx.fillStyle = owned ? '#7a5636' : 'rgba(74,50,32,0.75)';
    ctx.fillRect(x, HOTBAR_Y - 44, 94, 30);
    ctx.strokeStyle = owned ? GOLD : WOOD_DARK; ctx.lineWidth = 2;
    ctx.strokeRect(x, HOTBAR_Y - 44, 94, 30);
    ctx.save(); if (!owned) ctx.globalAlpha = 0.45;
    drawItemIcon(ctx, icon, x + 16, HOTBAR_Y - 29, 25);
    ctx.restore();
    drawOutlinedText(ctx, owned ? `${label} ✓` : label, x + 31, HOTBAR_Y - 23, 'bold 13.5px system-ui, sans-serif', owned ? '#ffffff' : '#b8a888');
  };
  const chipX = HOTBAR_X + totalW - 4 * 94 - 3 * 6;
  chip(chipX, 'spear', 'Spear', p.gear.spear);
  chip(chipX + 100, 'torch', 'Torch', p.gear.torch);
  chip(chipX + 200, 'claypot', 'Pot', p.gear.pot);
  chip(chipX + 300, 'raft', 'Raft', p.gear.raft);
}

// ------------------------------------------------------------------ day dial + minimap

/** The day dial: a sun/moon arc over the cycle, with the day count and phase name. */
function drawDayDial(ctx, game) {
  const cx = 1212, cy = 62, r = 42;
  ctx.fillStyle = WOOD_DARK;
  ctx.beginPath(); ctx.arc(cx, cy, r + 7, 0, 6.2832); ctx.fill();
  const grad = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
  grad.addColorStop(0, '#7dd3fc'); grad.addColorStop(0.55, '#fde68a'); grad.addColorStop(1, '#1e3a5f');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.2832); ctx.fill();
  // Cycle arc: dawn at left horizon, midday top, nightfall right horizon, midnight bottom.
  const angle = Math.PI + game.cycleT * 6.2832;
  const sunX = cx + Math.cos(angle) * (r - 9), sunY = cy + Math.sin(angle) * (r - 9);
  ctx.strokeStyle = 'rgba(74,50,32,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r - 9, 0, 6.2832); ctx.stroke();
  if (game.night) {
    ctx.fillStyle = '#f5f3ce';
    ctx.beginPath(); ctx.arc(sunX, sunY, 7, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#1e3a5f';
    ctx.beginPath(); ctx.arc(sunX + 3.4, sunY - 1.6, 5.6, 0, 6.2832); ctx.fill();
  } else {
    ctx.fillStyle = '#ffd23d';
    ctx.beginPath(); ctx.arc(sunX, sunY, 7.5, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.2832 + game.time * 0.4;
      ctx.beginPath();
      ctx.moveTo(sunX + Math.cos(a) * 9.5, sunY + Math.sin(a) * 9.5);
      ctx.lineTo(sunX + Math.cos(a) * 13, sunY + Math.sin(a) * 13);
      ctx.stroke();
    }
  }
  drawOutlinedText(ctx, `Day ${game.day}`, cx, cy + r + 26, 'bold 21px system-ui, sans-serif', '#ffffff', 'center');
  const tide = tideStateAt(game.cycleT);
  drawOutlinedText(ctx, `${phaseAt(game.cycleT)}${game.weather.storm ? ' · Storm' : ''} · ${tide.label}`, cx - 8, cy + r + 47, 'bold 14.5px system-ui, sans-serif', GOLD, 'center');
}

/** The tide gauge: how high the water stands, which way it is moving, and its name. */
function drawTideGauge(ctx, game) {
  const x = 1092, y = 292, w = 180, h = 80;
  drawWoodPanel(ctx, x, y, w, h);
  const tide = tideStateAt(game.cycleT);
  drawOutlinedText(ctx, 'TIDE', x + 14, y + 24, 'bold 13px system-ui, sans-serif', '#d9c9a3');
  drawOutlinedText(ctx, tide.label, x + w - 14, y + 25, 'bold 17px system-ui, sans-serif', '#ffffff', 'right');
  // The water trough: teal fill rises with the level, a marker rides the surface.
  const bx = x + 14, by = y + 38, bw = w - 28, bh = 20;
  ctx.fillStyle = 'rgba(30,20,8,0.85)';
  ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = '#2b7f8c';
  ctx.fillRect(bx + 2, by + 2, (bw - 4) * tide.level, bh - 4);
  ctx.fillStyle = '#46b5ab';
  ctx.fillRect(bx + 2, by + 2, (bw - 4) * tide.level, 7);
  ctx.strokeStyle = WOOD_DARK; ctx.lineWidth = 2;
  ctx.strokeRect(bx, by, bw, bh);
  // Direction triangle at the surface marker: up while the water comes in.
  const mx = bx + 2 + (bw - 4) * tide.level;
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  if (tide.rising) { ctx.moveTo(mx, by - 7); ctx.lineTo(mx - 5, by - 1); ctx.lineTo(mx + 5, by - 1); }
  else { ctx.moveTo(mx, by + bh + 7); ctx.lineTo(mx - 5, by + bh + 1); ctx.lineTo(mx + 5, by + bh + 1); }
  ctx.closePath(); ctx.fill();
  drawOutlinedText(ctx, tide.rising ? 'water rising' : 'water falling', x + w / 2, y + h - 8, 'bold 12.5px system-ui, sans-serif', PARCHMENT, 'center');
}

/** A tiny map of the whole delta, flooded to the real waterline, with markers. */
function drawMinimap(ctx, game) {
  const x = 1098, y = 168, w = 168, h = 112;
  drawWoodPanel(ctx, x - 6, y - 6, w + 12, h + 12);
  // The map is repainted whenever the tide moves a visible step, so the flood
  // extent on the map is the flood extent in the world.
  const bucket = Math.round(game.world.tideLevel * 20);
  if (!game.minimapCanvas || game.minimapBucket !== bucket) {
    game.minimapBucket = bucket;
    const mini = game.minimapCanvas || document.createElement('canvas');
    mini.width = w; mini.height = h;
    const mctx = mini.getContext('2d');
    for (let tx = 0; tx < COLS; tx++) {
      for (let ty = 0; ty < ROWS; ty++) {
        const depth = depthAt(game.world, tx * TILE + TILE / 2, ty * TILE + TILE / 2);
        const kind = game.world.tiles[ty * COLS + tx];
        let colour;
        if (depth > DEEP_DEPTH) colour = '#17788c';
        else if (depth > 0) colour = '#55c6ba';
        else if (kind === 0 || kind === 1) colour = '#b49a68'; // bare channel bed
        else colour = kind === 2 ? '#eccf8d' : kind === 3 ? '#84bc52' : '#a07f55';
        mctx.fillStyle = colour;
        mctx.fillRect((tx / COLS) * w, (ty / ROWS) * h, w / COLS + 1, h / ROWS + 1);
      }
    }
    game.minimapCanvas = mini;
  }
  ctx.drawImage(game.minimapCanvas, x, y);
  const mx = (wx) => x + (wx / 2400) * w, my = (wy) => y + (wy / 1600) * h;
  for (const s of game.structures) {
    ctx.fillStyle = s.type === 'campfire' ? '#f97316' : '#f5e6c8';
    ctx.beginPath(); ctx.arc(mx(s.x), my(s.y), 3, 0, 6.2832); ctx.fill();
  }
  if (game.night) {
    ctx.fillStyle = '#e5484d';
    for (const c of game.creatures) {
      if (c.kind === 'mudlurker' || c.kind === 'tidebrute') {
        ctx.beginPath(); ctx.arc(mx(c.x), my(c.y), 2.6, 0, 6.2832); ctx.fill();
      }
    }
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.6;
  ctx.strokeRect(mx(game.cam.x + 640 - 640 / VIEW_ZOOM), my(game.cam.y + 360 - 360 / VIEW_ZOOM), (1280 / VIEW_ZOOM / 2400) * w, (720 / VIEW_ZOOM / 1600) * h);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(mx(game.player.x), my(game.player.y), 3.6, 0, 6.2832); ctx.fill();
  ctx.strokeStyle = '#0f766e'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(mx(game.player.x), my(game.player.y), 3.6, 0, 6.2832); ctx.stroke();
}

// ------------------------------------------------------------------ plaques & banners

/** The objective plaque, top-left: what to do next, with progress. */
function drawObjective(ctx, game) {
  drawWoodPanel(ctx, 14, 14, 396, 80);
  drawOutlinedText(ctx, 'MUARA', 28, 38, 'bold 19px system-ui, sans-serif', GOLD);
  drawOutlinedText(ctx, 'PASANG SURUT', 108, 38, 'bold 13px system-ui, sans-serif', '#7dd3fc');
  ctx.font = 'bold 16.5px system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  wrapText(ctx, game.objective.text, 28, 62, 372, 19);
}

/** Wrap a line of text into at most two lines. */
function wrapText(ctx, text, x, y, maxW, lineH) {
  const words = text.split(' ');
  const lines = [''];
  for (const word of words) {
    const trial = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
    if (ctx.measureText(trial).width > maxW && lines[lines.length - 1] && lines.length < 2) lines.push(word);
    else lines[lines.length - 1] = trial;
  }
  lines.forEach((line, i) => ctx.fillText(line, x, y + i * lineH));
}

/** Show a centre banner (night falls, storm, dawn) for a few seconds. */
export function showBanner(game, title, sub) {
  game.banner = { title, sub: sub || '', t: 0, duration: 3.4 };
}

/** Draw the current banner with its fade. */
function drawBanner(ctx, game) {
  if (!game.banner) return;
  const b = game.banner;
  const fade = b.t < 0.35 ? b.t / 0.35 : b.t > b.duration - 0.6 ? Math.max(0, (b.duration - b.t) / 0.6) : 1;
  ctx.save();
  ctx.globalAlpha = fade;
  drawOutlinedText(ctx, b.title, 640, 128, 'bold 42px system-ui, sans-serif', '#ffffff', 'center');
  if (b.sub) drawOutlinedText(ctx, b.sub, 640, 156, 'bold 18px system-ui, sans-serif', GOLD, 'center');
  ctx.restore();
}

/** The opening title card, shown for the first seconds of a run. */
function drawTitleCard(ctx, game) {
  if (game.titleT <= 0) return;
  const fade = game.titleT < 0.8 ? game.titleT / 0.8 : 1;
  ctx.save();
  ctx.globalAlpha = fade;
  drawWoodPanel(ctx, 462, 92, 356, 100);
  drawOutlinedText(ctx, 'MUARA', 640, 136, 'bold 38px system-ui, sans-serif', GOLD, 'center');
  drawOutlinedText(ctx, 'Pasang Surut — Tidal Delta Survival', 640, 160, 'bold 16px system-ui, sans-serif', '#ffffff', 'center');
  drawOutlinedText(ctx, 'Ride the tide · craft · survive the night', 640, 180, '13.5px system-ui, sans-serif', PARCHMENT, 'center');
  ctx.restore();
}

/** Floating "+1 Wood" popups in world space. */
function drawPopups(ctx, game) {
  for (const pop of game.popups) {
    const sx = viewX(game.cam, pop.x), sy = viewY(game.cam, pop.y) - pop.t * 34;
    ctx.save();
    ctx.globalAlpha = pop.t < 0.7 ? 1 : Math.max(0, 1 - (pop.t - 0.7) / 0.45);
    drawOutlinedText(ctx, pop.text, sx, sy, 'bold 18px system-ui, sans-serif', pop.colour, 'center');
    ctx.restore();
  }
}

/** The context prompt floating over the player ("E — Gather berries"). */
function drawPrompt(ctx, game) {
  if (!game.prompt || game.player.dead) return;
  const sx = viewX(game.cam, game.player.x), sy = viewY(game.cam, game.player.y) - 132;
  ctx.font = 'bold 15px system-ui, sans-serif';
  const w = ctx.measureText(game.prompt).width + 22;
  ctx.fillStyle = 'rgba(74,50,32,0.88)';
  ctx.fillRect(sx - w / 2, sy - 20, w, 28);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2;
  ctx.strokeRect(sx - w / 2, sy - 20, w, 28);
  drawOutlinedText(ctx, game.prompt, sx, sy, 'bold 15px system-ui, sans-serif', '#ffffff', 'center');
}

/** Controls reminder, bottom-right. */
function drawControlsHint(ctx) {
  const lines = ['WASD move · Mouse aim · Click chop / attack', 'E gather / use · C craft · F eat · H bandage · Shift sprint'];
  ctx.font = 'bold 13.5px system-ui, sans-serif';
  ctx.textAlign = 'right';
  lines.forEach((line, i) => {
    drawOutlinedText(ctx, line, 1266, 688 + i * 19, 'bold 13.5px system-ui, sans-serif', 'rgba(245,230,200,0.92)', 'right');
  });
}

/** Red edge vignette when hurt or near death. */
function drawDamageVignette(ctx, game) {
  const p = game.player;
  let alpha = p.hurtT > 0 ? p.hurtT * 0.9 : 0;
  if (p.hp < 30 && !p.dead) alpha += 0.16 + Math.sin(game.time * 5) * 0.07;
  if (alpha <= 0.01) return;
  const grad = ctx.createRadialGradient(640, 360, 300, 640, 360, 760);
  grad.addColorStop(0, 'rgba(180,20,20,0)');
  grad.addColorStop(1, `rgba(180,20,20,${clamp(alpha, 0, 0.55)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1280, 720);
}

// ------------------------------------------------------------------ craft menu

export const CRAFT_PANEL = { x: 196, y: 84, w: 888, h: 556 };
export const CRAFT_ROW_H = 74;
export const CRAFT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];

/** The clickable rectangle of each recipe cell: two columns of six, shared by drawing and input. */
export function craftRowRect(index) {
  const col = index < 6 ? 0 : 1;
  const row = index % 6;
  return {
    x: CRAFT_PANEL.x + 18 + col * 440,
    y: CRAFT_PANEL.y + 76 + row * CRAFT_ROW_H,
    w: 412,
    h: CRAFT_ROW_H - 8,
  };
}

/** The crafting menu: twelve recipes in two columns, live costs, affordable ones lit. */
function drawCraftMenu(ctx, game) {
  if (!game.ui.craftOpen) return;
  const { x, y, w, h } = CRAFT_PANEL;
  ctx.fillStyle = 'rgba(10,20,24,0.45)';
  ctx.fillRect(0, 0, 1280, 720);
  drawWoodPanel(ctx, x, y, w, h);
  drawOutlinedText(ctx, 'CRAFTING', x + w / 2, y + 40, 'bold 27px system-ui, sans-serif', GOLD, 'center');
  drawOutlinedText(ctx, 'Twelve recipes — spend the day and the tide to survive the night', x + w / 2, y + 62, '15px system-ui, sans-serif', PARCHMENT, 'center');
  RECIPES.forEach((recipe, i) => {
    const rect = craftRowRect(i);
    const owned = (recipe.id === 'spear' && game.player.gear.spear) || (recipe.id === 'torch' && game.player.gear.torch)
      || (recipe.id === 'claypot' && game.player.gear.pot) || (recipe.id === 'raft' && game.player.gear.raft);
    const afford = canAfford(game, recipe) && !owned;
    const hover = game.mouse.x >= rect.x && game.mouse.x <= rect.x + rect.w && game.mouse.y >= rect.y && game.mouse.y <= rect.y + rect.h;
    ctx.fillStyle = hover && afford ? '#8a6238' : afford ? '#6e5138' : 'rgba(60,44,28,0.8)';
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.strokeStyle = afford ? GOLD : WOOD_DARK; ctx.lineWidth = hover && afford ? 3 : 2;
    ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
    ctx.save(); if (!afford) ctx.globalAlpha = 0.55;
    drawItemIcon(ctx, recipe.icon, rect.x + 30, rect.y + rect.h / 2, 44);
    ctx.restore();
    drawOutlinedText(ctx, `${CRAFT_KEYS[i]}. ${recipe.name}${owned ? ' — owned' : ''}`, rect.x + 58, rect.y + 24, 'bold 16.5px system-ui, sans-serif', afford ? '#ffffff' : '#c9b896');
    drawOutlinedText(ctx, recipe.desc, rect.x + 58, rect.y + 47, '12.5px system-ui, sans-serif', PARCHMENT);
    // Cost chips on the right of the name line: have/need per ingredient.
    let chipX = rect.x + rect.w - 10;
    const entries = Object.entries(recipe.cost).reverse();
    for (const [item, need] of entries) {
      const have = itemCount(game, item);
      chipX -= 60;
      drawItemIcon(ctx, ITEM_INFO[item].icon, chipX + 10, rect.y + 17, 23);
      drawOutlinedText(ctx, `${have}/${need}`, chipX + 26, rect.y + 23, 'bold 14px system-ui, sans-serif', have >= need ? '#a7f3a0' : '#fca5a5');
    }
  });
  drawOutlinedText(ctx, 'Click a recipe or press its key · C / Esc closes', x + w / 2, y + h - 16, 'bold 14px system-ui, sans-serif', PARCHMENT, 'center');
}

// ------------------------------------------------------------------ game over

/** The death overlay with the run's tally. */
function drawGameOver(ctx, game) {
  if (!game.over) return;
  ctx.fillStyle = 'rgba(8,14,20,0.62)';
  ctx.fillRect(0, 0, 1280, 720);
  drawWoodPanel(ctx, 400, 240, 480, 230);
  drawOutlinedText(ctx, 'The delta claims another', 640, 300, 'bold 30px system-ui, sans-serif', '#fca5a5', 'center');
  const lines = [
    `Nights survived: ${game.stats.nightsSurvived}`,
    `Gathered: ${game.stats.gathered} · Crafted: ${game.stats.crafted} · Built: ${game.stats.built}`,
    `Cooked: ${game.stats.cooked} · Creatures felled: ${game.stats.kills}`,
  ];
  lines.forEach((line, i) => drawOutlinedText(ctx, line, 640, 340 + i * 28, 'bold 17px system-ui, sans-serif', '#ffffff', 'center'));
  drawOutlinedText(ctx, 'Press Enter to wash ashore again', 640, 440, 'bold 17px system-ui, sans-serif', GOLD, 'center');
}

/** Draw the whole HUD over the world. */
export function drawHUD(ctx, game) {
  drawDamageVignette(ctx, game);
  drawObjective(ctx, game);
  drawDayDial(ctx, game);
  drawMinimap(ctx, game);
  drawTideGauge(ctx, game);
  drawSurvivalBars(ctx, game);
  drawHotbar(ctx, game);
  drawControlsHint(ctx);
  drawPopups(ctx, game);
  drawPrompt(ctx, game);
  drawBanner(ctx, game);
  drawTitleCard(ctx, game);
  if (game.ui.build && !game.ui.craftOpen) {
    drawOutlinedText(ctx, 'Build mode — click to place · Esc to cancel', 640, 612, 'bold 16px system-ui, sans-serif', GOLD, 'center');
  }
  drawCraftMenu(ctx, game);
  drawGameOver(ctx, game);
}
