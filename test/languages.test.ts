import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LANGS, pickLang } from '../src/shared/langs.js';
import { renderMail } from '../src/server/mail.js';
import en from '../src/web/locales/en.js';

const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

for (const lang of LANGS) {
  test(`interface texts are complete (${lang})`, async () => {
    const dict: Record<string, string> = (await import(`../src/web/locales/${lang}.ts`)).default;
    assert.deepEqual(Object.keys(dict).sort(), Object.keys(en).sort());
    for (const [key, text] of Object.entries(en)) {
      assert.ok(dict[key].trim(), key);
      assert.deepEqual(placeholders(dict[key]), placeholders(text), key);
    }
    assert.match(readFileSync(new URL(`../src/web/flags/${lang}.svg`, import.meta.url), 'utf8'), /^<svg/);
  });
}

test('the browser list decides the language', () => {
  assert.equal(pickLang(['pt-PT', 'en']), 'pt');
  assert.equal(pickLang(['ja', 'FR-ca', 'de']), 'fr');
  assert.equal(pickLang(['ja']), 'en');
  assert.equal(pickLang([]), 'en');
  assert.equal(pickLang(['constructor']), 'en');
});

test('emails use the chosen language and fall back to English', () => {
  const mail = (lang: unknown) => renderMail('verify', lang, 'https://example.com/x', 'Ada');
  const subjects = LANGS.map((l) => mail(l).subject);
  assert.equal(new Set(subjects).size, LANGS.length);
  for (const l of LANGS) assert.match(mail(l).text, /Ada/);
  assert.equal(mail('xx').subject, mail('en').subject);
});
