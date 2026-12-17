// Real styles, synthetic wallpaper and an isolated browser. No application JS or user profile.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_ROOT || 'playwright');
const stylesheet = process.argv[2]
  ? resolve(process.argv[2], 'workspace.css')
  : new URL('../extension/workspace.css', import.meta.url);
const css = await readFile(stylesheet, 'utf8');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: ['--disable-background-networking', '--disable-component-update', '--no-first-run', '--host-resolver-rules=MAP * ~NOTFOUND']
});
const unexpected = [];
let checks = 0;

try {
  for (const colorScheme of ['dark', 'light']) {
    const context = await browser.newContext({ colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block', offline: true });
    await context.route('**/*', route => {
      unexpected.push(route.request().resourceType());
      return route.abort();
    });
    const page = await context.newPage();
    await page.setContent(`<!doctype html><meta charset="utf-8">
      <body style="--bg-image:repeating-linear-gradient(105deg,#111e46 0 8px,#ffeec6 8px 16px);--bg-scrim-color:transparent">
      <button id="scrim" hidden></button>
      <aside id="sidebar"><button id="brand">Assosar A</button>
        <nav id="shell-nav"><button class="nav-item">作业</button><button class="nav-item" aria-current="page">课表</button></nav>
      </aside>
      <div id="canvas"><div id="sheet"><header id="topbar"><h1 id="page-heading">今天</h1></header>
      <section class="a-block">学习提醒</section></div></div></body>`);
    await page.addStyleTag({ content: css });

    for (const width of [1900, 801, 800, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const drawer = width <= 800;
      for (const wallpaper of [false, true, false]) {
        const label = [colorScheme, width, wallpaper ? 'wallpaper' : 'plain'].join(' ');
        const state = await page.evaluate(({ wallpaper, drawer }) => {
          document.body.classList.toggle('has-bg', wallpaper);
          document.body.classList.toggle('show-menu', drawer);
          document.getElementById('scrim').hidden = !drawer;
          // Canvas accepts both rgb() and the color(srgb ... / alpha) from color-mix().
          const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
          function rgba(value) {
            c.clearRect(0, 0, 1, 1);
            c.fillStyle = value;
            c.fillRect(0, 0, 1, 1);
            return [...c.getImageData(0, 0, 1, 1).data];
          }
          function panel(selector) {
            const style = getComputedStyle(document.querySelector(selector));
            return { bg: rgba(style.backgroundColor), image: style.backgroundImage, blur: style.backdropFilter, opacity: style.opacity };
          }
          const nav = document.querySelector('.nav-item');
          const rect = nav.getBoundingClientRect();
          const card = panel('.a-block');
          document.body.setAttribute('data-clear-cards', '');
          const transparentCard = panel('.a-block');
          document.body.removeAttribute('data-clear-cards');
          return {
            bodyImage: getComputedStyle(document.body).backgroundImage,
            sidebar: panel('#sidebar'), sheet: panel('#sheet'), canvas: panel('#canvas'),
            card, transparentCard,
            ink: rgba(getComputedStyle(nav).color),
            hit: nav.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
          };
        }, { wallpaper, drawer });
        assert.equal(state.bodyImage !== 'none', wallpaper, label + ' fixture wallpaper');
        assert.ok(state.hit, label + ' nav is reachable');
        assert.equal(state.ink[3], 255, label + ' text opacity');
        assert.equal(state.sidebar.opacity, '1', label + ' sidebar content opacity');
        if (wallpaper) {
          assert.ok(state.card.bg[3] > 0 && state.card.bg[3] < 255, label + ' default glass tint');
          assert.equal(state.transparentCard.bg[3], 0, label + ' clear card');
          assert.equal(state.transparentCard.blur, 'none', label + ' clear card filter');
        } else {
          assert.equal(state.transparentCard.bg[3], 255, label + ' clear mode only applies over a wallpaper');
        }
        if (wallpaper && !drawer) {
          for (const key of ['sidebar', 'sheet', 'canvas']) {
            const rect = state[key];
            assert.equal(rect.bg[3], 0, label + ' ' + key + ' background alpha');
            assert.equal(rect.image, 'none', label + ' ' + key + ' extra background');
            assert.equal(rect.blur, 'none', label + ' ' + key + ' backdrop filter');
          }
        } else {
          const [r, g, b, alpha] = state.sidebar.bg;
          assert.ok(alpha > 0, label + ' sidebar needs a backing color');
          if (drawer) {
            const luminance = rgb => rgb.slice(0, 3).reduce((sum, ch, i) => {
              const x = ch / 255;
              return sum + [0.2126, 0.7152, 0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
            }, 0);
            for (const behind of [0, 255]) {
              const bg = luminance([r, g, b].map(ch => behind + (ch - behind) * alpha / 255));
              const fg = luminance(state.ink);
              assert.ok((Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05) >= 4.5, label + ' drawer text contrast');
            }
          }
        }
        checks++;
      }
    }
    await context.close();
  }
  assert.deepEqual(unexpected, []);
  console.log(JSON.stringify({ ok: true, browser: browser.version(), checks, unexpected }));
} finally {
  await browser.close();
}
