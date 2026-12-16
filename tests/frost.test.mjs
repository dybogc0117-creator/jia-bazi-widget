import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frostStyle } from '../src/lib/frost.ts';

test('纯色壁纸不尝试加载空 URL，未收到壁纸时隐藏图层', () => {
  assert.equal(frostStyle(null, 0, 0), 'display:none');
  assert.equal(frostStyle({ image: null, bg: 'rgb(20,40,60)' }, 24, 24), 'background-color:rgb(20,40,60)');
});

test('两层菜单用同一张底图，按面板偏移和缩放分别对齐', () => {
  const f = { image: 'data:image/jpeg;base64,abc', bg: 'rgb(0,0,0)', x: -120, y: -80, w: 1440, h: 900, repeat: false };
  assert.match(frostStyle(f, 24, 24), /background-position:-104px -64px/);
  assert.match(frostStyle(f, 242, 24), /background-position:-322px -64px/);
  const scaled = frostStyle({ ...f, repeat: true }, 36, 36, 1.5);
  assert.match(scaled, /background-size:960px 600px/);
  assert.match(scaled, /background-repeat:repeat/);
});
