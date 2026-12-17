// Screens and the flow between them.

import { Board } from '../core/board.ts';
import {
  BOOK_IDS,
  bookPuzzle,
  bookSize,
  dailyNumber,
  dailyPuzzle,
  dateOf,
  dayNumber,
  EPOCH,
  weekday,
  type BookId,
} from '../core/catalog.ts';
import { packOwners, unpackOwners, type Puzzle } from '../core/codec.ts';
import { inkIndex } from '../core/color.ts';
import { TUTORIAL } from '../core/tutorial.ts';
import {
  addRecord,
  countClean,
  countSolved,
  dailyStreak,
  dropSave,
  flag,
  putSave,
  record,
  resetProgress,
  save,
  saveSettings,
  setFlag,
  settings,
  solved,
  type Theme,
} from '../meta/profile.ts';
import { haptic } from '../services/haptics.ts';
import { shareText } from '../services/share.ts';
import { sound } from '../services/sound.ts';
import { BoardView, drawThumb } from './boardView.ts';
import { h, icon } from './dom.ts';
import { fmtDate, fmtTime, t, type Key } from './i18n.ts';
import { applyTheme, INK_COUNT, palette, PALETTES, type Look } from './theme.ts';

type Route =
  | { name: 'home' }
  | { name: 'book'; book: BookId }
  | { name: 'game'; kind: 'book'; book: BookId; i: number }
  | { name: 'game'; kind: 'daily'; day: number }
  | { name: 'past' }
  | { name: 'settings' }
  | { name: 'howto'; step: number; then: 'home' | 'back' };

interface Screen {
  el: HTMLElement;
  /** Called when the screen goes away. */
  leave?: () => void;
  /** Called after the screen is in the document. */
  enter?: () => void;
  /** Redraw canvases after a theme change, without restarting anything. */
  repaint?: () => void;
}

const stack: Route[] = [];
let current: Screen | null = null;
let root: HTMLElement;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const today = () => dayNumber(new Date());

export function startApp(el: HTMLElement) {
  root = el;
  applyTheme();
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (settings.theme === 'system') rethemed();
  });
  // A day can roll over while the app sits in the background.
  let lastDay = today();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const d = today();
    if (d !== lastDay && stack[stack.length - 1]?.name === 'home') render('none');
    lastDay = d;
  });
  if (!flag('howto')) go({ name: 'howto', step: 0, then: 'home' }, 'none', true);
  else go({ name: 'home' }, 'none', true);
}

function rethemed() {
  applyTheme();
  // Boards and thumbnails are drawn on canvas; rebuild the current screen to repaint them.
  if (current?.repaint) current.repaint();
  else render('none');
}

function go(r: Route, dir: 'fwd' | 'back' | 'none' = 'fwd', replace = false) {
  if (replace) stack.pop();
  stack.push(r);
  render(dir);
}

function back() {
  if (stack.length > 1) {
    stack.pop();
    render('back');
  }
}

function render(dir: 'fwd' | 'back' | 'none') {
  const r = stack[stack.length - 1];
  const prev = current;
  prev?.leave?.();
  const next = build(r);
  current = next;
  next.el.classList.add('screen');
  if (dir !== 'none' && prev && !reducedMotion()) {
    next.el.classList.add(dir === 'fwd' ? 'from-right' : 'from-left');
    prev.el.classList.add(dir === 'fwd' ? 'to-left' : 'to-right');
    root.append(next.el);
    requestAnimationFrame(() => requestAnimationFrame(() => next.el.classList.remove('from-right', 'from-left')));
    setTimeout(() => prev.el.remove(), 320);
  } else {
    prev?.el.remove();
    root.append(next.el);
  }
  next.enter?.();
}

