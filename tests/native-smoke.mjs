import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

// Fixture-only content script test. Both origins are reserved .invalid names.
// The iframe is a mock of workspace messaging, not a signed extension.
const require = createRequire(import.meta.url);
const bundled = path.resolve(path.dirname(process.execPath), '..', 'node_modules', 'playwright');
const { chromium } = require(process.env.PLAYWRIGHT_ROOT || (process.platform === 'win32' ? bundled : 'playwright'));
const edge = process.env.CHROMIUM_PATH || (process.platform === 'win32'
  ? path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  : undefined);
const source = await readFile(new URL('../extension/school-panel.js', import.meta.url), 'utf8');
const school = 'https://school-fixture.invalid';
const workspace = 'https://workspace-fixture.invalid';
// Chromium won't give a simulated HTTPS iframe a chrome-extension:// origin.
// Substitute the origin constant only, preserving both source and origin checks.
const panel = source.replace('`chrome-extension://${chrome.runtime.id}`', JSON.stringify(workspace));
assert.notEqual(panel, source, 'update the mock origin mapping when the script changes');
const browser = await chromium.launch({
  headless: true, executablePath: edge,
  args: ['--disable-background-networking', '--disable-component-update', '--no-first-run',
    '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND']
});
const errors = [], unexpected = [], consoleErrors = [];
let requests = 0;
try {
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 1280, height: 820 } });
  context.setDefaultTimeout(5500);
  await context.addInitScript(() => {
    globalThis.chrome = { runtime: { id: 'fixture', getURL: name => 'https://workspace-fixture.invalid/' + name } };
    // Retain a handle only on our own synthetic page to exercise the manual rail button.
    const original = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      const root = original.call(this, options);
      if (options.mode === 'closed') window.panelRoot = root;
      return root;
    };
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    requests++;
    if (url.origin === school && (url.pathname === '/Home' || url.pathname.startsWith('/newstu/'))) {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><button id="original">Original</button></body></html>' });
    }
    if (url.origin === workspace && url.pathname === '/workspace.html') {
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body><button id="exit">Exit</button>
        <script>
          addEventListener('message', e => {
            if (e.origin !== '${school}' || e.source !== parent || e.data?.type !== 'assosar:view') return;
            document.body.dataset.view = e.data.view;
          });
          document.getElementById('exit').onclick = () => parent.postMessage('sendelta:close-panel', '${school}');
        </script></body></html>` });
    }
    unexpected.push(url.pathname);
    return route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', entry => { if (entry.type() === 'error') consoleErrors.push(entry.text()); });
  const inject = () => page.addScriptTag({ content: panel });
  async function visit(route) {
    await page.goto(school + route);
    await inject();
  }
  async function route(hash) {
    await page.evaluate(hash => { location.hash = hash; }, hash);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  }
  async function isNative() {
    assert.equal(await page.evaluate(() => document.body.inert || document.body.hasAttribute('aria-hidden')), false, page.url());
    assert.equal(await page.evaluate(() => window.panelRoot?.querySelector('iframe')?.hasAttribute('data-open') ?? false), false);
    await page.locator('#original').click({ trial: true });
  }
  async function expectView(view) {
    await page.waitForFunction(() => document.body.inert && document.body.getAttribute('aria-hidden') === 'true');
    const frame = page.frames().find(f => f.url() === workspace + '/workspace.html#takeover')
      || await page.waitForEvent('framenavigated', f => f.url() === workspace + '/workspace.html#takeover');
    await frame.waitForFunction(expected => document.body?.dataset.view === expected, view);
    await frame.waitForFunction(() => innerWidth === 1280 && innerHeight === 820);
    assert.deepEqual(await frame.evaluate(() => [innerWidth, innerHeight]), [1280, 820]);
    return frame;
  }

  await visit('/Home?assosarNative=1#!/schedule');
  await isNative();
  await route('!/realtime/list');
  await isNative();
  await page.reload();
  await inject();
  await isNative();
  await visit('/newstu/disk/share-with-me/all?assosarNative=1');
  await isNative();
  await visit('/newstu/assessment/list');
  await isNative();
  await visit('/Home#!/exam/list');
  await isNative();
  await route('!/schedule');
  const frame = await expectView('schedule');
  await route('!/realtime/list');
  assert.equal(await expectView('scores'), frame, 'one takeover frame must survive route changes');
  // A close event from the top-level page must not impersonate the workspace.
  await page.evaluate(() => window.postMessage('sendelta:close-panel', location.origin));
  await expectView('scores');
  await frame.locator('#exit').click();
  await page.waitForFunction(() => !document.body.inert);
  await isNative();
  await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
  await isNative();
  await page.evaluate(() => window.panelRoot.querySelector('button').click());
  await expectView('scores');
  await route('!/attendance');
  await expectView('attendance');
  await route('!/exam/list');
  await isNative();
  await visit('/newstu/disk/share-with-me/all');
  await expectView('cloud');
  await visit('/newstu/attendance/class');
  await expectView('attendance');
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(consoleErrors, []);
  console.log(JSON.stringify({ ok: true, fixtureOnly: true, browser: browser.version(), requests, errors, unexpected, consoleErrors }));
} finally {
  await browser.close();
}
