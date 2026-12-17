// Every star has its own note, so painting a shape plays it softly and the
// solve turns the board into a little music box. All synthesised; no files.

import { settings } from '../meta/profile.ts';

// Two octaves of a major pentatonic scale, in Hz, starting at D4.
const SCALE = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0, 987.77];

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function audio(): AudioContext | null {
  if (!settings.sound) return null;
  if (!ctx) {
    try {
      // Respect the ringer switch on iOS, and don't stop other apps' music.
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = 'ambient';
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

function pluck(freq: number, when: number, gain: number, decay: number) {
  const a = audio();
  if (!a || !master) return;
  const t = a.currentTime + when;
  const env = a.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(gain, t + 0.006);
  env.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  const tone = a.createOscillator();
  tone.type = 'sine';
  tone.frequency.value = freq;
  const over = a.createOscillator();
  over.type = 'triangle';
  over.frequency.value = freq * 2;
  const overGain = a.createGain();
  overGain.gain.value = 0.18;
  tone.connect(env);
  over.connect(overGain).connect(env);
  env.connect(master);
  tone.start(t);
  over.start(t);
  tone.stop(t + decay + 0.05);
  over.stop(t + decay + 0.05);
}

export const noteOf = (star: number) => SCALE[star % SCALE.length] * (star >= SCALE.length * 2 ? 0.5 : 1);

let lastPaint = 0;

export const sound = {
  /** Call from a touch handler once so iOS lets audio start. */
  unlock() {
    audio();
  },
  paint(star: number) {
    const now = performance.now();
    if (now - lastPaint < 35) return;
    lastPaint = now;
    pluck(noteOf(star), 0, 0.12, 0.35);
  },
  erase() {
    pluck(196, 0, 0.07, 0.15);
  },
  nope() {
    pluck(110, 0, 0.12, 0.18);
    pluck(116.5, 0.01, 0.08, 0.18);
  },
  select(star: number) {
    pluck(noteOf(star) * 2, 0, 0.05, 0.2);
  },
  /** A star's shape lands after its half turn. */
  land(star: number, when = 0) {
    pluck(noteOf(star), when, 0.16, 1.1);
  },
  chord() {
    for (const [i, f] of [293.66, 369.99, 440, 587.33].entries()) pluck(f, i * 0.07, 0.11, 2.2);
  },
};
