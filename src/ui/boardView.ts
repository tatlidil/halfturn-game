// Draws a board and turns touches into moves.
//
// Touch a star (or any tile of its shape) to pick it up, then tap or drag
// over tiles to give them to it. Each tile brings its twin along. Tapping a
// tile of the star you are holding clears it.

import type { Board, Change } from '../core/board.ts';
import { grainPattern, type Palette } from './theme.ts';

export interface ViewHooks {
  select(star: number): void;
  paint(star: number, count: number): void;
  erase(): void;
  refuse(reason: 'off' | 'taken' | 'nostar'): void;
  /** A stroke finished and changed the board. */
  changed(): void;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const backOut = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);

interface Spin {
  t0: number;
  /** Start delay of each star, ms. */
  delay: number[];
  dur: number;
  landed: Set<number>;
  onLand: (star: number) => void;
  done: () => void;
}

export class BoardView {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private board: Board;
  private pal: Palette;
  private starInk: number[];
  private hooks: ViewHooks;

  private cssW = 0;
  private cssH = 0;
  private cell = 0;
  private ox = 0;
  private oy = 0;
  private dpr = 1;

  active = -1;
  enabled = true;
  private pointer: number | null = null;
  private last = -1;
  private moved = false;
  private eraseOnUp = -1;
  private strokeRefused = false;

  private grow = new Map<number, number>();
  private fade = new Map<number, { t0: number; star: number }>();
  private flashes: { cell: number; t0: number; star: number; reason: 'off' | 'taken' }[] = [];
  private link: { a: number; b: number; star: number; t0: number } | null = null;
  private spin: Spin | null = null;
  /** A ghost finger showing a move: from one tile (or the star, -1) to another. */
  private demo: { from: number; to: number; star: number; t0: number } | null = null;
  private settled = false;
  private raf = 0;
  private doneTimer = 0;
  private readonly unbind: () => void;

