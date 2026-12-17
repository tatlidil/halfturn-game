import { test } from 'node:test';
import assert from 'node:assert/strict';

// Store writes through to localStorage on web. Node's own one needs a file, so swap in a plain map
// before the store module is loaded. `blocked` makes every call throw, like Safari private mode.
const mem = new Map<string, string>();
let blocked = false;
let writes = 0;
const guard = () => {
  if (blocked) throw new Error('blocked');
};
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => (guard(), mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => (guard(), writes++, void mem.set(k, String(v))),
    removeItem: (k: string) => (guard(), void mem.delete(k)),
  },
});

const { Store } = await import('../src/services/storage.ts');
const P = await import('../src/meta/profile.ts');
const { BOOK_IDS, bookSize } = await import('../src/core/catalog.ts');

/** A fresh app start with exactly these raw strings in storage. */
async function boot(raw: Record<string, string> = {}) {
  blocked = false;
  for (const k of P.STORE_KEYS) Store.remove(k);
  mem.clear();
  for (const [k, v] of Object.entries(raw)) mem.set(k, v);
  await Store.init(P.STORE_KEYS);
  P.loadProfile();
}

/** Restart the app on whatever is in storage now. */
const reboot = () => boot(Object.fromEntries(mem));

const rec = (best: unknown, hints: unknown = 0, at: unknown = 1) => ({ best, hints, at });
const sv = (o: unknown, t: unknown = 1, h: unknown = 0, u: unknown = 1) => ({ o, t, h, u });

test('loadProfile survives any garbage in the store', async () => {
  const junk = ['', '{', 'not json', 'null', 'true', '42', '"str"', '[]', '[1,2]', '{}', 'undefined', 'NaN', '1e999', '"' + 'x'.repeat(200000) + '"'];
  for (const a of junk) {
    for (const k of P.STORE_KEYS) {
      await boot({ [k]: a });
      assert.equal(P.countSolved(''), 0, `${k}=${a.slice(0, 20)}`);
      assert.equal(P.save('gentle-1'), undefined);
      assert.equal(P.flag('howto'), false);
    }
  }
  // Everything wrong at once.
  await boot({ 'ht.settings': '[true]', 'ht.records': '"x"', 'ht.saves': '7', 'ht.flags': '{"howto":true}' });
  assert.equal(P.countSolved(''), 0);
  assert.equal(P.flag('howto'), false);
});

test('records only load for real puzzles with sane numbers', async () => {
  const good = rec(61000, 2, 1_700_000_000_000);
  const records: Record<string, unknown> = {
    'gentle-1': good,
    'fiendish-150': good,
    d20766: good,
    // Unknown or out-of-range ids.
    'gentle-0': good,
    'gentle-151': good,
    'fiendish-9999': good,
    'nope-1': good,
    'Gentle-1': good,
    'gentle-1 ': good,
    'constructor-1': good,
    'toString': good,
    d: good,
    d1234567: good,
    'd-5': good,
    ['x'.repeat(100000)]: good,
    // Bad shapes and numbers.
    'gentle-2': rec(-1),
    'gentle-3': rec('61000'),
    'gentle-4': rec(null),
    'gentle-5': rec(1, -1),
    'gentle-6': rec(1, 0, true),
    'gentle-7': rec(1e300),
    'gentle-8': [61000, 0, 1],
    'gentle-9': null,
    'gentle-10': 'fast',
    'gentle-11': { best: 1, hints: 0 },
  };
  // JSON has no NaN or Infinity, but 1e999 parses to Infinity.
  const raw = JSON.stringify(records).replace('{', '{"gentle-12":{"best":1e999,"hints":0,"at":1},"gentle-13":{"best":1,"hints":-1e999,"at":1},');
  await boot({ 'ht.records': raw });
  assert.equal(P.countSolved(''), 3);
  for (const id of ['gentle-1', 'fiendish-150', 'd20766']) assert.deepEqual(P.record(id), good, id);
  for (let i = 2; i <= 13; i++) assert.equal(P.solved(`gentle-${i}`), false, `gentle-${i}`);
});

