import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { EXTENSION_FILES } from '../scripts/build-beta.mjs';

// Isolated takeover-shell check: fixture school page + real extension modules,
// fully intercepted requests, mocked chrome runtime URL mapping. No real school
// traffic or installed extension is used.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_ROOT || 'playwright');
const executablePath = process.env.CHROMIUM_PATH || undefined;
const root = fileURLToPath(new URL('../', import.meta.url));
const localOrigin = 'https://workspace-fixture.invalid';
const schoolOrigin = 'https://sendeltastudent.schoolis.cn';
const types = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };
const files = EXTENSION_FILES.filter(name => types[path.extname(name)]);
const sources = new Map(await Promise.all(files.map(async name => [name, await readFile(path.join(root, 'extension', name))])));
const panelCode = await readFile(path.join(root, 'extension/school-panel.js'), 'utf8');
const browser = await chromium.launch({ headless: true, executablePath, args: ['--disable-background-networking', '--disable-component-update', '--no-first-run', '--host-resolver-rules=MAP * ~NOTFOUND'] });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    globalThis.chrome = {
      runtime: { id: 'fixturetestid', getURL: name => `https://workspace-fixture.invalid/${name}`, async sendMessage() { return {}; } },
      permissions: { async request() { return false; } },
      downloads: { onChanged: { addListener() {} } }
    };
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === localOrigin && sources.has(url.pathname.slice(1))) {
      const name = url.pathname.slice(1);
      return route.fulfill({ contentType: types[path.extname(name)], body: sources.get(name) });
    }
    if (url.origin === schoolOrigin && (url.pathname === '/Home' || url.pathname.startsWith('/newstu/'))) {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><title>fixture school page</title><h1 id="school-original">fixture school page</h1>' });
    }
    return route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${schoolOrigin}/Home#!/task/list`, { waitUntil: 'load' });
  await page.addScriptTag({ content: panelCode });
  await page.waitForFunction(() => document.documentElement.lastElementChild?.getAttribute('data-takeover') === 'true');
  assert.equal(await page.evaluate(() => document.body.inert), true, 'school page becomes inert');
  let frame;
  for (let attempt = 0; attempt < 40 && !frame; attempt++) {
    frame = page.frames().find(item => item.url().includes('workspace.html'));
    if (!frame) await page.waitForTimeout(100);
  }
  assert.ok(frame, 'takeover iframe loads workspace');
  assert.match(frame.url(), /workspace\.html#takeover$/);
  await frame.waitForSelector('body[data-view="home"] #page-heading');
  await frame.click('[data-module="assignments"]');
  await frame.waitForSelector('#shell-view-assignments:not([hidden])');
  assert.equal(await frame.evaluate(() => document.body.classList.contains('takeover')), true);
  assert.equal(await frame.evaluate(() => document.getElementById('shell-nav').children.length > 0), true);
  assert.equal(await frame.evaluate(() => document.getElementById('panel-close').hidden), false);
  // A second non-takeover route keeps the original page visible and injectable.
  await page.goto(`${schoolOrigin}/Home#/not-a-takeover-route`, { waitUntil: 'load' });
  await page.addScriptTag({ content: panelCode });
  assert.equal(await page.evaluate(() => document.body.inert), false);
  assert.equal(await page.evaluate(() => document.documentElement.lastElementChild?.getAttribute('data-takeover')), null);
  assert.equal(errors.length, 0, `page errors: ${errors.join(' | ')}`);
  console.log(JSON.stringify({ ok: true, checks: 8, takeoverFrame: 'workspace.html#takeover', pageErrors: errors.length }, null, 2));
} finally {
  await browser.close();
}
