import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wallpaperInk } from '../extension/wallpaper-tone.mjs';

const white = [255, 255, 255, 255];
const black = [0, 0, 0, 255];
const viewport = { width: 1600, height: 900 };
const full = { left: 0, right: 1600 };
const night = { dark: true };

function sample(pixel, aspect = 16 / 9) {
  const data = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i++) data.set(pixel(i % 64, Math.floor(i / 64)), i * 4);
  return { pixels: { width: 64, height: 64, data }, aspect };
}
const lightWall = sample(() => white);
const darkWall = sample(() => black);

test('only override the theme when the opposite ink has better contrast', () => {
  assert.equal(wallpaperInk(lightWall, viewport, full, night), 'dark');
  assert.equal(wallpaperInk(lightWall, viewport, full, {}), '');
  assert.equal(wallpaperInk(darkWall, viewport, full, {}), 'light');
  assert.equal(wallpaperInk(darkWall, viewport, full, night), '');
  assert.equal(wallpaperInk(sample(() => [0, 255, 0, 255]), viewport, full, night), 'dark');
  assert.equal(wallpaperInk(sample(() => [0, 0, 255, 255]), viewport, full, {}), 'light');
});

test('one wallpaper can require opposite choices in the rail and content', () => {
  const scene = sample(x => x < 10 ? white : black);
  const rail = { left: 0, right: 230 };
  const cards = { left: 290, right: 1540 };
  assert.equal(wallpaperInk(scene, viewport, rail, night), 'dark');
  assert.equal(wallpaperInk(scene, viewport, cards, night), '');
  assert.equal(wallpaperInk(scene, viewport, rail, {}), '');
  assert.equal(wallpaperInk(scene, viewport, cards, {}), 'light');
});

test('cover crops the horizontal or vertical edges around the center', () => {
  const panorama = sample(x => x >= 24 && x < 40 ? white : black, 8);
  const portrait = sample((x, y) => y >= 24 && y < 40 ? white : black, 0.4);
  assert.equal(wallpaperInk(panorama, viewport, full, night), 'dark');
  assert.equal(wallpaperInk(portrait, viewport, full, night), 'dark');
  assert.equal(wallpaperInk(panorama, { width: 1600, height: 200 }, full, night), '');
});

test('compose wall and card masks in order, keeping the card layer optional', () => {
  const dim = { ...night, wallMask: '0.35' };
  assert.equal(wallpaperInk(lightWall, viewport, full, dim), 'dark');
  assert.equal(wallpaperInk(lightWall, viewport, full, { ...dim, cardMask: '0.45' }), '');
  assert.equal(wallpaperInk(lightWall, viewport, full, { ...night, wallMask: 0.9 }), '');
  assert.equal(wallpaperInk(darkWall, viewport, full, { cardMask: 1 }), '');
  assert.equal(wallpaperInk(darkWall, viewport, full, { wallMask: 0.1, cardMask: 0.2 }), 'light');
});

test('transparent images reveal the skin and small highlights do not flip text', () => {
  const transparent = sample(() => [255, 255, 255, 0]);
  assert.equal(wallpaperInk(transparent, viewport, full, night), '');
  assert.equal(wallpaperInk(transparent, viewport, full, {}), '');
  assert.equal(wallpaperInk(sample(() => [255, 255, 255, 80]), viewport, full, night), '');
  assert.equal(wallpaperInk(sample(x => x < 5 ? white : black), viewport, full, night), '');
  const split = sample(x => x < 32 ? white : black);
  assert.equal(wallpaperInk(split, viewport, full, night), '');
  assert.equal(wallpaperInk(split, viewport, full, {}), '');
  assert.equal(wallpaperInk(lightWall, viewport, { left: 0, right: 0 }, night), '');
});