function build(r: Route): Screen {
  switch (r.name) {
    case 'home':
      return homeScreen();
    case 'book':
      return bookScreen(r.book);
    case 'game':
      return r.kind === 'daily' ? gameScreen(dailyPuzzle(r.day), r) : gameScreen(bookPuzzle(r.book, r.i), r);
    case 'past':
      return pastScreen();
    case 'settings':
      return settingsScreen();
    case 'howto':
      return howtoScreen(r.step, r.then);
  }
}

// ---- shared bits --------------------------------------------------------------

function header(title: string | Node, opts: { back?: boolean; right?: Node | null; flush?: boolean } = {}) {
  return h(
    'header',
    { class: 'bar' },
    opts.back
      ? h('button', { class: 'iconbtn', 'aria-label': t('back'), onclick: back }, icon('back'))
      : opts.flush
        ? null
        : h('span', { class: 'iconbtn ghost' }),
    h('div', { class: 'bar-title' }, title),
    opts.right ?? h('span', { class: 'iconbtn ghost' }),
  );
}

function inkFn(p: Puzzle) {
  const inks = inkIndex(p, INK_COUNT);
  const pal = palette();
  return (s: number) => pal.inks[inks[s]];
}

function thumb(p: Puzzle, size: number): HTMLCanvasElement {
  const c = h('canvas', { class: 'thumb', 'aria-hidden': 'true' });
  const sv = save(p.id);
  const owner = solved(p.id) ? p.solution : sv ? unpackOwners(sv.o, p.w * p.h, p.stars.length) : null;
  drawThumb(c, p, owner, inkFn(p), palette(), size);
  return c;
}

const DAY_LABEL: Key[] = ['book.fiendish', 'book.gentle', 'book.steady', 'book.steady', 'book.tricky', 'book.tricky', 'book.fiendish'];

function dayTitle(day: number) {
  return `${fmtDate(dateOf(day))} · ${t(DAY_LABEL[weekday(day)])}`;
}

let toastTimer = 0;
function toast(msg: string) {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), 2200);
}

function confirmBox(text: string, yes: string): Promise<boolean> {
  return new Promise((resolve) => {
    const close = (v: boolean) => {
      wrap.classList.remove('open');
      setTimeout(() => wrap.remove(), 200);
      resolve(v);
    };
    const wrap = h(
      'div',
      { class: 'modal', role: 'dialog', 'aria-modal': 'true', onclick: (e: Event) => e.target === wrap && close(false) },
      h(
        'div',
        { class: 'modal-card' },
        h('p', null, text),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn', onclick: () => close(false) }, t('cancel')),
          h('button', { class: 'btn danger', onclick: () => close(true) }, yes),
        ),
      ),
    );
    document.body.append(wrap);
    requestAnimationFrame(() => wrap.classList.add('open'));
  });
}

// ---- home ---------------------------------------------------------------------

