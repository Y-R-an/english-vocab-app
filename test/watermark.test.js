import test from 'node:test';
import assert from 'node:assert/strict';
import { watermarkSettings } from '../public/watermark.js';

test('首次使用、无效设置都不会自动开启水印', () => {
  for (const value of [undefined, null, {}, { mode: 'unknown' }]) {
    assert.equal(watermarkSettings(value).mode, 'off');
  }
});

test('切换水印时保留自定义文字和本地图片，拒绝远程地址', () => {
  const image = 'data:image/png;base64,AA==';
  for (const mode of ['off','folio','text','image']) {
    const settings = {mode, image, text:'英语 · 复习', opacity:18};
    assert.deepEqual(watermarkSettings(settings), settings);
  }
  assert.equal(watermarkSettings({image:'https://example.com/wm.png'}).image, '');
});

test('水印浓度和文本长度与设置面板保持一致', () => {
  assert.equal(watermarkSettings({opacity:0}).opacity, 5);
  assert.equal(watermarkSettings({opacity:90}).opacity, 35);
  assert.equal(watermarkSettings({opacity:NaN}).opacity, 13);
  assert.equal(watermarkSettings({text:'字'.repeat(48)}).text.length, 36);
});
