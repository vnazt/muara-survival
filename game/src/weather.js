// weather.js — the delta's storm system: squalls roll in on their own schedule, lash the
// world with wind-blown rain, and make hunger fall faster while they last.

/** Fresh weather state: calm, with the first squall due partway through day one. */
export function createWeather(rng) {
  return {
    storm: false,
    stormT: 0,          // seconds of storm left
    nextStormIn: 70 + rng() * 60,
    rain: [],           // live raindrops in screen space
    windPhase: rng() * 6.28,
  };
}

/** Advance the weather: storms start and end, rain falls, hunger pressure is reported. */
export function updateWeather(game, dt) {
  const w = game.weather;
  w.windPhase += dt * 0.7;
  if (w.storm) {
    w.stormT -= dt;
    if (w.stormT <= 0) {
      w.storm = false;
      w.nextStormIn = 90 + game.rng() * 110;
      game.showBanner('The storm passes', 'The delta steams in the sun again');
    }
    // Spawn rain in screen space so it always covers the view.
    for (let n = 0; n < 16; n++) {
      w.rain.push({ x: game.rng() * 1400 - 60, y: -20 - game.rng() * 60, v: 620 + game.rng() * 260 });
    }
    if (game.rng() < dt * 0.06) game.sound.thunder();
  } else {
    w.nextStormIn -= dt;
    if (w.nextStormIn <= 0) {
      w.storm = true;
      w.stormT = 22 + game.rng() * 16;
      game.showBanner('Storm rolling in', 'Hunger falls faster in the rain');
      game.sound.thunder();
    }
  }
  const wind = Math.sin(w.windPhase) * 90 - 60;
  w.rain = w.rain.filter((drop) => {
    drop.y += drop.v * dt;
    drop.x += wind * dt;
    return drop.y < 740;
  });
  return w.storm ? 1.8 : 1.0; // hunger drain multiplier
}

/** Draw wind-blown rain streaks and the storm's grey wash over the world. */
export function drawWeather(ctx, game) {
  const w = game.weather;
  if (!w.storm) return;
  ctx.fillStyle = 'rgba(70,90,110,0.20)';
  ctx.fillRect(0, 0, 1280, 720);
  const wind = Math.sin(w.windPhase) * 90 - 60;
  ctx.strokeStyle = 'rgba(205,230,255,0.72)';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  for (const drop of w.rain) {
    ctx.moveTo(drop.x, drop.y);
    ctx.lineTo(drop.x - wind * 0.026, drop.y - 18);
  }
  ctx.stroke();
  // A second, sparser pass of bright streaks keeps the rain readable at a glance.
  ctx.strokeStyle = 'rgba(235,248,255,0.85)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let i = 0; i < w.rain.length; i += 5) {
    const drop = w.rain[i];
    ctx.moveTo(drop.x, drop.y);
    ctx.lineTo(drop.x - wind * 0.026, drop.y - 22);
  }
  ctx.stroke();
}
