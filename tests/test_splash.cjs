'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.resolve(__dirname, '../site', file), 'utf8');

test('首页直接显示训练项目，不加载波形开屏', () => {
  assert.doesNotMatch(read('index.html'), /splash-screen|splash-mark|splash\.(css|js)|选择训练|home-title/);
  assert.doesNotMatch(read('sw.js'), /splash\.(css|js)/);
  assert.match(read('index.html'), /id="home-screen" aria-label="训练项目"/);
});

test('首页图标使用本地抹茶 SVG 并支持离线加载', () => {
  assert.match(read('index.html'), /<img class="brand-mark" src="icons\/matcha\.svg"/);
  assert.match(read('icons/matcha.svg'), /<svg /);
  assert.match(read('sw.js'), /icons\/matcha\.svg/);
});
