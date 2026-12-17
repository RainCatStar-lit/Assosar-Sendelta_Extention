// Isolated control regression. Only the styles and local highlight module run, with a synthetic DOM.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_ROOT || 'playwright');
const root = resolve(process.argv[2] || fileURLToPath(new URL('../extension/', import.meta.url)));
const html = await readFile(resolve(root, 'workspace.html'), 'utf8');
const names = [...html.matchAll(/<link[^>]+href="([a-z-]+\.css)"/g)].map(m => m[1]);
assert.equal(names.at(-1), 'controls.css', 'Control styles must load after component CSS');
const styles = await Promise.all(names.map(name => readFile(resolve(root, name), 'utf8')));

const controls = await readFile(resolve(root, 'controls.mjs'), 'utf8');

const fixture = `
<!doctype html><meta charset="utf-8"><body data-view="settings" style="--bg-scrim-color:transparent">
  <aside id="sidebar"><button id="find" data-icon="search">搜索<kbd>Ctrl K</kbd></button></aside>
  <div id="canvas"><div id="sheet">
    <header id="topbar"><div class="top-actions"><button id="privacy" class="round" aria-pressed="false">◎</button></div></header>
    <div id="content"><div class="view-settings"><section class="a-block">
      <div class="a-flex">
        <button class="chip" aria-pressed="false">浅色</button>
        <button class="chip" aria-pressed="true">深色</button>
      </div>
      <div class="sort-row"><button id="up" disabled>↑</button><button id="down">↓</button></div>
      <section class="notice-options">
        <label class="notice-row"><span>新作业</span><input class="notice-toggle" type="checkbox" role="switch"></label>
        <div class="notice-deadlines"><div class="notice-chips">
          <label><input type="checkbox" name="lead-hour"><span>1 小时</span></label>
          <label><input type="checkbox" name="lead-hour" checked><span>1 天</span></label>
        </div></div>
      </section>
    </section></div></div>
    <main id="shell-view-assignments" class="shell-view" data-view="assignments">
      <section class="card list-card"><div class="section-head">
        <input id="search" type="search" placeholder="搜索作业或科目">
        <div class="upload-actions"><button class="primary" id="prepare-submit">交这份作业</button>
          <button id="verify-submit">查询是否已交</button></div>
      </div></section>
    </main>
  </div></div>
  <dialog id="spotlight">
    <div class="spot-head"><input id="query" type="search" placeholder="搜索作业、课程、资料或功能">
      <button id="spot-close">取消</button></div>
    <div id="hits"></div>
  </dialog>
</body>`;
const dialogProbes = { dialog:'#spotlight', query:'#query', close:'#spot-close' };
const probes = {
  find: '#sidebar #find', round: '#topbar .round', chip: '.chip[aria-pressed=false]',
  selected: '.chip[aria-pressed=true]', disabled: '#up', enabled: '#down',
  search: '#shell-view-assignments #search', primary: '#prepare-submit', verify: '#verify-submit',
  hour: '.notice-chips input:not(:checked) + span', day: '.notice-chips input:checked + span',
  toggle: '.notice-toggle'
};
const translucent = ['find', 'round', 'chip', 'enabled', 'search', 'hour', 'verify'];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true,
  args: ['--disable-background-networking', '--no-first-run', '--disable-component-update', '--host-resolver-rules=MAP * ~NOTFOUND'] });
