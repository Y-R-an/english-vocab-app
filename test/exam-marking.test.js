import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('考查页点击句中词只更新该句按钮，不整页重绘，避免 WebKit 滚动跳动', async () => {
  const js = await readFile(new URL('../public/exam.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /if \(s\) render\(\);/);
  assert.match(js, /const sent = unit\.closest\('\.sent-mark'\);/);
  assert.match(js, /sent\.querySelectorAll\('\.unit'\)\.forEach/);
  assert.match(js, /btn\.classList\.toggle\('on', on\);/);
  assert.match(js, /btn\.setAttribute\('aria-pressed', String\(on\)\);/);
  assert.match(js, /\$\('pick'\)\.textContent = Object\.values\(exam\.marks\)\.filter\(Boolean\)\.length \+ ' 处';/);
});