function homeScreen(): Screen {
  const day = today();
  const p = dailyPuzzle(day);
  const rec = record(p.id);
  const sv = save(p.id);
  const streak = dailyStreak(day);
  const open = () => go({ name: 'game', kind: 'daily', day });

  const daily = h(
    'button',
    { class: 'today', onclick: open },
    h('div', { class: 'today-art' }, thumb(p, 104)),
    h(
      'div',
      { class: 'today-text' },
      h('div', { class: 'eyebrow' }, `${t('today')} · ${dailyNumber(day) >= 1 ? `#${dailyNumber(day)}` : ''}`),
      h('div', { class: 'today-date' }, fmtDate(dateOf(day), true)),
      h('div', { class: 'muted' }, `${t(DAY_LABEL[weekday(day)])} · ${p.w}×${p.h}`),
      h('div', { class: 'pill' + (rec ? ' done' : '') }, rec ? t('solvedIn', { t: fmtTime(rec.best) }) : sv ? t('resume') : t('play')),
      streak >= 2 ? h('div', { class: 'muted small' }, t('streak', { n: streak })) : null,
    ),
  );

  const books = h(
    'div',
    { class: 'list' },
    ...BOOK_IDS.map((b) => {
      const n = countSolved(`${b}-`);
      const total = bookSize(b);
      const first = bookPuzzle(b, 0);
      return h(
        'button',
        { class: 'row-item', onclick: () => go({ name: 'book', book: b }) },
        h(
          'div',
          { class: 'grow' },
          h('div', { class: 'item-title' }, t(`book.${b}` as Key)),
          h('div', { class: 'muted small' }, `${t(`book.${b}.sub` as Key)} · ${first.w}×${first.h}`),
          h('div', { class: 'meter', 'aria-hidden': 'true' }, h('span', { style: { width: `${(100 * n) / total}%` } })),
        ),
        h('div', { class: 'count' }, `${n}/${total}`),
        icon('chevron', 18),
      );
    }),
  );

  // A quiet tally under the books, once there is something to count.
  const total = countSolved('');
  const stats =
    total > 0
      ? h(
          'div',
          { class: 'stats' },
          ...[
            [total, t('solved')],
            [countClean(), t('noHints')],
            [streak, t('stat.run')],
          ].map(([n, label]) => h('div', { class: 'stat' }, h('b', null, String(n)), h('span', null, String(label)))),
        )
      : null;

  const hasPast = day > EPOCH;
  const el = h(
    'main',
    { class: 'home' },
    header(h('span', { class: 'wordmark' }, 'Halfturn'), {
      flush: true,
      right: h(
        'div',
        { class: 'bar-actions' },
        h('button', { class: 'iconbtn', 'aria-label': t('how.title'), onclick: () => go({ name: 'howto', step: 0, then: 'back' }) }, icon('help')),
        h('button', { class: 'iconbtn', 'aria-label': t('settings'), onclick: () => go({ name: 'settings' }) }, icon('gear')),
      ),
    }),
    h(
      'div',
      { class: 'scroll' },
      h('p', { class: 'tagline' }, t('tagline')),
      daily,
      h('h2', null, t('books')),
      books,
      hasPast
        ? h(
            'div',
            { class: 'list' },
            h(
              'button',
              { class: 'row-item', onclick: () => go({ name: 'past' }) },
              h('div', { class: 'grow item-title' }, t('pastDays')),
              icon('chevron', 18),
            ),
          )
        : null,
      stats,
    ),
  );
  return { el };
}

// ---- a book ---------------------------------------------------------------------

function bookScreen(book: BookId): Screen {
  const total = bookSize(book);
  let firstOpen = -1;
  const tiles: HTMLElement[] = [];
  for (let i = 0; i < total; i++) {
    const id = `${book}-${i + 1}`;
    const done = solved(id);
    const going = !done && !!save(id);
    if (!done && firstOpen < 0) firstOpen = i;
    tiles.push(
      h(
        'button',
        {
          class: 'tile' + (done ? ' done' : '') + (going ? ' going' : '') + (i === firstOpen ? ' next' : ''),
          'data-i': String(i),
          'aria-label': `${t(`book.${book}` as Key)} ${t('puzzleN', { n: i + 1 })}${done ? `, ${t('solved')}` : ''}`,
          onclick: () => go({ name: 'game', kind: 'book', book, i }),
        },
        h('span', { class: 'tile-n' }, String(i + 1)),
        h('span', { class: 'tile-art' }),
      ),
    );
  }
  const grid = h('div', { class: 'tiles' }, ...tiles);
  const scroller = h('div', { class: 'scroll' }, grid);
  const n = countSolved(`${book}-`);
  const el = h('main', null, header(t(`book.${book}` as Key), { back: true, right: h('span', { class: 'clock' }, `${n}/${total}`) }), scroller);

  // Thumbnails are drawn as they scroll into view.
  let io: IntersectionObserver | null = null;
  return {
    el,
    enter() {
      const fill = (tile: HTMLElement) => {
        const i = Number(tile.dataset.i);
        const art = tile.querySelector('.tile-art');
        if (art && !art.childElementCount) art.append(thumb(bookPuzzle(book, i), 44));
      };
      if ('IntersectionObserver' in window) {
        io = new IntersectionObserver(
          (entries) => {
            for (const e of entries) {
              if (e.isIntersecting) {
                fill(e.target as HTMLElement);
                io?.unobserve(e.target);
              }
            }
          },
          { root: scroller, rootMargin: '200px' },
        );
        tiles.forEach((tl) => io!.observe(tl));
      } else tiles.forEach(fill);
      if (firstOpen > 10) tiles[firstOpen].scrollIntoView({ block: 'center' });
    },
    leave() {
      io?.disconnect();
    },
  };
}

// ---- past days ----------------------------------------------------------------

function pastScreen(): Screen {
  const day = today();
  const rows: HTMLElement[] = [];
  for (let d = day - 1; d >= Math.max(EPOCH, day - 60); d--) {
    const p = dailyPuzzle(d);
    const rec = record(p.id);
    rows.push(
      h(
        'button',
        { class: 'row-item', onclick: () => go({ name: 'game', kind: 'daily', day: d }) },
        h('div', { class: 'row-art' }, thumb(p, 40)),
        h('div', { class: 'grow' }, h('div', { class: 'item-title' }, `#${dailyNumber(d)}`), h('div', { class: 'muted small' }, dayTitle(d))),
        h('div', { class: 'count' + (rec ? ' done' : '') }, rec ? fmtTime(rec.best) : save(p.id) ? '…' : ''),
        icon('chevron', 18),
      ),
    );
  }
  return { el: h('main', null, header(t('pastDays'), { back: true }), h('div', { class: 'scroll' }, h('div', { class: 'list' }, ...rows))) };
}

// ---- the game -------------------------------------------------------------------

function gameScreen(p: Puzzle, r: Extract<Route, { name: 'game' }>): Screen {
  const board = new Board(p);
  const sv = save(p.id);
  let spent = 0;
  let hints = 0;
  if (sv) {
    const o = unpackOwners(sv.o, board.n, p.stars.length);
    if (o && board.load(o)) {
      spent = sv.t;
      hints = sv.h;
    } else dropSave(p.id);
  }
  const inks = inkIndex(p, INK_COUNT);
  const solvedBefore = solved(p.id);

  const title =
    r.kind === 'daily'
      ? h('span', null, h('b', null, `#${dailyNumber(r.day)}`), ` · ${fmtDate(dateOf(r.day))}`)
      : h('span', null, h('b', null, t(`book.${r.book}` as Key)), ` · ${t('puzzleN', { n: r.i + 1 })}`);
  const clock = h('span', { class: 'clock' + (settings.timer ? '' : ' hidden'), 'aria-hidden': settings.timer ? undefined : 'true' }, fmtTime(spent));
  const canvas = h('canvas', { class: 'board', role: 'img', 'aria-label': `${p.w} by ${p.h} board with ${p.stars.length} stars` });
  const stage = h('div', { class: 'stage' }, canvas);
  const undoBtn = h('button', { class: 'tool', onclick: () => onUndo() }, icon('undo'), h('span', null, t('undo')));
  const hintBtn = h('button', { class: 'tool', onclick: () => onHint() }, icon('hint'), h('span', null, t('hint')));
  const restartBtn = h('button', { class: 'tool', onclick: () => onRestart() }, icon('restart'), h('span', null, t('restart')));
  const rulesBtn = h('button', { class: 'tool', onclick: () => !view.touching && rulesBox() }, icon('help'), h('span', null, t('rules')));
  const tools = h('footer', { class: 'tools' }, undoBtn, hintBtn, restartBtn, rulesBtn);
  const el = h('main', { class: 'game' }, header(title, { back: true, right: clock }), stage, tools);

  // Time only runs while the board is on screen and the app is in front.
  let since = performance.now();
  let running = true;
  let finished = false;
  const elapsed = () => spent + (running ? performance.now() - since : 0);
  const pause = () => {
    if (running) {
      spent += performance.now() - since;
      running = false;
    }
  };
  const resume = () => {
    if (!running && !finished) {
      since = performance.now();
      running = true;
    }
  };
  const tick = window.setInterval(() => {
    if (running) clock.textContent = fmtTime(elapsed());
  }, 500);

  const persist = () => {
    if (finished) return;
    // An untouched board needs no save, unless time has already gone into studying it.
    if (board.filled() === board.cores.flat().length && hints === 0 && elapsed() < 3000) dropSave(p.id);
    else putSave(p.id, { o: packOwners(board.owner), t: Math.round(elapsed()), h: hints, u: Date.now() });
  };

  const syncTools = () => {
    undoBtn.disabled = finished || !board.canUndo();
    restartBtn.disabled = finished || board.filled() === board.cores.flat().length;
    hintBtn.disabled = finished;
  };

  const view = new BoardView(canvas, board, palette(), inks, {
    select(star) {
      sound.select(star);
      haptic.select();
    },
    paint(star) {
      sound.paint(star);
      haptic.tick();
    },
    erase() {
      sound.erase();
      haptic.tick();
    },
    refuse(reason) {
      sound.nope();
      haptic.nope();
      toast(t(`refuse.${reason}` as Key));
    },
    changed() {
      after();
    },
  });

  function after() {
    syncTools();
    if (board.solved()) win();
    else persist();
  }

  function onUndo() {
    if (view.touching) return;
    sound.unlock();
    const ch = board.undo();
    view.show(ch);
    if (ch.length) haptic.tick();
    after();
  }

  function onHint() {
    if (view.touching) return;
    sound.unlock();
    const hn = board.hint();
    if (!hn) return;
    hints++;
    board.begin();
    if (hn.kind === 'wrong') view.show(board.erase(hn.cell));
    else {
      const res = board.paint(hn.cell, hn.star);
      if (res.ok) view.show(res.changes);
    }
    board.end();
    view.pulse(hn.cell);
    view.active = hn.star;
    view.request();
    haptic.select();
    after();
  }

  async function onRestart() {
    if (view.touching) return;
    if (!(await confirmBox(t('restartAsk'), t('restartYes'))) || finished || left) return;
    view.show(board.reset());
    after();
  }

  async function win() {
    if (finished) return;
    finished = true;
    pause();
    clearInterval(tick);
    clock.textContent = fmtTime(spent);
    syncTools();
    dropSave(p.id);
    const best = addRecord(p.id, Math.round(spent), hints);
    haptic.success();
    await view.playSolve((star) => {
      sound.land(star);
      haptic.land();
    }, reducedMotion());
    if (left) return;
    sound.chord();
    showWin(best);
  }

  function showWin(best: boolean) {
    const isDaily = r.kind === 'daily';
    const hintText = hints === 0 ? t('noHints') : hints === 1 ? t('oneHint') : t('hintsUsed', { n: hints });
    const actions: HTMLElement[] = [];
    if (isDaily) {
      actions.push(
        h(
          'button',
          {
            class: 'btn',
            onclick: () =>
              void shareText(
                t('share.text', {
                  n: `#${dailyNumber(r.day)}`,
                  date: fmtDate(dateOf(r.day)),
                  t: fmtTime(spent),
                  hints: hints === 0 ? '' : hints === 1 ? t('share.oneHint') : t('share.hints', { n: hints }),
                }),
              ),
          },
          icon('share', 18),
          t('share'),
        ),
        h('button', { class: 'btn primary', onclick: back }, t('done')),
      );
    } else {
      const nextI = r.i + 1;
      actions.push(h('button', { class: 'btn', onclick: back }, t('back')));
      if (nextI < bookSize(r.book)) {
        actions.push(h('button', { class: 'btn primary', onclick: () => go({ name: 'game', kind: 'book', book: r.book, i: nextI }, 'fwd', true) }, t('next')));
      }
    }
    const sheet = h(
      'div',
      { class: 'sheet', role: 'dialog', 'aria-label': t('solved') },
      h('div', { class: 'sheet-title' }, t('solved')),
      h('div', { class: 'sheet-line' }, fmtTime(spent), h('span', { class: 'dot' }, '·'), hintText),
      best && solvedBefore ? h('div', { class: 'badge' }, t('newBest')) : null,
      r.kind === 'book' && r.i + 1 >= bookSize(r.book) ? h('p', { class: 'muted' }, t('bookDone')) : null,
      h('div', { class: 'row' }, ...actions),
    );
    el.append(sheet);
    // Lift the board clear of the sheet, so the finished picture stays whole on small phones.
    const lift = sheet.offsetHeight + 20 - tools.offsetHeight;
    if (lift > 0) stage.style.marginBottom = `${lift}px`;
    requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('open')));
  }

  const fit = () => {
    const rect = stage.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) view.resize(rect.width, rect.height);
  };
  const ro = 'ResizeObserver' in window ? new ResizeObserver(fit) : null;
  const vis = () => {
    if (document.visibilityState === 'visible') resume();
    else {
      pause();
      persist();
    }
  };
  // iOS only lets audio start inside a touch.
  const unlock = () => sound.unlock();
  let left = false;

  return {
    el,
    enter() {
      fit();
      ro?.observe(stage);
      syncTools();
      document.addEventListener('visibilitychange', vis);
      el.addEventListener('pointerdown', unlock, { once: true });
      if (board.solved()) win();
    },
    repaint() {
      view.setPalette(palette());
    },
    leave() {
      left = true;
      pause();
      persist();
      clearInterval(tick);
      ro?.disconnect();
      view.destroy();
      document.removeEventListener('visibilitychange', vis);
    },
  };
}