  constructor(canvas: HTMLCanvasElement, board: Board, pal: Palette, starInk: number[], hooks: ViewHooks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d canvas');
    this.ctx = ctx;
    this.board = board;
    this.pal = pal;
    this.starInk = starInk;
    this.hooks = hooks;
    const down = (e: PointerEvent) => this.down(e);
    const move = (e: PointerEvent) => this.move(e);
    const up = (e: PointerEvent) => this.up(e, false);
    const cancel = (e: PointerEvent) => this.up(e, true);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    this.unbind = () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
    };
  }

  /** A finger is on the board right now (tool buttons wait until it lifts). */
  get touching(): boolean {
    return this.pointer !== null;
  }

  destroy() {
    this.unbind();
    clearTimeout(this.doneTimer);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  setPalette(pal: Palette) {
    this.pal = pal;
    this.request();
  }

  inkOf(star: number): string {
    return this.pal.inks[this.starInk[star]];
  }

  /** Fits the board into `w` × `h` CSS pixels. */
  resize(w: number, h: number) {
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.cssW = w;
    this.cssH = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    const { w: bw, h: bh } = this.board.p;
    const pad = 4;
    this.cell = Math.floor(Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh, 76));
    this.ox = Math.round((w - this.cell * bw) / 2);
    this.oy = Math.round((h - this.cell * bh) / 2);
    this.request();
  }

  /** Lets the screen know where a tile is, for hints and toasts. */
  cellRect(c: number): { x: number; y: number; size: number } {
    const { w } = this.board.p;
    return { x: this.ox + (c % w) * this.cell, y: this.oy + Math.floor(c / w) * this.cell, size: this.cell };
  }

  /** Animate changes made from outside (undo, hint, restart). */
  show(changes: Change[]) {
    const now = performance.now();
    for (const ch of changes) {
      if (ch.to >= 0) this.grow.set(ch.cell, now);
      else if (ch.from >= 0) this.fade.set(ch.cell, { t0: now, star: ch.from });
    }
    this.request();
  }

  /** Loops a ghost finger dragging from `from` (a tile, or -1 for the star) to `to`. Null stops it. */
  setDemo(d: { from: number; to: number; star: number } | null) {
    this.demo = d ? { ...d, t0: performance.now() } : null;
    this.request();
  }

  pulse(cell: number) {
    this.flashes.push({ cell, t0: performance.now(), star: -1, reason: 'taken' });
    this.request();
  }

  request() {
    if (!this.raf) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  // ---- input -------------------------------------------------------------

  private cellAt(e: PointerEvent): number {
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left - this.ox) / this.cell);
    const y = Math.floor((e.clientY - r.top - this.oy) / this.cell);
    const { w, h } = this.board.p;
    return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x;
  }

  private down(e: PointerEvent) {
    if (!this.enabled || this.pointer !== null) return;
    const c = this.cellAt(e);
    if (c < 0) return;
    e.preventDefault();
    this.pointer = e.pointerId;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events */
    }
    this.last = c;
    this.moved = false;
    this.eraseOnUp = -1;
    this.strokeRefused = false;
    this.board.begin();
    const owner = this.board.owner[c];
    if (this.board.locked[c] >= 0) {
      this.pick(this.board.locked[c]);
    } else if (owner >= 0) {
      if (owner === this.active) this.eraseOnUp = c;
      else this.pick(owner);
    } else if (this.active >= 0) {
      this.paint(c);
    } else {
      this.hooks.refuse('nostar');
    }
  }

  private move(e: PointerEvent) {
    if (e.pointerId !== this.pointer) return;
    const c = this.cellAt(e);
    if (c < 0 || c === this.last) return;
    this.moved = true;
    this.eraseOnUp = -1;
    if (this.active >= 0) {
      // Fast swipes skip tiles; walk the line between them so none are missed.
      for (const step of this.line(this.last, c)) this.paint(step);
    }
    this.last = c;
  }

  /** `cancelled`: the system took the touch away (a gesture, a call); never treat that as a tap. */
  private up(e: PointerEvent, cancelled: boolean) {
    if (e.pointerId !== this.pointer) return;
    this.pointer = null;
    if (!cancelled && !this.moved && this.eraseOnUp >= 0) {
      const changes = this.board.erase(this.eraseOnUp);
      if (changes.length) {
        this.show(changes);
        this.hooks.erase();
      }
    }
    if (this.board.end()) this.hooks.changed();
    this.link = null;
    this.request();
  }

  private line(from: number, to: number): number[] {
    const { w } = this.board.p;
    let x0 = from % w;
    let y0 = Math.floor(from / w);
    const x1 = to % w;
    const y1 = Math.floor(to / w);
    const out: number[] = [];
    // Step one axis at a time so the path never cuts a corner.
    while (x0 !== x1 || y0 !== y1) {
      const dx = x1 - x0;
      const dy = y1 - y0;
      if (Math.abs(dx) >= Math.abs(dy)) x0 += Math.sign(dx);
      else y0 += Math.sign(dy);
      out.push(y0 * w + x0);
    }
    return out;
  }

  private pick(star: number) {
    if (star !== this.active) {
      this.active = star;
      this.hooks.select(star);
    }
    this.request();
  }

  private paint(c: number) {
    const res = this.board.paint(c, this.active);
    const now = performance.now();
    if (!res.ok) {
      if (this.board.owner[c] >= 0 && this.board.locked[c] >= 0) return; // dragging over a star: not an error
      this.flashes.push({ cell: c, t0: now, star: this.active, reason: res.reason });
      if (!this.strokeRefused) this.hooks.refuse(res.reason);
      this.strokeRefused = true;
      this.request();
      return;
    }
    if (!res.changes.length) return;
    this.show(res.changes);
    const t = this.board.twin(c, this.active);
    this.link = { a: c, b: t, star: this.active, t0: now };
    this.hooks.paint(this.active, res.changes.filter((ch) => ch.to >= 0).length);
  }

  // ---- the solve ---------------------------------------------------------

  /** Every shape turns half a turn around its star and lands on itself. */
  playSolve(onLand: (star: number) => void, reduced: boolean): Promise<void> {
    this.enabled = false;
    this.active = -1;
    const stars = this.board.p.stars;
    if (reduced) {
      this.settled = true;
      this.request();
      return Promise.resolve();
    }
    const order = stars.map((_, i) => i).sort((a, b) => stars[a].y - stars[b].y || stars[a].x - stars[b].x);
    const gap = Math.min(110, 1500 / stars.length);
    const delay = new Array<number>(stars.length);
    order.forEach((s, i) => (delay[s] = i * gap));
    return new Promise((done) => {
      this.spin = { t0: performance.now(), delay, dur: 720, landed: new Set(), onLand, done };
      this.request();
    });
  }

  // ---- drawing -----------------------------------------------------------

  private frame(now: number) {
    this.raf = 0;
    const busy = this.draw(now);
    if (busy) this.request();
  }

  /** Draws one frame. Returns true while something is still moving. */
  private draw(now: number): boolean {
    const { ctx, board, pal, cell, ox, oy } = this;
    const { w, h, stars } = board.p;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    if (!cell) return false;
    let busy = false;
    const thick = Math.max(2, cell * 0.065);
    const stray = board.stray();
    const spin = this.spin;
    const spinT = (s: number) => (spin ? Math.min(1, Math.max(0, (now - spin.t0 - spin.delay[s]) / spin.dur)) : 0);
    const turning = (s: number) => {
      const t = spinT(s);
      return t > 0 && t < 1;
    };

    // Fills.
    for (let c = 0; c < board.n; c++) {
      const k = board.owner[c];
      const x = ox + (c % w) * cell;
      const y = oy + Math.floor(c / w) * cell;
      if (k < 0) {
        const f = this.fade.get(c);
        if (f) {
          const t = (now - f.t0) / 140;
          if (t >= 1) this.fade.delete(c);
          else {
            busy = true;
            ctx.globalAlpha = 1 - t;
            ctx.fillStyle = this.inkOf(f.star);
            ctx.fillRect(x, y, cell, cell);
            ctx.globalAlpha = 1;
          }
        }
        continue;
      }
      if (turning(k)) continue;
      let s = 1;
      const g = this.grow.get(c);
      if (g !== undefined) {
        const t = (now - g) / 190;
        if (t >= 1) this.grow.delete(c);
        else {
          busy = true;
          s = 0.35 + 0.65 * backOut(Math.max(0, t));
        }
      }
      ctx.globalAlpha = stray[c] ? 0.42 : 1;
      ctx.fillStyle = this.inkOf(k);
      const inset = (cell * (1 - s)) / 2;
      ctx.fillRect(x + inset - 0.25, y + inset - 0.25, cell * s + 0.5, cell * s + 0.5);
      ctx.globalAlpha = 1;
    }
    // Grain only on the inked tiles: the paper itself stays clean.
    const grain = grainPattern(ctx, pal.dark);
    if (grain) {
      ctx.save();
      ctx.beginPath();
      for (let c = 0; c < board.n; c++) {
        const k = board.owner[c];
        if (k >= 0 && !turning(k)) ctx.rect(ox + (c % w) * cell, oy + Math.floor(c / w) * cell, cell, cell);
      }
      ctx.clip();
      ctx.fillStyle = grain;
      ctx.fillRect(ox, oy, w * cell, h * cell);
      ctx.restore();
    }

    // Faint grid.
    ctx.strokeStyle = pal.faint;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < w; x++) {
      ctx.moveTo(ox + x * cell, oy);
      ctx.lineTo(ox + x * cell, oy + h * cell);
    }
    for (let y = 1; y < h; y++) {
      ctx.moveTo(ox, oy + y * cell);
      ctx.lineTo(ox + w * cell, oy + y * cell);
    }
    ctx.stroke();

    // Shape outlines: wherever two different owners meet.
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = thick;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let c = 0; c < board.n; c++) {
      const x = c % w;
      const y = Math.floor(c / w);
      const a = board.owner[c];
      if (a >= 0 && turning(a)) continue;
      if (x < w - 1) {
        const b = board.owner[c + 1];
        if (a !== b && (a >= 0 || b >= 0) && !(b >= 0 && turning(b))) {
          ctx.moveTo(ox + (x + 1) * cell, oy + y * cell);
          ctx.lineTo(ox + (x + 1) * cell, oy + (y + 1) * cell);
        }
      }
      if (y < h - 1) {
        const b = board.owner[c + w];
        if (a !== b && (a >= 0 || b >= 0) && !(b >= 0 && turning(b))) {
          ctx.moveTo(ox + x * cell, oy + (y + 1) * cell);
          ctx.lineTo(ox + (x + 1) * cell, oy + (y + 1) * cell);
        }
      }
    }
    ctx.stroke();
    ctx.lineJoin = 'round';
    ctx.strokeRect(ox, oy, w * cell, h * cell);

    // Shapes mid-turn, lifted off the paper.
    if (spin) {
      busy = true;
      for (let s = 0; s < stars.length; s++) {
        const t = spinT(s);
        if (t >= 1 && !spin.landed.has(s)) {
          spin.landed.add(s);
          spin.onLand(s);
        }
        if (t <= 0 || t >= 1) continue;
        this.drawTurning(s, t);
      }
      if (spin.landed.size === stars.length) {
        this.spin = null;
        this.settled = true;
        this.doneTimer = window.setTimeout(spin.done, 260);
      }
    }

    // Twin guide while painting.
    if (this.link) {
      const t = (now - this.link.t0) / 700;
      if (t < 1) {
        busy = true;
        const { a, b, star } = this.link;
        this.guide(a, b, star, pal.ink, 0.45 * (1 - t));
      }
    }

    // Refusals.
    this.flashes = this.flashes.filter((f) => now - f.t0 < 520);
    for (const f of this.flashes) {
      busy = true;
      const t = (now - f.t0) / 520;
      const r = this.cellRect(f.cell);
      const shake = Math.sin(t * Math.PI * 6) * (1 - t) * cell * 0.06;
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = f.star < 0 ? pal.ink : pal.wrong;
      ctx.lineWidth = thick;
      ctx.strokeRect(r.x + thick / 2 + shake, r.y + thick / 2, cell - thick, cell - thick);
      if (f.star >= 0 && f.reason === 'off') this.guide(f.cell, -1, f.star, pal.wrong, 0.8 * (1 - t));
      ctx.globalAlpha = 1;
    }

    // Stars.
    const r = Math.max(4.5, cell * 0.16);
    for (let s = 0; s < stars.length; s++) {
      const x = ox + (stars[s].x * cell) / 2;
      const y = oy + (stars[s].y * cell) / 2;
      const held = s === this.active;
      const done = this.settled || (spin && spinT(s) >= 1);
      if (held) {
        const p = 0.5 + 0.5 * Math.sin(now / 260);
        busy = true;
        ctx.globalAlpha = 0.25 + 0.2 * p;
        ctx.fillStyle = this.inkOf(s);
        ctx.beginPath();
        ctx.arc(x, y, r * (1.9 + 0.25 * p), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (pal.glow) {
        // Night: a soft halo, so the stars read as lights in the sky.
        const halo = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * (done ? 3.2 : 2.6));
        halo.addColorStop(0, pal.glow);
        halo.addColorStop(1, 'rgba(255, 226, 150, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(x, y, r * (done ? 3.2 : 2.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = done ? pal.starDone : held ? this.inkOf(s) : pal.star;
      ctx.fill();
      ctx.lineWidth = Math.max(1.6, thick * 0.75);
      ctx.strokeStyle = pal.glow && !held ? pal.paper : pal.ink;
      ctx.stroke();
    }
    if (this.demo && this.pointer === null && !spin) {
      busy = true;
      this.drawDemo(now);
    }
    return busy || this.grow.size > 0 || this.fade.size > 0;
  }

  private drawDemo(now: number) {
    const { ctx, cell, board, pal } = this;
    const d = this.demo!;
    const loop = 2900;
    const t = (now - d.t0) % loop;
    const s = board.p.stars[d.star];
    const centre = (c: number): [number, number] => {
      if (c < 0) return [this.ox + (s.x * cell) / 2, this.oy + (s.y * cell) / 2];
      const r = this.cellRect(c);
      return [r.x + cell / 2, r.y + cell / 2];
    };
    const [ax, ay] = centre(d.from);
    const [bx, by] = centre(d.to);
    // Phases: press, drag, hold, lift, rest.
    const move = Math.min(1, Math.max(0, (t - 350) / 850));
    const e = ease(move);
    const x = ax + (bx - ax) * e;
    const y = ay + (by - ay) * e;
    const alpha = t < 250 ? t / 250 : t < 2050 ? 1 : t < 2450 ? 1 - (t - 2050) / 400 : 0;
    if (alpha <= 0) return;
    const press = t < 350 ? 1 - 0.15 * Math.sin((Math.PI * t) / 350) : 1;

    // The tile and its twin, sketched in before they are painted.
    const twin = board.twin(d.to, d.star);
    const shown = Math.min(1, Math.max(0, (t - 1050) / 250)) * alpha;
    if (shown > 0 && board.owner[d.to] < 0 && twin >= 0) {
      ctx.save();
      for (const c of [d.to, twin]) {
        const r = this.cellRect(c);
        ctx.globalAlpha = 0.42 * shown;
        ctx.fillStyle = this.inkOf(d.star);
        ctx.fillRect(r.x + 3, r.y + 3, cell - 6, cell - 6);
        ctx.globalAlpha = 0.9 * shown;
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = Math.max(1.5, cell * 0.04);
        ctx.setLineDash([cell * 0.1, cell * 0.08]);
        ctx.strokeRect(r.x + 3, r.y + 3, cell - 6, cell - 6);
      }
      ctx.restore();
      this.guide(d.to, twin, d.star, pal.ink, 0.6 * shown);
    }

    // The finger tip.
    const r = Math.min(26, Math.max(14, cell * 0.3)) * press;
    ctx.save();
    ctx.globalAlpha = 0.22 * alpha;
    ctx.fillStyle = pal.ink;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.75 * alpha;
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private drawTurning(s: number, t: number) {
    const { ctx, board, cell, ox, oy, pal } = this;
    const { w, stars } = board.p;
    const cx = ox + (stars[s].x * cell) / 2;
    const cy = oy + (stars[s].y * cell) / 2;
    const e = ease(t);
    const lift = 1 + 0.07 * Math.sin(Math.PI * t);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI * e);
    ctx.scale(lift, lift);
    ctx.translate(-cx, -cy);
    ctx.shadowColor = pal.dark ? 'rgba(0,0,0,0.55)' : 'rgba(40,30,20,0.22)';
    ctx.shadowBlur = cell * 0.35 * Math.sin(Math.PI * t);
    ctx.shadowOffsetY = cell * 0.08 * Math.sin(Math.PI * t);
    ctx.fillStyle = this.inkOf(s);
    ctx.beginPath();
    for (let c = 0; c < board.n; c++) {
      if (board.owner[c] === s) ctx.rect(ox + (c % w) * cell - 0.25, oy + Math.floor(c / w) * cell - 0.25, cell + 0.5, cell + 0.5);
    }
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = Math.max(2, cell * 0.065);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let c = 0; c < board.n; c++) {
      if (board.owner[c] !== s) continue;
      const x = ox + (c % w) * cell;
      const y = oy + Math.floor(c / w) * cell;
      const same = (d: number) => d >= 0 && board.owner[d] === s;
      const col = c % w;
      if (!same(col > 0 ? c - 1 : -1)) (ctx.moveTo(x, y), ctx.lineTo(x, y + cell));
      if (!same(col < w - 1 ? c + 1 : -1)) (ctx.moveTo(x + cell, y), ctx.lineTo(x + cell, y + cell));
      if (!same(c - w)) (ctx.moveTo(x, y), ctx.lineTo(x + cell, y));
      if (!same(c + w < board.n ? c + w : -1)) (ctx.moveTo(x, y + cell), ctx.lineTo(x + cell, y + cell));
    }
    ctx.stroke();
    ctx.restore();
  }

  /** A dashed line from a tile, through the star, to its twin (or off the board). */
  private guide(a: number, b: number, star: number, color: string, alpha: number) {
    const { ctx, cell, ox, oy } = this;
    const s = this.board.p.stars[star];
    const sx = ox + (s.x * cell) / 2;
    const sy = oy + (s.y * cell) / 2;
    const ra = this.cellRect(a);
    const ax = ra.x + cell / 2;
    const ay = ra.y + cell / 2;
    const bx = 2 * sx - ax;
    const by = 2 * sy - ay;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, cell * 0.04);
    ctx.setLineDash([cell * 0.12, cell * 0.12]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    for (const [x, y] of [
      [ax, ay],
      [bx, by],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2.5, cell * 0.07), 0, Math.PI * 2);
      ctx.fill();
    }
    if (b < 0) {
      // Mark where the twin would have to be.
      const m = cell * 0.16;
      ctx.lineWidth = Math.max(2, cell * 0.06);
      ctx.beginPath();
      ctx.moveTo(bx - m, by - m);
      ctx.lineTo(bx + m, by + m);
      ctx.moveTo(bx + m, by - m);
      ctx.lineTo(bx - m, by + m);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** A small picture of a board for lists: the finished mosaic, or just the stars. */
export function drawThumb(
  canvas: HTMLCanvasElement,
  p: { w: number; h: number; stars: { x: number; y: number }[] },
  owner: ArrayLike<number> | null,
  ink: (star: number) => string,
  pal: Palette,
  size: number,
) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const cell = Math.floor((size / Math.max(p.w, p.h)) * dpr) / dpr;
  const W = cell * p.w;
  const H = cell * p.h;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = p.w * p.h;
  if (owner) {
    for (let c = 0; c < n; c++) {
      if (owner[c] < 0) continue;
      ctx.fillStyle = ink(owner[c]);
      ctx.fillRect((c % p.w) * cell, Math.floor(c / p.w) * cell, cell + 0.3, cell + 0.3);
    }
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = Math.max(1, cell * 0.12);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let c = 0; c < n; c++) {
      const x = c % p.w;
      const y = Math.floor(c / p.w);
      if (x < p.w - 1 && owner[c] !== owner[c + 1]) {
        ctx.moveTo((x + 1) * cell, y * cell);
        ctx.lineTo((x + 1) * cell, (y + 1) * cell);
      }
      if (y < p.h - 1 && owner[c] !== owner[c + p.w]) {
        ctx.moveTo(x * cell, (y + 1) * cell);
        ctx.lineTo((x + 1) * cell, (y + 1) * cell);
      }
    }
    ctx.stroke();
  } else {
    ctx.strokeStyle = pal.faint;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < p.w; x++) {
      ctx.moveTo(x * cell, 0);
      ctx.lineTo(x * cell, H);
    }
    for (let y = 1; y < p.h; y++) {
      ctx.moveTo(0, y * cell);
      ctx.lineTo(W, y * cell);
    }
    ctx.stroke();
    ctx.fillStyle = pal.glow ? pal.star : pal.ink;
    for (const s of p.stars) {
      ctx.beginPath();
      ctx.arc((s.x * cell) / 2, (s.y * cell) / 2, Math.max(1, cell * 0.16), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = Math.max(1, cell * 0.12);
  ctx.strokeRect(0, 0, W, H);
}
