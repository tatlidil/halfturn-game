import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allTables, language, setLanguage, t } from '../src/ui/i18n.ts';
import { registerLanguages } from '../src/ui/languages.ts';

registerLanguages();

test('every language covers every string and keeps its placeholders', () => {
  const tables = allTables();
  const en = tables.en as Record<string, string>;
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  assert.ok(Object.keys(tables).length >= 10);
  for (const [code, table] of Object.entries(tables)) {
    for (const key of Object.keys(en)) {
      const v = (table as Record<string, string>)[key];
      assert.ok(typeof v === 'string' && v.length > 0, `${code} is missing ${key}`);
      assert.equal(holes(v), holes(en[key]), `${code}.${key} placeholders`);
    }
    for (const key of Object.keys(table)) assert.ok(key in en, `${code} has stray key ${key}`);
  }
});

test('language picking follows the device list and falls back to English', () => {
  setLanguage(['tr-TR', 'en']);
  assert.equal(language(), 'tr');
  setLanguage(['xx', 'pt-BR']);
  assert.equal(language(), 'pt');
  setLanguage(['zh-Hant-TW', 'ja']);
  assert.equal(language(), 'ja');
  setLanguage(['zh-Hans-CN']);
  assert.equal(language(), 'zh');
  setLanguage(['constructor', '__proto__', 'toString']);
  assert.equal(language(), 'en');
  setLanguage(['xx-YY']);
  assert.equal(language(), 'en');
  assert.equal(t('solvedIn', { t: '1:02' }), 'Solved in 1:02');
});