// ---- settings -------------------------------------------------------------------

function toggle(label: string, get: () => boolean, set: (v: boolean) => void) {
  const input = h('input', { type: 'checkbox', role: 'switch' });
  input.checked = get();
  input.addEventListener('change', () => {
    set(input.checked);
    saveSettings();
    haptic.select();
  });
  return h('label', { class: 'row-item switch' }, h('span', { class: 'grow item-title' }, label), input, h('span', { class: 'knob', 'aria-hidden': 'true' }));
}

/** A tiny finished board in one look, for the appearance picker. */
function lookArt(th: Theme): HTMLElement {
  const p = TUTORIAL[2];
  const inks = inkIndex(p, INK_COUNT);
  const art = (lk: Look) => {
    const pal = PALETTES[lk];
    const c = h('canvas', { class: 'thumb' });
    drawThumb(c, p, p.solution, (s) => pal.inks[inks[s]], pal, 40);
    return h('span', { class: 'look-paper', 'data-look': lk }, c);
  };
  // Auto shows both halves of the day.
  return th === 'system'
    ? h('span', { class: 'look-art split', 'aria-hidden': 'true' }, art('light'), art('dark'))
    : h('span', { class: 'look-art', 'aria-hidden': 'true' }, art(th));
}

function settingsScreen(): Screen {
  const themes: Theme[] = ['system', 'light', 'dark', 'night'];
  const seg = h(
    'div',
    { class: 'looks', role: 'radiogroup', 'aria-label': t('set.theme') },
    ...themes.map((th) =>
      h(
        'button',
        {
          class: 'look' + (settings.theme === th ? ' on' : ''),
          role: 'radio',
          'aria-checked': settings.theme === th ? 'true' : 'false',
          onclick: () => {
            if (settings.theme === th) return;
            settings.theme = th;
            saveSettings();
            haptic.select();
            for (const b of seg.children) {
              const on = b === seg.children[themes.indexOf(th)];
              b.classList.toggle('on', on);
              b.setAttribute('aria-checked', on ? 'true' : 'false');
            }
            applyTheme();
          },
        },
        lookArt(th),
        h('span', { class: 'look-name' }, t(`theme.${th}` as Key)),
      ),
    ),
  );
  const el = h(
    'main',
    null,
    header(t('settings'), { back: true }),
    h(
      'div',
      { class: 'scroll' },
      h(
        'div',
        { class: 'list' },
        toggle(t('set.sound'), () => settings.sound, (v) => (settings.sound = v)),
        toggle(t('set.haptics'), () => settings.haptics, (v) => (settings.haptics = v)),
        toggle(t('set.timer'), () => settings.timer, (v) => (settings.timer = v)),
      ),
      h('h2', { class: 'section' }, t('set.theme')),
      seg,
      h(
        'div',
        { class: 'list' },
        h('button', { class: 'row-item', onclick: () => go({ name: 'howto', step: 0, then: 'back' }) }, h('span', { class: 'grow item-title' }, t('set.howto')), icon('chevron', 18)),
        h(
          'button',
          {
            class: 'row-item',
            onclick: async () => {
              if (await confirmBox(t('set.resetAsk'), t('set.resetYes'))) {
                resetProgress();
                toast('✓');
              }
            },
          },
          h('span', { class: 'grow item-title danger-text' }, t('set.reset')),
        ),
      ),
      h('p', { class: 'muted small center' }, t('set.privacy')),
      h('p', { class: 'muted small center' }, `Halfturn ${__APP_VERSION__}`),
    ),
  );
  return { el };
}

