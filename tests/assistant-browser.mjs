import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const bundled = path.resolve(path.dirname(process.execPath), '..', 'node_modules', 'playwright');
const { chromium } = require(process.env.PLAYWRIGHT_ROOT || (process.platform === 'win32' ? bundled : 'playwright'));
const executablePath = process.env.CHROMIUM_PATH || (process.platform === 'win32'
  ? path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  : undefined);
const sources = new Map();
for (const file of ['assistant.mjs', 'assistant.css', 'ui.mjs', 'assignment.mjs', 'school.mjs',
  'workspace.css', 'reminder-options.mjs', 'reminder-options.css', 'reminders.mjs']) {
  sources.set('/' + file, await readFile(new URL('../extension/' + file, import.meta.url), 'utf8'));
}
const fixture = '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="workspace.css">'
  + '<link rel="stylesheet" href="assistant.css"><link rel="stylesheet" href="reminder-options.css">'
  + '<style>body{overflow:auto;padding:14px}.a-block{margin:0 0 16px}</style>'
  + '<div class="view-assistant"></div><div id="reminders" class="a-block"></div>';
const browser = await chromium.launch({ headless: true, executablePath, args: [
  '--disable-background-networking', '--disable-component-update', '--no-first-run',
  '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] });
const errors = [], unknown = [];
try {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1050, height: 880 } });
  context.setDefaultTimeout(4500);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === 'https://assistant-fixture.invalid') {
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fixture });
      if (sources.has(url.pathname)) return route.fulfill({ contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: sources.get(url.pathname) });
    }
    unknown.push(url.pathname);
    return route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('https://assistant-fixture.invalid/');
  await page.evaluate(async () => {
    const { mountAssistant } = await import('./assistant.mjs');
    const { mountReminderOptions } = await import('./reminder-options.mjs');
    const { normalizeNoticeOptions } = await import('./reminders.mjs');
    window.stats = { prompts: 0, permission: false, verify: 0, school: 0, posts: 0, options: normalizeNoticeOptions() };
    globalThis.chrome = {
      permissions: {
        request: async () => { stats.prompts++; return stats.permission; },
        remove: async () => { stats.permission = false; return true; }
      },
      runtime: { sendMessage: async ({ type, options }) => {
        if (type === 'reminders:configure') stats.options = normalizeNoticeOptions(options);
        return { options: stats.options };
      } }
    };
    // No external origin may be contacted, even by a mock. Simulate fetch here.
    window.fetch = async (url, init) => {
      if (url.startsWith('https://sendeltastudent.schoolis.cn/api/LearningTask/GetDetail?')) {
        stats.school++;
        return Response.json({ state: 0, data: {
          learningTaskName: 'Sample', content: '<p>完成阅读。</p><script>Forbidden<\/script><p>Upload a PDF. https://private.invalid/fixture</p>',
          teacherComment: 'Forbidden', learningTaskStudentDocuments: [{ name: 'Forbidden', url: 'https://private.invalid/' }]
        } });
      }
      if (url !== 'https://api.deepseek.com/chat/completions') throw Error('unexpected simulated endpoint');
      stats.posts++;
      stats.sent = JSON.parse(init.body);
      return Response.json({ choices: [{ message: { content: '<a href="https://private.invalid/">text</a>' } }] });
    };
    const ctx = {
      account: 'fixture', verify: async () => { stats.verify++; }, currentTask: { id: '2' },
      items: [
        { id: '1', name: 'Mock Assignment', endTime: '2099-01-01', learningTaskState: 2 },
        { id: '2', name: '测试课程'.repeat(22), endTime: '2099-01-02', learningTaskState: 2 }
      ]
    };
    window.cleanup = mountAssistant(document.querySelector('.view-assistant'), ctx);
    await mountReminderOptions(document.querySelector('#reminders'), ctx);
  });
  const button = name => page.getByRole('button', { name, exact: true });
  const editor = page.locator('textarea');
  const consent = page.locator('.study-cloud input[type="checkbox"]');
  const key = page.locator('.study-cloud input[type="password"]');
  const ask = button('发送给 DeepSeek');
  assert.equal(await page.getByLabel('要载入的作业').inputValue(), '2');
  assert.equal(await page.evaluate(() => stats.posts + stats.prompts + stats.school), 0);
  await button('载入要求').click();
  await page.waitForFunction(() => document.querySelector('textarea').value.includes('阅读'));
  assert.doesNotMatch(await editor.inputValue(), /Forbidden|private\.invalid/);
  assert.equal(await page.evaluate(() => stats.verify), 2);
  await button('提取要求').click();
  assert.match(await page.locator('.study-output').innerText(), /PDF/);
  await page.locator('details.study-cloud summary').click();
  await key.fill('mock-key-not-real');
  assert.equal(await ask.isEnabled(), false);
  await consent.check();
  await page.getByLabel('DeepSeek 任务').selectOption('en');
  assert.equal(await consent.isChecked(), false);
  await consent.check();
  await ask.click();
  assert.equal(await page.evaluate(() => stats.posts), 0);
  assert.equal(await consent.isChecked(), false);
  await page.evaluate(() => { stats.permission = true; });
  await consent.check();
  await ask.click();
  await page.waitForFunction(() => document.querySelector('.study-output').textContent.includes('<a'));
  assert.equal(await page.locator('.study-output a').count(), 0);
  assert.equal(await page.evaluate(() => stats.sent.messages[1].content), await editor.inputValue());
  assert.equal(await consent.isChecked(), false);
  assert.equal(await page.evaluate(() => stats.posts), 1);
  await page.locator('.notice-toggle[name="quiet"]').check();
  assert.equal(await page.evaluate(() => stats.options.quiet), true);
  await page.locator('.notice-toggle[name="digest"]').check();
  await page.locator('.notice-chips input[value="3"]').check();
  assert.deepEqual(await page.evaluate(() => stats.options.hours), [3, 24]);
  for (const width of [1200, 900, 600, 390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 0, width + 'px horizontal overflow ' + overflow);
  }
  await page.evaluate(() => window.cleanup());
  assert.equal(await key.inputValue(), '');
  assert.equal(await editor.inputValue(), '');
  assert.deepEqual(errors, []);
  assert.deepEqual(unknown, []);
  console.log(JSON.stringify({ ok: true, fixtureOnly: true, widths: 5, errors, unknown }));
} finally {
  await browser.close();
}