test('prototype keys in the store pollute nothing', async () => {
  const evil = '{"__proto__":{"polluted":1,"theme":"dark","best":1,"hints":0,"at":1,"o":"","t":1,"h":0,"u":1},"constructor":{"prototype":{"polluted":1}}}';
  P.settings.theme = 'light';
  await boot({ 'ht.settings': evil, 'ht.records': evil, 'ht.saves': evil, 'ht.flags': '["__proto__","constructor"]' });
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(P.settings.theme, 'light', 'a theme hidden in __proto__ must not be picked up');
  assert.equal(P.countSolved(''), 0);
  assert.equal(P.save('__proto__'), undefined);
  assert.equal(P.flag('__proto__'), true, 'flags are plain strings in a Set, harmless');
  assert.equal(P.flag('toString'), false);
});

test('saves load only with a sane shape', async () => {
  await boot({
    'ht.saves': JSON.stringify({
      'gentle-1': sv('01-2', 5000, 1, 99),
      'gentle-2': sv('-'.repeat(256)),
      'gentle-3': sv('-'.repeat(257)),
      'gentle-4': sv(42),
      'gentle-5': sv(['0']),
      'gentle-6': sv('0', -1),
      'gentle-7': sv('0', 1, 'x'),
      'gentle-8': sv('0', 1, 0, null),
      'gentle-151': sv('0'),
      'nope-1': sv('0'),
    }),
  });
  assert.deepEqual(P.save('gentle-1'), { o: '01-2', t: 5000, h: 1, u: 99 });
  assert.ok(P.save('gentle-2'));
  for (const id of ['gentle-3', 'gentle-4', 'gentle-5', 'gentle-6', 'gentle-7', 'gentle-8', 'gentle-151', 'nope-1']) {
    assert.equal(P.save(id), undefined, id);
  }
});

test('flags keep only short strings', async () => {
  await boot({ 'ht.flags': JSON.stringify(['howto', 1, null, {}, ['x'], 'x'.repeat(40), 'y'.repeat(39), 'howto']) });
  assert.ok(P.flag('howto'));
  assert.ok(P.flag('y'.repeat(39)));
  assert.ok(!P.flag('x'.repeat(40)));
  P.setFlag('seen');
  await reboot();
  assert.ok(P.flag('seen') && P.flag('howto'));
  assert.deepEqual(JSON.parse(mem.get('ht.flags')!).filter((f: string) => f === 'howto'), ['howto'], 'no duplicates');
});

test('blocked storage still gives a working game', async () => {
  await boot({ 'ht.records': JSON.stringify({ 'gentle-1': rec(1) }) });
  for (const k of P.STORE_KEYS) Store.remove(k);
  blocked = true;
  await Store.init(P.STORE_KEYS);
  P.loadProfile();
  assert.equal(P.countSolved(''), 0);
  assert.equal(P.addRecord('gentle-1', 5000, 0, 1), true, 'writes fail quietly');
  assert.ok(P.solved('gentle-1'), 'and the session keeps its progress in memory');
  blocked = false;
});

test('addRecord keeps the best time, the fewest hints and the first date', async () => {
  await boot();
  assert.equal(P.addRecord('gentle-1', 60000, 3, 1000), true);
  assert.deepEqual(P.record('gentle-1'), { best: 60000, hints: 3, at: 1000 });
  // Slower but with fewer hints: not a new best, hints still improve.
  assert.equal(P.addRecord('gentle-1', 90000, 1, 2000), false);
  assert.deepEqual(P.record('gentle-1'), { best: 60000, hints: 1, at: 1000 });
  // Faster with more hints: new best, hints stay at the fewest.
  assert.equal(P.addRecord('gentle-1', 30000, 5, 3000), true);
  assert.deepEqual(P.record('gentle-1'), { best: 30000, hints: 1, at: 1000 });
  // A tie is not a new best.
  assert.equal(P.addRecord('gentle-1', 30000, 0, 4000), false);
  assert.deepEqual(P.record('gentle-1'), { best: 30000, hints: 0, at: 1000 });
  // It survives a restart.
  await reboot();
  assert.deepEqual(P.record('gentle-1'), { best: 30000, hints: 0, at: 1000 });
});