// ---- how to play ------------------------------------------------------------------

const RULES: Key[] = ['rule.1', 'rule.2', 'rule.3'];

function rulesList() {
  return h(
    'ol',
    { class: 'rules' },
    ...RULES.map((k, i) => h('li', null, h('span', { class: 'rule-n', 'aria-hidden': 'true' }, String(i + 1)), h('span', null, t(k)))),
  );
}

/** The rules in a card over whatever is on screen, with a way into the lesson. */
function rulesBox() {
  const close = () => {
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 200);
  };
  const wrap = h(
    'div',
    { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('rules'), onclick: (e: Event) => e.target === wrap && close() },
    h(
      'div',
      { class: 'modal-card rules-card' },
      h('div', { class: 'sheet-title small' }, t('rules')),
      rulesList(),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            class: 'btn',
            onclick: () => {
              close();
              go({ name: 'howto', step: 0, then: 'back' });
            },
          },
          t('how.again'),
        ),
        h('button', { class: 'btn primary', onclick: close }, t('gotIt')),
      ),
    ),
  );
  document.body.append(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
}

function howtoScreen(step: number, then: 'home' | 'back'): Screen {
  const p = TUTORIAL[step];
  const board = new Board(p);
  const n = step + 1;
  const finish = () => {
    setFlag('howto');
    if (then === 'home') go({ name: 'home' }, 'fwd', true);
    else {
      // Drop every how-to step from the stack and land back where the player came from.
      while (stack.length > 1 && stack[stack.length - 1].name === 'howto') stack.pop();
      render('back');
    }
  };
  const canvas = h('canvas', { class: 'board', role: 'img', 'aria-label': t(`how.${n}.title` as Key) });
  const stage = h('div', { class: 'stage small' }, canvas);
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, ...TUTORIAL.map((_, i) => h('span', { class: i === step ? 'on' : i < step ? 'past' : '' })));

  // The goal under the board, with how far along it is.
  const cores = board.cores.flat().length;
  const open = board.n - cores;
  const tip = h('span', { class: 'goal-text' }, t(`how.${n}.goal` as Key));
  const count = h('span', { class: 'goal-count' });
  const bar = h('span');
  const goal = h('div', { class: 'goal', 'aria-live': 'polite' }, h('div', { class: 'goal-row' }, tip, count), h('div', { class: 'meter' }, bar));
  const progress = () => {
    const f = board.filled() - cores;
    count.textContent = `${f}/${open}`;
    bar.style.width = `${(100 * f) / open}%`;
  };
  progress();

  const el = h(
    'main',
    { class: 'howto' },
    header(t('how.title'), { right: h('button', { class: 'link', onclick: finish }, t('how.skip')) }),
    h(
      'div',
      { class: 'lesson' },
      h('div', { class: 'eyebrow' }, t('how.step', { n, m: TUTORIAL.length })),
      h('h1', { class: 'lesson-title' }, t(`how.${n}.title` as Key)),
      h('p', { class: 'lesson-body' }, t(`how.${n}` as Key)),
    ),
    stage,
    goal,
    dots,
  );

  // A ghost finger shows the next move, and comes back whenever the player stops to think.
  let idle = 0;
  let tipTimer = 0;
  let painted = false;
  const demo = () => {
    if (left || board.solved()) return;
    const hn = board.hint();
    if (!hn || hn.kind !== 'fill') return view.setDemo(null);
    const from = board.nb[hn.cell].find((d) => board.owner[d] === hn.star) ?? -1;
    view.setDemo({ from, to: hn.cell, star: hn.star });
  };
  const quiet = (ms: number) => {
    view.setDemo(null);
    clearTimeout(idle);
    idle = window.setTimeout(demo, ms);
  };

  const view = new BoardView(canvas, board, palette(), inkIndex(p, INK_COUNT), {
    select(star) {
      sound.select(star);
      haptic.select();
    },
    paint(star) {
      sound.paint(star);
      haptic.tick();
      // The first paint is the moment the twin idea lands: say it out loud.
      if (!painted && step === 0) {
        painted = true;
        tip.textContent = t('how.twin');
        tip.classList.add('flash');
        clearTimeout(tipTimer);
        tipTimer = window.setTimeout(() => {
          tip.textContent = t(`how.${n}.goal` as Key);
          tip.classList.remove('flash');
        }, 3200);
      }
    },
    erase() {
      sound.erase();
    },
    refuse(reason) {
      sound.nope();
      haptic.nope();
      toast(t(`refuse.${reason}` as Key));
    },
    async changed() {
      progress();
      if (!board.solved()) return;
      clearTimeout(idle);
      view.setDemo(null);
      haptic.success();
      await view.playSolve((s) => sound.land(s), reducedMotion());
      if (left) return;
      sound.chord();
      if (step + 1 < TUTORIAL.length) go({ name: 'howto', step: step + 1, then }, 'fwd', true);
      else showEnd();
    },
  });

  function showEnd() {
    goal.classList.add('gone');
    const card = h(
      'div',
      { class: 'sheet howto-end', role: 'dialog', 'aria-label': t('how.done') },
      h('div', { class: 'sheet-title' }, t('how.done')),
      rulesList(),
      h('button', { class: 'btn primary wide', onclick: finish }, then === 'home' ? t('how.go') : t('done')),
    );
    el.append(card);
    const lift = card.offsetHeight + 20 - goal.offsetHeight - dots.offsetHeight;
    if (lift > 0) stage.style.marginBottom = `${lift}px`;
    requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('open')));
  }

  // On the first board, hold the star for the player so a drag just works.
  if (step === 0) view.active = 0;
  canvas.addEventListener('pointerdown', () => quiet(5000));
  const fit = () => {
    const rect = stage.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) view.resize(rect.width, rect.height);
  };
  const ro = 'ResizeObserver' in window ? new ResizeObserver(fit) : null;
  let left = false;
  return {
    el,
    enter() {
      fit();
      ro?.observe(stage);
      el.addEventListener('pointerdown', () => sound.unlock(), { once: true });
      idle = window.setTimeout(demo, step === 0 ? 600 : 900);
    },
    repaint() {
      view.setPalette(palette());
    },
    leave() {
      left = true;
      clearTimeout(idle);
      clearTimeout(tipTimer);
      ro?.disconnect();
      view.destroy();
    },
  };
}
