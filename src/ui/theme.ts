// Paper and ink. The shape colours are borrowed from risograph print inks.
// Night is the odd one out: navy sky instead of paper, and the stars glow.

import { settings } from '../meta/profile.ts';

export type Look = 'light' | 'dark' | 'night';

export interface Palette {
  name: Look;
  dark: boolean;
  paper: string;
  ink: string;
  faint: string;
  wrong: string;
  inks: string[];
  /** Star dot before and after the solve. */
  star: string;
  starDone: string;
  /** Halo drawn behind every star, or null for plain dots. */
  glow: string | null;
}

const LIGHT: Palette = {
  name: 'light',
  dark: false,
  paper: '#f3eee4',
  ink: '#25222b',
  faint: 'rgba(37, 34, 43, 0.13)',
  wrong: '#d6453d',
  inks: ['#f2a0bc', '#f5cf5f', '#80c8b8', '#93abed', '#f4a472', '#acd585', '#c9abe6'],
  star: '#f3eee4',
  starDone: '#25222b',
  glow: null,
};

const DARK: Palette = {
  name: 'dark',
  dark: true,
  paper: '#19181e',
  ink: '#ece4d6',
  faint: 'rgba(236, 228, 214, 0.12)',
  wrong: '#ff6a5c',
  inks: ['#b5577a', '#b98d2a', '#2f8a78', '#4d67b3', '#b9673a', '#5f8f3d', '#7e60ad'],
  star: '#19181e',
  starDone: '#ece4d6',
  glow: null,
};

const NIGHT: Palette = {
  name: 'night',
  dark: true,
  paper: '#11152c',
  ink: '#e9e3d3',
  faint: 'rgba(196, 206, 255, 0.11)',
  wrong: '#ff7b6b',
  inks: ['#c45d8e', '#d2a13f', '#2f9b8d', '#5873d4', '#cf6c47', '#68a14a', '#8c69cf'],
  star: '#fff5dc',
  starDone: '#f6c85f',
  glow: 'rgba(255, 226, 150, 0.42)',
};

export const PALETTES: Record<Look, Palette> = { light: LIGHT, dark: DARK, night: NIGHT };

export const INK_COUNT = LIGHT.inks.length;

/** The look on screen right now: Auto follows the device between light and dark. */
export function look(): Look {
  if (settings.theme !== 'system') return settings.theme;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function isDark(): boolean {
  return PALETTES[look()].dark;
}

export function palette(): Palette {
  return PALETTES[look()];
}

export function applyTheme() {
  const p = palette();
  const root = document.documentElement;
  root.dataset.theme = p.name;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.paper);
}

const grains = new WeakMap<CanvasRenderingContext2D, { dark: boolean; pattern: CanvasPattern | null }>();

/** A fine paper grain laid over the inks so they read as print, not as flat fills. */
export function grainPattern(ctx: CanvasRenderingContext2D, dark: boolean): CanvasPattern | null {
  const cached = grains.get(ctx);
  if (cached && cached.dark === dark) return cached.pattern;
  const size = 96;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;
  const img = g.createImageData(size, size);
  // Fixed seed: the grain must not crawl between frames.
  let s = 7;
  for (let i = 0; i < size * size; i++) {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    const v = (s >> 16) & 255;
    const o = i * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = dark ? 255 : 0;
    img.data[o + 3] = v < 60 ? 34 : v > 230 ? 18 : 0;
  }
  g.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(c, 'repeat');
  grains.set(ctx, { dark, pattern });
  return pattern;
}
