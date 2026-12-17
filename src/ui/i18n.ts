// Interface text. English is the source; other languages fall back to it key by key.

const en = {
  tagline: 'Every shape survives a half turn.',
  today: 'Today',
  daily: 'Daily',
  play: 'Play',
  resume: 'Continue',
  solvedIn: 'Solved in {t}',
  books: 'Books',
  pastDays: 'Past days',
  streak: '{n}-day run',
  'stat.run': 'Day run',
  'book.gentle': 'Gentle',
  'book.steady': 'Steady',
  'book.tricky': 'Tricky',
  'book.fiendish': 'Fiendish',
  'book.gentle.sub': 'Learn the feel of it',
  'book.steady.sub': 'Longer chains of reasoning',
  'book.tricky.sub': 'Wider shapes, fewer stars',
  'book.fiendish.sub': 'Big boards that fight back',
  back: 'Back',
  settings: 'Settings',
  undo: 'Undo',
  hint: 'Hint',
  restart: 'Restart',
  next: 'Next puzzle',
  share: 'Share',
  done: 'Done',
  solved: 'Solved',
  newBest: 'New best',
  hintsUsed: '{n} hints',
  oneHint: '1 hint',
  noHints: 'No hints',
  puzzleN: 'No. {n}',
  bookDone: 'You finished the book.',
  restartAsk: 'Clear the board?',
  restartYes: 'Clear',
  cancel: 'Cancel',
  'refuse.off': 'Its twin would fall off the board.',
  'refuse.taken': 'That tile, or its twin, sits under another star.',
  'refuse.nostar': 'Touch a star first, then paint.',
  'set.sound': 'Sound',
  'set.haptics': 'Haptics',
  'set.timer': 'Show timer',
  'set.theme': 'Appearance',
  'theme.system': 'Auto',
  'theme.light': 'Light',
  'theme.dark': 'Dark',
  'theme.night': 'Night',
  'set.howto': 'How to play',
  'set.reset': 'Erase all progress',
  'set.resetAsk': 'This erases every solve and saved board. It cannot be undone.',
  'set.resetYes': 'Erase',
  'set.privacy': 'No ads. No tracking. No account. Works offline.',
  'how.step': 'Step {n} of {m}',
  'how.1.title': 'Paint from the star',
  'how.1': 'Drag from the star to any tile. The tile on the other side of the star fills in too: that is its twin.',
  'how.1.goal': 'Fill every tile',
  'how.twin': 'See? Its twin filled in on the other side.',
  'how.2.title': 'One shape for each star',
  'how.2': 'Touch a star or its shape to pick it up, then drag. Tap a tile of the shape you hold to clear it.',
  'how.2.goal': 'Give every tile to a star',
  'how.3.title': 'Keep each shape in one piece',
  'how.3': 'A shape may not be split in two. When every shape fits, they all turn.',
  'how.3.goal': 'Solve the board',
  'how.done': 'You’ve got it',
  'how.again': 'Show me',
  'rules': 'Rules',
  'gotIt': 'Got it',
  'rule.1': 'Every star gets one shape, and every tile belongs to one star.',
  'rule.2': 'Each shape looks the same after half a turn around its star.',
  'rule.3': 'Shapes stay in one piece.',
  'how.skip': 'Skip',
  'how.go': 'Start playing',
  'how.title': 'How to play',
  'share.text': 'Halfturn {n} · {date}\nSolved in {t}{hints}',
  'share.hints': ' with {n} hints',
  'share.oneHint': ' with 1 hint',
};

export type Key = keyof typeof en;
type Table = Partial<Record<Key, string>>;

const tables: Record<string, Table> = { en };
let current: Table = en;
let lang = 'en';

export function register(code: string, t: Table) {
  tables[code] = t;
}

export function setLanguage(preferred: readonly string[]) {
  for (const p of preferred) {
    const code = p.toLowerCase();
    // Only Simplified Chinese is translated; Traditional readers get English.
    if (code.startsWith('zh') && /hant|-tw|-hk|-mo/.test(code)) continue;
    const base = code.split('-')[0];
    const hit = Object.hasOwn(tables, code) ? code : Object.hasOwn(tables, base) ? base : null;
    if (hit) {
      current = tables[hit];
      lang = hit;
      return;
    }
  }
  current = en;
  lang = 'en';
}

export const language = () => lang;

/** For tests: every table, by language code. */
export const allTables = () => tables;

export function t(key: Key, vars?: Record<string, string | number>): string {
  let s = current[key] ?? en[key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function fmtDate(d: Date, long = false): string {
  try {
    return d.toLocaleDateString(lang, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
  } catch {
    return d.toDateString();
  }
}