const requests = [];
let checks = 0;
try {
  for (const colorScheme of ['dark', 'light']) {
    const context = await browser.newContext({ colorScheme, serviceWorkers: 'block', offline: true, reducedMotion: 'reduce' });
    await context.route('**/*', route => { requests.push(route.request().resourceType()); return route.abort(); });
    const page = await context.newPage();
    page.setDefaultTimeout(3500);
    await page.setContent(fixture);
    for (const content of styles) await page.addStyleTag({ content });
    const state = (targets = probes) => page.evaluate(probes => {
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgba = color => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data];
      };
      return Object.fromEntries(Object.entries(probes).map(([name, sel]) => {
        const node = document.querySelector(sel), style = getComputedStyle(node);
        const box = node.getBoundingClientRect();
        const moving = [style, getComputedStyle(node, '::before'), getComputedStyle(node, '::after')].some(s =>
          (s.animationName !== 'none' && parseFloat(s.animationDuration) > 0) ||
          (s.transitionProperty !== 'none' && s.transitionDuration.split(',').some(d => parseFloat(d) > 0)));
        return [name, {
          bg: rgba(style.backgroundColor), moving, visible: box.width > 0 && box.height > 0,
          paint: [style.backgroundColor, style.backgroundImage, style.boxShadow, style.borderColor, style.color, style.opacity],
          knob: getComputedStyle(node, '::before').transform
        }];
      }));
    }, targets);

    // Verify that a changed wallpaper really alters pixels inside the controls.
    // Inspect just the inner area, away from borders and rounded corners.
    async function sample(wallpaper) {
      await page.evaluate(color => document.body.style.setProperty('--bg-image', 'linear-gradient('+color+','+color+')'), wallpaper);
      const png = await page.screenshot();
      return page.evaluate(async ({ png, probes, translucent }) => {
        const bytes = Uint8Array.from(atob(png), ch => ch.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type:'image/png' }));
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        ctx.drawImage(image, 0, 0);
        image.close();
        return Object.fromEntries(translucent.map(k => {
          const {x, y, width, height} = document.querySelector(probes[k]).getBoundingClientRect();
          const px = ctx.getImageData(x + width*.2, y + height*.25, width*.6, height*.5).data;
          const avg = [0,0,0];
          for (let i=0;i<px.length;i+=4) for (let j=0;j<3;j++) avg[j]+=px[i+j]*4/px.length;
          return [k, avg];
        }));
      }, {png:png.toString('base64'),probes,translucent});
    }

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 930 });
      for (const mode of ['plain', 'wallpaper', 'clear']) {
        const label = [colorScheme, width, mode].join(' ');
        await page.evaluate(mode => {
          document.body.classList.toggle('has-bg', mode !== 'plain');
          document.body.toggleAttribute('data-clear-cards', mode === 'clear');
          document.body.style.setProperty('--bg-image', 'linear-gradient(105deg,#213b7f,#935556)');
          document.body.classList.add('show-menu');
        }, mode);
        const find = page.locator('#find');
        await find.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        assert.ok(await find.evaluate(el => {
          const s = getComputedStyle(el);
          return el.matches(':focus-visible') && s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
        }), label + ' keyboard focus');
        await page.keyboard.press('Tab');
        assert.ok(await page.locator('#privacy').evaluate(el => el.matches(':focus-visible')), label + ' toolbar tab stop');
        await page.evaluate(() => document.body.classList.remove('show-menu'));
        await page.locator('.chip[aria-pressed=true]').focus();
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'down', label + ' disabled control skipped');
        await page.keyboard.press('Tab');
        const before = await state();
        for (const [k, item] of Object.entries(before)) {
          assert.ok(item.visible, label + ' visible ' + k);
          assert.ok(!item.moving, label + ' reduced motion ' + k);
        }
        for (const k of translucent) {
          const bg = before[k].bg;
          assert.ok(bg[3] < 255, label + ' ' + k + ' has opaque fill ' + bg);
        }
        for (const [a, b] of [['primary', 'verify'], ['disabled', 'enabled'], ['chip', 'selected'], ['hour', 'day']]) {
          assert.notDeepEqual(before[a].paint, before[b].paint, label + ' distinguish ' + a + ' and ' + b);
        }
        const toggle = page.locator('.notice-toggle');
        await toggle.press('Space');
        assert.ok(await toggle.isChecked(), label + ' switch on');
        const after = await state();
        assert.notDeepEqual(before.toggle.paint, after.toggle.paint, label + ' switch color');
        assert.notEqual(before.toggle.knob, after.toggle.knob, label + ' switch position');
        await toggle.press('Space');
        assert.equal(await toggle.isChecked(), false);
        await page.keyboard.press('Tab');
        await page.keyboard.press('Space');
        assert.ok(await page.locator('.notice-chips input').first().isChecked(), label + ' keyboard deadline select');
        await page.keyboard.press('Space');
        assert.equal(await page.locator('.notice-chips input').first().isChecked(), false);
        const overflow = await page.locator('#canvas').evaluate(el => el.scrollWidth - el.clientWidth);
        assert.ok(overflow <= 1, label + ' layout overflow ' + overflow);
        if (mode !== 'plain' && width === 1440) {
          await page.evaluate(() => document.activeElement.blur());
          const cool = await sample('#213b7f');
          const warm = await sample('#9b5830');
          for (const k of translucent) {
            const change = cool[k].reduce((sum, value, i) => sum + Math.abs(value-warm[k][i]), 0);
            assert.ok(change > 10, label + ' ' + k + ' should transmit the wallpaper, RGB delta ' + change);
          }
        }
        const dialog = page.locator('#spotlight');
        await dialog.evaluate(el => el.showModal());
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), label + ' search dialog overflow');
        for (const [k, item] of Object.entries(await state(dialogProbes))) {
          assert.ok(item.visible && item.bg[3] < 255, label + ' search dialog transparency ' + k);
        }
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state:'hidden' });
        checks++;
      }
    }
    // Exercise the actual pointer module, without loading the school app or browser storage.
    await page.setViewportSize({ width:1440, height:930 });
    await page.evaluate(async code => {
      const module = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(code));
      module.mountControls();
    }, controls);
    const find = page.locator('#find');
    const glintX = el => el.style.getPropertyValue('--glint-x');
    await find.hover();
    assert.equal(await find.evaluate(glintX), '', 'reduced motion disables highlights');
    await page.mouse.down();
    assert.equal(await find.evaluate(el => getComputedStyle(el).transform), 'none', 'reduced motion disables scale');
    await page.mouse.up();
    await page.emulateMedia({ reducedMotion:'no-preference' });
    await find.hover({ position:{ x:42, y:13 } });
    await page.waitForFunction(() => document.querySelector('#find').style.getPropertyValue('--glint-x'));
    const x = parseFloat(await find.evaluate(glintX));
    assert.ok(Math.abs(x - 42) <= 2, 'highlight tracks pointer ' + x);
    await page.mouse.down();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#find')).transform !== 'none');
    await page.mouse.up();
    await page.locator('#up').hover();
    assert.equal(await find.evaluate(glintX), '', 'leaving clears highlight');
    assert.equal(await page.locator('#up').evaluate(glintX), '', 'disabled button stays still');
    await find.hover();
    await page.waitForFunction(() => document.querySelector('#find').style.getPropertyValue('--glint-x'));
    await page.emulateMedia({ reducedMotion:'reduce' });
    await page.waitForFunction(() => !document.querySelector('#find').style.getPropertyValue('--glint-x'));
    await context.close();
  }
  assert.deepEqual(requests, []);
  console.log(JSON.stringify({ ok: true, browser: browser.version(), checks, requests }));
} finally {
  await browser.close();
}
