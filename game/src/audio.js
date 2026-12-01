// audio.js — generative WebAudio sound: every effect is synthesised from oscillators and
// filtered noise (no audio files). The bank starts on the first user gesture, as browsers
// require, and a soft water ambience runs underneath, with birds by day and crickets by night.

/** Create the sound bank. Call unlock() from the first click or key press. */
export function createSoundBank() {
  let ctx = null;
  let master = null;
  let muted = false;
  let ambienceNodes = null;

  function ensureContext() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    return true;
  }

  /** A short burst of filtered noise: chops, splashes, thuds. */
  function noiseBurst(duration, filterFreq, gainPeak, type) {
    if (!ensureContext() || muted) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const filter = ctx.createBiquadFilter(); filter.type = type || 'lowpass'; filter.frequency.value = filterFreq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    src.connect(filter); filter.connect(gain); gain.connect(master);
    src.start();
  }

  /** A simple pitched blip with a pitch glide. */
  function tone(freqFrom, freqTo, duration, gainPeak, wave) {
    if (!ensureContext() || muted) return;
    const osc = ctx.createOscillator(); osc.type = wave || 'sine';
    osc.frequency.setValueAtTime(freqFrom, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), ctx.currentTime + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain); gain.connect(master);
    osc.start(); osc.stop(ctx.currentTime + duration + 0.02);
  }

  return {
    unlock() { if (ensureContext() && ctx.state === 'suspended') ctx.resume(); },
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.5; return muted; },
    isMuted() { return muted; },
    chop() { noiseBurst(0.09, 900, 0.5); tone(140, 70, 0.08, 0.25, 'triangle'); },
    swing() { noiseBurst(0.12, 2400, 0.12, 'bandpass'); },
    pickup() { tone(660, 880, 0.09, 0.18); setTimeout(() => tone(880, 1180, 0.1, 0.14), 55); },
    craft() { noiseBurst(0.06, 1600, 0.3); setTimeout(() => noiseBurst(0.06, 1200, 0.25), 70); tone(420, 620, 0.12, 0.12, 'triangle'); },
    place() { noiseBurst(0.14, 500, 0.45); tone(110, 60, 0.14, 0.3, 'triangle'); },
    eat() { noiseBurst(0.08, 700, 0.2); setTimeout(() => noiseBurst(0.08, 600, 0.18), 110); },
    hurt() { tone(220, 90, 0.18, 0.35, 'sawtooth'); noiseBurst(0.12, 800, 0.25); },
    creatureHit() { tone(320, 140, 0.1, 0.25, 'square'); },
    splash() { noiseBurst(0.2, 1800, 0.16, 'bandpass'); },
    cookDone() { tone(520, 780, 0.14, 0.16); setTimeout(() => tone(780, 1040, 0.16, 0.14), 90); },
    nightSting() { tone(196, 185, 0.9, 0.16, 'triangle'); tone(147, 139, 1.1, 0.12, 'triangle'); },
    dawnChime() { tone(523, 523, 0.16, 0.12); setTimeout(() => tone(659, 659, 0.16, 0.12), 120); setTimeout(() => tone(784, 784, 0.22, 0.12), 240); },
    thunder() { noiseBurst(0.7, 220, 0.5); },
    sting() { tone(880, 240, 0.22, 0.3, 'sawtooth'); noiseBurst(0.14, 2600, 0.2, 'bandpass'); },
    drink() { tone(300, 520, 0.12, 0.16, 'sine'); setTimeout(() => tone(380, 620, 0.12, 0.13, 'sine'), 90); },
    egretCall() { tone(1400, 900, 0.16, 0.14, 'triangle'); setTimeout(() => tone(1200, 800, 0.14, 0.1, 'triangle'), 110); },
    tideBell() { tone(392, 392, 0.5, 0.1, 'sine'); setTimeout(() => tone(294, 294, 0.6, 0.08, 'sine'), 160); },
    /** Start the looping water ambience once; call after unlock. */
    startAmbience() {
      if (!ensureContext() || ambienceNodes) return;
      const len = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { const white = Math.random() * 2 - 1; last = (last + 0.03 * white) / 1.03; data[i] = last * 3.2; }
      const src = ctx.createBufferSource(); src.buffer = buffer; src.loop = true;
      const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420;
      const gain = ctx.createGain(); gain.gain.value = 0.05;
      src.connect(filter); filter.connect(gain); gain.connect(master);
      src.start();
      ambienceNodes = { src, gain };
    },
    /** Occasional wildlife: birds by day, crickets by night. Called by the main loop on a timer. */
    wildlife(night) {
      if (muted) return;
      if (night) { tone(4200, 4300, 0.05, 0.03); setTimeout(() => tone(4200, 4300, 0.05, 0.025), 90); }
      else { tone(2400, 3100, 0.09, 0.05); setTimeout(() => tone(2800, 2400, 0.08, 0.04), 120); }
    },
  };
}