test('putSave keeps at most 40 saves and drops the oldest', async () => {
  await boot();
  const ids = Array.from({ length: 45 }, (_, i) => `steady-${i + 1}`);
  for (let i = 0; i < 40; i++) P.putSave(ids[i], { o: '-', t: i, h: 0, u: 100 + i });
  for (let i = 0; i < 40; i++) assert.ok(P.save(ids[i]), ids[i]);
  P.putSave(ids[40], { o: '-', t: 0, h: 0, u: 1000 });
  assert.equal(P.save(ids[0]), undefined, 'the oldest goes');
  assert.ok(P.save(ids[40]));
  // Touching an existing save at the cap drops nothing, and moves it to the back of the line.
  P.putSave(ids[1], { o: '0', t: 9, h: 0, u: 2000 });
  assert.equal(Object.keys(JSON.parse(mem.get('ht.saves')!)).length, 40);
  P.putSave(ids[41], { o: '-', t: 0, h: 0, u: 3000 });
  assert.ok(P.save(ids[1]), 'a freshly touched save is kept');
  assert.equal(P.save(ids[2]), undefined, 'the next oldest goes instead');
  assert.equal(Object.keys(JSON.parse(mem.get('ht.saves')!)).length, 40);
  await reboot();
  assert.deepEqual(P.save(ids[1]), { o: '0', t: 9, h: 0, u: 2000 });
  assert.ok(P.save(ids[41]));
});

test(
  'putSave never drops the save it was just given',
  async () => {
    await boot();
    for (let i = 0; i < 40; i++) P.putSave(`tricky-${i + 1}`, { o: '-', t: 0, h: 0, u: 5000 + i });
    // The phone clock went back: the new save carries an older time than all the others.
    P.putSave('tricky-41', { o: '0', t: 1, h: 0, u: 10 });
    assert.ok(P.save('tricky-41'), 'progress on the puzzle being played is lost');
  },
);

test('dropSave removes one save and only writes when something changed', async () => {
  await boot();
  P.putSave('gentle-1', { o: '-', t: 1, h: 0, u: 1 });
  P.putSave('gentle-2', { o: '-', t: 1, h: 0, u: 2 });
  P.dropSave('gentle-1');
  assert.equal(P.save('gentle-1'), undefined);
  assert.ok(P.save('gentle-2'));
  const before = writes;
  P.dropSave('gentle-1');
  P.dropSave('nope-1');
  assert.equal(writes, before);
  await reboot();
  assert.equal(P.save('gentle-1'), undefined);
  assert.ok(P.save('gentle-2'));
});

test('dailyStreak counts days in a row, with today allowed to be open', async () => {
  await boot();
  assert.equal(P.dailyStreak(100), 0);
  for (const d of [100, 99, 98, 96]) P.addRecord(`d${d}`, 1000, 0, 1);
  assert.equal(P.dailyStreak(100), 3);
  assert.equal(P.dailyStreak(101), 3, 'today still open');
  assert.equal(P.dailyStreak(102), 0, 'a missed day breaks it');
  assert.equal(P.dailyStreak(99), 2);
  assert.equal(P.dailyStreak(97), 1, 'gap at 97, today open, yesterday solved');
  assert.equal(P.dailyStreak(96), 1);
  assert.equal(P.dailyStreak(95), 0);
  // Book solves do not count.
  P.addRecord('gentle-1', 1000, 0, 1);
  assert.equal(P.dailyStreak(100), 3);
});

