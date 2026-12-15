// Synthesized move sounds (WebAudio, no sample files): four styles.
import { settings } from '../settings.js';
import { isCapture, isCastle, mvPromo } from '../core/board.js';

let ctx = null;
const ac = () => {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
};

function noiseBurst(c, t, dur, freq, q, gain) {
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination);
  src.start(t);
}

function tone(c, t, freq, dur, type, gain, slide = 0) {
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}

const STYLES = {
  wood: {
    move: (c, t, v) => { noiseBurst(c, t, 0.09, 1900, 3, 0.9 * v); tone(c, t, 220, 0.07, 'sine', 0.25 * v, 0.7); },
    capture: (c, t, v) => { noiseBurst(c, t, 0.12, 1300, 2, 1.2 * v); noiseBurst(c, t + 0.035, 0.08, 2400, 4, 0.6 * v); tone(c, t, 160, 0.1, 'sine', 0.35 * v, 0.6); },
    check: (c, t, v) => { noiseBurst(c, t, 0.09, 1900, 3, 0.8 * v); tone(c, t + 0.02, 880, 0.12, 'triangle', 0.18 * v); },
    good: (c, t, v) => { tone(c, t, 660, 0.12, 'sine', 0.22 * v); tone(c, t + 0.09, 990, 0.18, 'sine', 0.2 * v); },
    bad: (c, t, v) => { tone(c, t, 220, 0.22, 'triangle', 0.25 * v, 0.7); },
    done: (c, t, v) => { [523, 659, 784, 1047].forEach((f, i) => tone(c, t + i * 0.09, f, 0.25, 'sine', 0.18 * v)); },
  },
  soft: {
    move: (c, t, v) => tone(c, t, 420, 0.08, 'sine', 0.22 * v, 0.8),
    capture: (c, t, v) => { tone(c, t, 300, 0.1, 'sine', 0.28 * v, 0.7); tone(c, t + 0.04, 220, 0.1, 'sine', 0.2 * v); },
    check: (c, t, v) => tone(c, t, 740, 0.14, 'sine', 0.2 * v),
    good: (c, t, v) => { tone(c, t, 587, 0.14, 'sine', 0.2 * v); tone(c, t + 0.1, 880, 0.2, 'sine', 0.18 * v); },
    bad: (c, t, v) => tone(c, t, 196, 0.25, 'sine', 0.24 * v, 0.8),
    done: (c, t, v) => { [440, 554, 659, 880].forEach((f, i) => tone(c, t + i * 0.1, f, 0.3, 'sine', 0.16 * v)); },
  },
  click: {
    move: (c, t, v) => noiseBurst(c, t, 0.03, 4200, 6, 0.9 * v),
    capture: (c, t, v) => { noiseBurst(c, t, 0.03, 3600, 6, 1.0 * v); noiseBurst(c, t + 0.05, 0.03, 2600, 6, 0.8 * v); },
    check: (c, t, v) => { noiseBurst(c, t, 0.03, 4200, 6, 0.9 * v); tone(c, t, 1200, 0.06, 'square', 0.05 * v); },
    good: (c, t, v) => tone(c, t, 1320, 0.08, 'square', 0.06 * v),
    bad: (c, t, v) => tone(c, t, 180, 0.15, 'square', 0.07 * v),
    done: (c, t, v) => { [880, 1320].forEach((f, i) => tone(c, t + i * 0.08, f, 0.1, 'square', 0.06 * v)); },
  },
  arcade: {
    move: (c, t, v) => tone(c, t, 520, 0.07, 'square', 0.07 * v, 1.4),
    capture: (c, t, v) => { tone(c, t, 300, 0.14, 'sawtooth', 0.08 * v, 0.4); noiseBurst(c, t, 0.08, 900, 1, 0.5 * v); },
    check: (c, t, v) => { tone(c, t, 880, 0.08, 'square', 0.07 * v); tone(c, t + 0.08, 880, 0.08, 'square', 0.07 * v); },
    good: (c, t, v) => { [660, 880, 1320].forEach((f, i) => tone(c, t + i * 0.06, f, 0.08, 'square', 0.06 * v)); },
    bad: (c, t, v) => tone(c, t, 300, 0.3, 'sawtooth', 0.08 * v, 0.3),
    done: (c, t, v) => { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(c, t + i * 0.07, f, 0.12, 'square', 0.06 * v)); },
  },
};

export const SOUND_STYLES = { wood: 'Wooden board', soft: 'Soft tones', click: 'Clicky', arcade: 'Arcade' };

export const sound = {
  play(kind) {
    if (!settings.sound) return;
    const c = ac();
    if (!c) return;
    const st = STYLES[settings.soundStyle] || STYLES.wood;
    (st[kind] || st.move)(c, c.currentTime + 0.005, settings.volume ?? 0.55);
  },
  forMove(before, m) {
    const after = before.made(m);
    if (after.inCheck()) this.play('check');
    else if (isCapture(m)) this.play('capture');
    else this.play('move');
    void isCastle; void mvPromo;
  },
};