test('countSolved counts by prefix', async () => {
  await boot();
  for (let i = 1; i <= 5; i++) P.addRecord(`gentle-${i}`, 1000, 0, 1);
  P.addRecord('steady-1', 1000, 0, 1);
  P.addRecord('d20766', 1000, 0, 1);
  P.addRecord('d20767', 1000, 0, 1);
  assert.equal(P.countSolved('gentle-'), 5);
  assert.equal(P.countSolved('steady-'), 1);
  assert.equal(P.countSolved('tricky-'), 0);
  assert.equal(P.countSolved('d'), 2);
  assert.equal(P.countSolved(''), 8);
});

test(
  'a tampered store cannot push a book count past the book size',
  async () => {
    const records: Record<string, unknown> = {};
    for (let i = 1; i <= 150; i++) for (let len = 1; len <= 4; len++) records[`gentle-${String(i).padStart(len, '0')}`] = rec(1);
    await boot({ 'ht.records': JSON.stringify(records) });
    for (const b of BOOK_IDS) assert.ok(P.countSolved(`${b}-`) <= bookSize(b), `${b}: ${P.countSolved(`${b}-`)}`);
  },
);

test('resetProgress clears records and saves but keeps settings and flags', async () => {
  await boot();
  P.settings.sound = false;
  P.saveSettings();
  P.setFlag('howto');
  P.addRecord('gentle-1', 1000, 0, 1);
  P.putSave('gentle-2', { o: '-', t: 1, h: 0, u: 1 });
  P.resetProgress();
  assert.equal(P.countSolved(''), 0);
  assert.equal(P.save('gentle-2'), undefined);
  assert.ok(!mem.has('ht.records') && !mem.has('ht.saves'));
  await reboot();
  assert.equal(P.countSolved(''), 0);
  assert.equal(P.save('gentle-2'), undefined);
  assert.equal(P.settings.sound, false);
  assert.ok(P.flag('howto'));
  P.settings.sound = true;
});

test('settings: switches must be booleans, theme must be a known value', async () => {
  // Booleans: anything else keeps what was there.
  P.settings.sound = true;
  P.settings.haptics = true;
  P.settings.timer = true;
  await boot({ 'ht.settings': JSON.stringify({ sound: 'false', haptics: 0, timer: null }) });
  assert.deepEqual([P.settings.sound, P.settings.haptics, P.settings.timer], [true, true, true]);
  await boot({ 'ht.settings': JSON.stringify({ sound: false, haptics: false, timer: false }) });
  assert.deepEqual([P.settings.sound, P.settings.haptics, P.settings.timer], [false, false, false]);
  P.settings.sound = P.settings.haptics = P.settings.timer = true;

  for (const th of ['system', 'light', 'dark', 'night']) {
    P.settings.theme = th === 'light' ? 'dark' : 'light';
    await boot({ 'ht.settings': JSON.stringify({ theme: th }) });
    // 'night' came in with a parallel change; if profile.ts lacks it, only this assertion fails.
    assert.equal(P.settings.theme, th, `theme ${th} should load`);
  }
  const bad: unknown[] = ['Night', 'DARK', ' dark', 'dark ', '', 'auto', 'sepia', '__proto__', 'toString', 'x'.repeat(100000), null, 1, true, ['dark'], { dark: 1 }];
  for (const th of bad) {
    P.settings.theme = 'light';
    await boot({ 'ht.settings': JSON.stringify({ theme: th }) });
    assert.equal(P.settings.theme, 'light', `theme ${JSON.stringify(th).slice(0, 20)} must be refused`);
  }
  // saveSettings round-trips.
  P.settings.theme = 'dark';
  P.settings.timer = false;
  P.saveSettings();
  P.settings.theme = 'system';
  P.settings.timer = true;
  await reboot();
  assert.equal(P.settings.theme, 'dark');
  assert.equal(P.settings.timer, false);
});
