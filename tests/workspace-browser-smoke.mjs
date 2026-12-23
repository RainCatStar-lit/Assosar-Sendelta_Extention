import assert from 'node:assert/strict';
import { EXTENSION_FILES } from '../scripts/build-beta.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Run from any directory: node tests/workspace-browser-smoke.mjs
// No server, installed extension, school login, saved browser profile, or credentials.
// Actual workspace modules and real Chromium DOM / IndexedDB / Web Locks execute.
// Every page request is fulfilled from this source allowlist or synthetic API state;
// unknown requests are aborted. Never add route.continue() / route.fetch().
const require = createRequire(import.meta.url);
const playwrightRoot = process.env.PLAYWRIGHT_ROOT || 'playwright';
const { chromium } = require(playwrightRoot);
const playwrightVersion = require(path.join(playwrightRoot, 'package.json')).version;
const executablePath = process.env.CHROMIUM_PATH;
const root = fileURLToPath(new URL('../', import.meta.url));
const evidenceDir = path.join(root, 'evidence/assignment-a');
const localOrigin = 'https://workspace-fixture.invalid';
const schoolOrigin = 'https://sendeltastudent.schoolis.cn';
const allowedSources = EXTENSION_FILES.filter(name => /\.(mjs|css|html|svg)$/.test(name));
const sources = new Map(await Promise.all(allowedSources.map(async name => [name, await readFile(path.join(root, 'extension', name), 'utf8')])));
const report = {
  scope: 'Real Chromium executes unmodified workspace HTML/CSS/module graph with mocked chrome extension APIs and fully intercepted synthetic school APIs. No installed extension/background service worker, real login, real school traffic, real upload/Save/download, or notification delivery is tested.',
  generatedAt: new Date().toISOString(), node: process.version, playwright: playwrightVersion,
  sourceHashes: Object.fromEntries([...sources].map(([name, text]) => [name, createHash('sha256').update(text).digest('hex')])),
  isolation: { profile: 'Chromium launch temporary profile, discarded on close; never imports user data', serviceWorkers: 'blocked', unknownRequests: 'abort', externalDNS: 'MAP * ~NOTFOUND', realCredentials: 'not read / not supplied', realSchoolRequests: 0, networkPassthrough: false },
  scenarios: [], screenshots: [], errors: []
};
await mkdir(evidenceDir, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath, args: ['--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--no-first-run', '--host-resolver-rules=MAP * ~NOTFOUND'] });
report.chromium = browser.version();

const runTime = Date.now();
const due = hours => new Date(runTime + hours * 3600_000).toISOString();
const fixtureTasks = () => [
  { id: 101, name: '示例数据 · 匀变速直线运动练习与实验记录', subjectName: '物理', learningTaskState: 2, endTime: due(2.5) },
  { id: 102, name: '示例数据 · 函数与方程：长标题与英文ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789换行检查', subjectName: '数学', learningTaskState: 2, endTime: due(-1) },
  { id: 103, name: '示例数据 · 阅读与表达', subjectName: '英语', learningTaskState: 3, endTime: due(-8) },
  { id: 104, name: '示例数据 · 现代文阅读反馈', subjectName: '语文', learningTaskState: 4, endTime: due(-27) },
  { id: 105, name: '示例数据 · 反应速率批改中', subjectName: '化学', learningTaskState: 5, endTime: due(-54) },
  { id: 106, name: '示例数据 · 尚未发布任务', subjectName: '综合', learningTaskState: 1, endTime: '' }
];
async function scenario(name, viewport, colorScheme, run, { embedded = false, closed = false, frameWidth = viewport.width } = {}) {
  const result = { name, viewport, colorScheme, embedded, frameWidth, closed, checks: [], layouts: [], requests: [], aborted: [], runtimeMessages: [], mockSaves: [], mockUploads: 0, pageErrors: [], consoleErrors: [], status: 'running' };
  report.scenarios.push(result);
  const context = await browser.newContext({ viewport, colorScheme, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', serviceWorkers: 'block', reducedMotion: 'reduce', acceptDownloads: false });
  context.setDefaultTimeout(5200);
  const uploadGate = Promise.withResolvers();
  const tasks = fixtureTasks();
  const documents = new Map(), remarks = new Map();
  await context.addInitScript(() => {
    const messages = [], downloadCalls = [];
    globalThis.__fixture = { messages, downloadCalls };
    // Only workspace's chrome-dependent APIs are mocked, not DOM/storage/fetch.
    globalThis.chrome = {
      runtime: { async sendMessage(message) { messages.push(message); return { enabled: message.type === 'reminders:set' && message.enabled === true }; } },
      permissions: { async request() { return false; } },
      downloads: { onChanged: { addListener() {} }, async download(options) { downloadCalls.push(options); return downloadCalls.length; }, async search() { return [{ state: 'complete' }]; } }
    };
  });
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    const requestInfo = { origin: url.origin, path: url.pathname, method: request.method(), disposition: 'fulfilled' };
    result.requests.push(requestInfo);
    const cors = { 'Access-Control-Allow-Origin': localOrigin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
    const respond = data => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ state: 0, data }) });
    if (url.origin === localOrigin && url.pathname === '/fixture-host.html') {
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>示例数据 · 隔离嵌入测试</title><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}iframe{border:0;width:${frameWidth}px;max-width:100%;height:100%;display:block}</style><iframe title="示例数据 · 作业工作台" src="/workspace.html?embedded=1#panel"></iframe>` });
    }
    const filename = url.pathname.slice(1);
    if (url.origin === localOrigin && sources.has(filename) && request.method() === 'GET') {
      return route.fulfill({ contentType: filename.endsWith('.mjs') ? 'text/javascript' : filename.endsWith('.css') ? 'text/css' : filename.endsWith('.svg') ? 'image/svg+xml' : 'text/html', body: sources.get(filename) });
    }
    if (url.origin === schoolOrigin) {
      if (request.method() === 'OPTIONS' && url.pathname === '/api/LearningTask/Save') return route.fulfill({ status: 204, headers: cors });
      switch (url.pathname) {
        case '/api/MemberShip/GetCurrentStudentInfo': if (request.method() === 'GET') return respond({ studentInfoId: 'fixture_student_11' }); break;
        case '/api/School/GetSchoolSemesters': if (request.method() === 'GET') return respond([{ id: 1, name: '示例学期', isNow: true, startDate: '2020-01-01', endDate: '2099-12-31' }]); break;
        case '/api/LearningTask/GetList': if (request.method() === 'GET') return respond({ totalCount: tasks.length, list: tasks }); break;
        case '/api/LearningTask/GetDetail': {
          const item = tasks.find(item => String(item.id) === url.searchParams.get('learningTaskId'));
          if (request.method() === 'GET' && item) return respond({ ...item, learningTaskName: item.name, content: '<p>示例数据：完成练习并说明解题步骤。</p><p>仅在本地隔离浏览器中演示，不会交给学校。</p>', mode: 0, sourceType: 1, isSynchroToMobiled: 0, isFirstSubmissionClosed: closed, finishState: null, remark: remarks.get(item.id) || '', learningTaskDocuments: [{ name: '示例数据-题目说明.pdf', url: 'https://fixture-files.invalid/worksheet.pdf' }], learningTaskStudentDocuments: documents.get(item.id) || [], teacherCommentDocuments: [], ...(item.id === 104 ? { score: 0, totalScore: 100, comment: '示例反馈' } : {}) });
          break;
        }
        case '/api/LearningTask/UploadDocument':
          if (request.method() !== 'POST') break;
          result.mockUploads++;
          await uploadGate.promise;
          if (name === 'manual-upload-retry' && result.mockUploads === 1) {
            return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ state: 1 }) });
          }
          return respond({ url: 'https://fixture-files.invalid/mock-answer.txt' });
        case '/api/LearningTask/Save': {
          if (request.method() !== 'POST') break;
          const body = request.postDataJSON();
          assert.equal(body.learningTaskId, 101, 'Only explicit fixture task may be saved');
          assert.ok(body.remark.startsWith('示例数据'), 'Never Save an answer not owned by the synthetic fixture');
          result.mockSaves.push(body);
          const task = tasks.find(item => item.id === 101);
          task.learningTaskState = 3;
          remarks.set(101, body.remark);
          documents.set(101, body.learningTaskStudentDocuments.map((doc, index) => ({ ...doc, id: index + 1 })));
          return respond(true);
        }
      }
    }
    requestInfo.disposition = 'aborted';
    result.aborted.push({ origin: url.origin, path: url.pathname });
    return route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  page.on('pageerror', error => result.pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') result.consoleErrors.push(message.text()); });
  page.on('dialog', dialog => dialog.dismiss());
  const check = (label, actual, expected = true) => { assert.deepEqual(actual, expected, label); result.checks.push(label); };
  try {
    await page.goto(`${localOrigin}/${embedded ? 'fixture-host.html' : 'workspace.html#panel'}`, { waitUntil: 'load' });
    const view = embedded ? page.frameLocator('iframe') : page;
    const frame = embedded ? page.frames().find(frame => frame.url().includes('workspace.html')) : page.mainFrame();
    await view.locator('#refresh:not([disabled])').waitFor();
    await view.locator('.task-row').first().waitFor();
    check('Actual module synchronized synthetic task list', await view.locator('.task-row').count(), 6);
    check('Four cache statistics: total/pending/overdue/submitted', await frame.evaluate(() => ['total', 'pending', 'overdue', 'submitted'].map(key => document.getElementById(`stat-${key}`).textContent)), ['6', '2', '1', '3']);
    check('Initial detail empty state is present', await view.locator('#detail-empty').isVisible(), viewport.width > 720 && !embedded);
    const layout = async label => {
      const metrics = await frame.evaluate(() => {
        const width = document.documentElement.clientWidth;
        const outside = [...document.querySelectorAll('#shell-view-assignments *')].filter(el => {
          const r = el.getBoundingClientRect(), s = getComputedStyle(el);
          return r.width && r.height && s.display !== 'none' && s.visibility !== 'hidden' && (r.right > width + 1 || r.left < -1) && !el.matches('.skip-link,.sr-only');
        }).slice(0, 12).map(el => ({ tag: el.tagName, id: el.id, class: el.getAttribute('class'), left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right }));
        return { width, documentWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, outside };
      });
      result.layouts.push({ label, ...metrics });
      check(`${label}: no document horizontal overflow`, metrics.documentWidth <= metrics.width + 1);
      check(`${label}: no offscreen visible content`, metrics.outside, []);
    };
    const hit = async selector => {
      const locator = view.locator(selector);
      await locator.scrollIntoViewIfNeeded();
      check(`${selector}: center hit target is unobscured`, await locator.evaluate(el => {
        const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        const target = document.elementFromPoint(x, y);
        return !!target && (target === el || el.contains(target));
      }));
    };
    const screenshot = async filename => {
      await frame.evaluate(() => {
        if (!document.querySelector('#submit-review').hidden) return;
        document.querySelector('#canvas').scrollTop = 0;
        document.querySelector('#detail').scrollTop = 0;
      });
      const fullPath = path.join(evidenceDir, filename);
      await page.screenshot({ path: fullPath, fullPage: !embedded });
      report.screenshots.push(`evidence/assignment-a/${filename}`);
    };
    await layout('initial-list');
    await run({ page, view, frame, check, layout, hit, screenshot, result, context, uploadGate });
    result.runtimeMessages = await frame.evaluate(() => globalThis.__fixture.messages);
    check('No Chromium page errors', result.pageErrors, []);
    check('No unexpected intercepted requests', result.aborted, []);
    check('No real browser download invoked', await frame.evaluate(() => globalThis.__fixture.downloadCalls.length), 0);
    result.status = 'passed';
  } catch (error) {
    result.status = 'failed'; result.failure = error.stack || String(error); report.errors.push({ name, message: error.message });
  } finally { uploadGate.resolve(); await context.close(); }
}
async function filters({ view, frame, check, layout }) {
  await view.locator('#pending-only').check();
  check('Pending-only filter shows only two pending tasks', await view.locator('.task-row').count(), 2);
  check('Statistics remain based on cache, not filter', await view.locator('#stat-total').textContent(), '6');
  await view.locator('#search').fill('无匹配的示例关键词');
  check('Unmatched search gives empty state', await view.locator('#list').innerText(), '没有符合筛选条件的作业。');
  await view.locator('#search').fill('');
  await view.locator('#sort-mode').selectOption('deadline');
  check('Deadline sorting puts overdue pending task first', await view.locator('.task-row').first().getAttribute('data-task'), '102');
  await layout('pending-filter-and-deadline-sort');
  await view.locator('#pending-only').uncheck();
  await view.locator('#sort-mode').selectOption('subject');
}
async function openTask({ view, frame, check, layout, hit }) {
  const row = view.locator('.task-row[data-task="101"]');
  await row.focus();
  await row.press('Enter');
  await view.locator('#draft:not([disabled])').waitFor();
  await view.locator('#prepare-submit:not([disabled])').waitFor();
  check('Keyboard Enter selects actual task', await view.locator('#detail-title').textContent(), fixtureTasks()[0].name);
  check('Task selection focuses detail heading', await frame.evaluate(() => document.activeElement.id), 'detail-title');
  check('Detail empty state disappears after selecting task', await view.locator('#detail-empty').isVisible(), false);
  await hit('#draft');
  await layout('selected-detail');
}
async function reviewTask(ctx, { save = false, upload = false } = {}) {
  const { view, frame, check, layout, hit, result } = ctx;
  await view.locator('#draft').fill('示例数据：这是隔离 fixture 的模拟答案。只验证本地流程，不会向学校发送。');
  await view.locator('#draft-status').filter({ hasText: '草稿已保存在此浏览器，尚未提交到学校。' }).waitFor();
  if (upload) {
    await view.locator('#files').setInputFiles({ name: '示例数据-answer.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic fixture bytes only') });
    await view.locator('#queue-status').filter({ hasText: '已加入 1 个文件' }).waitFor();
    await view.locator('#prepare-submit:not([disabled])').waitFor();
    check('File selection stays local before prepare', result.mockUploads, 0);
  }
  await hit('#prepare-submit');
  await view.locator('#prepare-submit').click();
  if (upload) {
    await view.locator('#queue li[data-state="uploading"]').waitFor();
    check('Progress visible during synthetic upload', await view.locator('#queue-progress').isVisible());
    check('Uploader reports current filename count', /1\/1/.test(await view.locator('#prepare-submit').innerText()));
    check('No failure shown while the upload is in flight', !/未确认|失败/.test(await view.locator('#queue').innerText()));
    check('Cannot submit while upload is pending', await view.locator('#prepare-submit').isDisabled());
    check('No Save while upload is pending', result.mockSaves.length, 0);
    ctx.uploadGate.resolve();
  }
  await view.locator('#submit-review').waitFor();
  await view.locator('#submit-cancel:not([disabled])').waitFor();
  check('Prepare emits no fixture Save before consent', result.mockSaves.length, 0);
  check('Confirmation is disabled before consent', await view.locator('#submit-confirm').isDisabled());
  check('Preview shows exact visible answer', await view.locator('#submit-answer').textContent(), await view.locator('#draft').inputValue());
  check('Preview receives keyboard focus', await frame.evaluate(() => document.activeElement.id), 'review-title');
  if (upload) check('Prepare uploads fixture file once', result.mockUploads, 1);
  if (result.closed) check('Late submission warning remains visible', /首次提交已关闭.*学校可能拒绝/s.test(await view.locator('#submit-summary').textContent()));
  await layout('submission-review');
  await hit('#submit-consent');
  await view.locator('#submit-consent').focus();
  await view.locator('#submit-consent').press('Space');
  check('Keyboard Space consent enables confirmation', await view.locator('#submit-confirm').isEnabled());
  await hit('#submit-confirm');
  await hit('#submit-cancel');
  if (save) {
    await view.locator('#submit-confirm').click();
    await view.locator('#submit-status').filter({ hasText: '正式提交成功' }).waitFor();
    check('Explicit confirmation calls synthetic fixture Save once', result.mockSaves.length, 1);
    check('Verified work no longer accepts files', await view.locator('#files').isDisabled());
    check('Verified work displays the draft as read-only', await view.locator('#draft').evaluate(node => node.readOnly));
    check('Verified synthetic Save updates pending count', await view.locator('#stat-pending').textContent(), '1');
    await view.locator('#verify-submit').click();
    await view.locator('#submit-status').filter({ hasText: '核验成功' }).waitFor();
    check('Read-only verification never replays Save', result.mockSaves.length, 1);
  } else {
    await view.locator('#submit-cancel').click();
    check('Return-to-edit hides review', await view.locator('#submit-review').isVisible(), false);
    check('Return-to-edit resets consent', await view.locator('#submit-consent').isChecked(), false);
    check('Return-to-edit focuses prepare button', await frame.evaluate(() => document.activeElement.id), 'prepare-submit');
    check('Return-to-edit emits no Save', result.mockSaves.length, 0);
  }
}
try {
  await scenario('desktop-1440-light', { width: 1440, height: 1000 }, 'light', async ctx => {
    await ctx.page.keyboard.press('Tab');
    ctx.check('First keyboard Tab exposes skip-to-content link', await ctx.frame.evaluate(() => document.activeElement.classList.contains('skip-link')));
    await ctx.page.keyboard.press('Enter');
    ctx.check('Skip link focuses main heading', await ctx.frame.evaluate(() => document.activeElement.id), 'page-heading');
    await filters(ctx);
    await ctx.view.locator('#sort-mode').selectOption('agenda');
    await ctx.screenshot('desktop-1440-light-example-data.png');
    await openTask(ctx);
    await ctx.screenshot('desktop-1440-light-detail-example-data.png');
    await reviewTask(ctx, { save: true, upload: true });
    await ctx.layout('verified-fixture-save');
  });
  await scenario('desktop-pins-privacy-and-lock', { width: 1366, height: 768 }, 'light', async ctx => {
    const { view, check, context, result } = ctx;
    await view.locator('.task-row[data-task="104"]').click();
    await view.locator('#teacher-feedback').waitFor();
    check('Zero grade is displayed accurately', await view.locator('#task-grade').innerText(), '得分 0 / 100');
    check('Teacher feedback is visible', await view.locator('#teacher-comment').innerText(), '示例反馈');
    await view.locator('#privacy').click();
    check('Privacy hides grade and comment', await view.locator('#teacher-feedback').isVisible(), false);
    await view.locator('#privacy').click();
    await view.locator('.task-row[data-task="102"]').click();
    await view.locator('#prepare-submit:not([disabled])').waitFor();
    await view.locator('#task-pin').click();
    check('Pin moves item to the first group', await view.locator('.task-row').first().getAttribute('data-task'), '102');
    await view.locator('#task-done').click();
    check('User-only checkoff stays pending at school', await view.locator('#stat-pending').textContent(), '2');
    check('User-only marks cause no write', result.mockUploads + result.mockSaves.length, 0);
    await view.reload();
    await view.locator('.task-row[data-task="102"] .done-label').waitFor();
    check('Pin persists on reload', await view.locator('.task-row').first().getAttribute('data-task'), '102');
    const other = await context.newPage();
    await other.goto(localOrigin + '/workspace.html#panel');
    await other.locator('#retry-lock').waitFor();
    check('A second tab is blocked while the first is open', await other.locator('#draft').isDisabled());
    await view.goto('about:blank');
    await other.locator('#retry-lock').click();
    await other.locator('.task-row').first().waitFor();
    check('A second tab can retry without reload after the first closes', await other.locator('#retry-lock').isVisible(), false);
    await other.close();
    await view.goto(localOrigin + '/workspace.html#panel');
    await view.locator('#refresh:not([disabled])').waitFor();
  });
  await scenario('manual-upload-retry', { width: 1280, height: 800 }, 'light', async ctx => {
    const { view, result, check, uploadGate } = ctx;
    uploadGate.resolve();
    await openTask(ctx);
    await view.locator('#files').setInputFiles({ name: '示例数据-retry.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic file') });
    await view.locator('#queue-status').filter({ hasText: '已加入 1 个文件' }).waitFor();
    await view.locator('#prepare-submit').click();
    await view.locator('#queue li[data-state="failed"]').waitFor();
    await view.locator('#prepare-submit:not([disabled])').waitFor();
    check('Failure disclosure appears only on failure', /重试|重复/.test(await view.locator('#queue').innerText()));
    check('Failed file blocks review', await view.locator('#submit-review').isVisible(), false);
    await view.locator('#prepare-submit').click();
    await view.locator('#prepare-submit:not([disabled])').waitFor();
    check('Preparing again never uploads a failed file', result.mockUploads, 1);
    await view.locator('#queue [data-upload]').click();
    await view.locator('#queue li[data-state="done"]').waitFor();
    check('Single explicit manual retry uploads once', result.mockUploads, 2);
    await view.locator('#prepare-submit').click();
    await view.locator('#submit-review').waitFor();
    check('Ready file is reused in review', result.mockUploads, 2);
    check('No Save during retries and preflight', result.mockSaves.length, 0);
    await view.locator('#submit-cancel').click();
  });
  await scenario('mobile-390-light-review', { width: 390, height: 844 }, 'light', async ctx => {
    await filters(ctx);
    await openTask(ctx);
    await reviewTask(ctx);
    await ctx.view.locator('#prepare-submit').click();
    await ctx.view.locator('#submit-review').waitFor();
    await ctx.screenshot('mobile-390-light-review-example-data.png');
    await ctx.view.locator('#submit-cancel').click();
    await ctx.view.locator('#back-list').click();
    ctx.check('Mobile back returns focus to originating task row', await ctx.frame.evaluate(() => document.activeElement.dataset.task), '101');
    await ctx.layout('mobile-return-list');
  });
  await scenario('mobile-320-light-late', { width: 320, height: 740 }, 'light', async ctx => {
    await filters(ctx); await openTask(ctx); await reviewTask(ctx);
    await ctx.view.locator('#back-list').click();
    ctx.check('320px back restores row focus', await ctx.frame.evaluate(() => document.activeElement.dataset.task), '101');
    await ctx.layout('320-return-list');
  }, { closed: true });
  await scenario('embedded-580-light', { width: 580, height: 900 }, 'light', async ctx => {
    ctx.check('Embedded body is enabled in actual iframe #panel route', await ctx.frame.evaluate(() => document.body.classList.contains('embedded')));
    ctx.check('Embedded URL includes requested query flag', new URL(ctx.frame.url()).searchParams.get('embedded'), '1');
    await ctx.view.locator('#nav-show').click();
    ctx.check('Embedded close control visible in navigation', await ctx.view.locator('#panel-close').isVisible());
    await ctx.view.locator('#shell-nav [data-module="assignments"]').click();
    await filters(ctx);
    await ctx.screenshot('embedded-580-light-example-data.png');
    await openTask(ctx); await reviewTask(ctx);
    await ctx.view.locator('#back-list').click();
    ctx.check('Embedded back restores original row focus', await ctx.frame.evaluate(() => document.activeElement.dataset.task), '101');
    await ctx.frame.evaluate(() => { window.__received = []; window.parent.addEventListener('message', event => window.__received.push(event.data)); });
    await ctx.frame.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    // workspace uses the school origin as postMessage target. Our isolated host
    // intentionally has a different origin: no claim of school-side close handling.
    ctx.check('Embedded Escape handler executes without Save', ctx.result.mockSaves.length, 0);
  }, { embedded: true });
  await scenario('embedded-258-in-320-late', { width: 320, height: 740 }, 'light', async ctx => {
    ctx.check('Narrow iframe has actual 258px internal viewport', await ctx.frame.evaluate(() => document.documentElement.clientWidth), 258);
    ctx.check('Narrow iframe enters actual embedded mode', await ctx.frame.evaluate(() => document.body.classList.contains('embedded')));
    await filters(ctx); await openTask(ctx); await reviewTask(ctx);
    await ctx.view.locator('#back-list').click();
    ctx.check('258px back restores original task row focus', await ctx.frame.evaluate(() => document.activeElement.dataset.task), '101');
    await ctx.layout('258px-return-list');
  }, { embedded: true, closed: true, frameWidth: 258 });
  await scenario('desktop-1440-dark', { width: 1440, height: 1000 }, 'dark', async ctx => {
    ctx.check('Dark media query actually matches', await ctx.frame.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches));
    const palette = () => ctx.frame.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const dark = await palette();
    await ctx.page.emulateMedia({ colorScheme: 'light' });
    ctx.check('Dark design token changes from light palette', await palette() !== dark);
    await ctx.page.emulateMedia({ colorScheme: 'dark' });
    await openTask(ctx);
    await ctx.screenshot('desktop-1440-dark-detail-example-data.png');
    await ctx.layout('dark-detail');
  });
} finally {
  await browser.close();
  report.summary = { passed: report.scenarios.filter(item => item.status === 'passed').length, failed: report.scenarios.filter(item => item.status !== 'passed').length, checks: report.scenarios.reduce((sum, item) => sum + item.checks.length, 0), interceptedRequests: report.scenarios.reduce((sum, item) => sum + item.requests.length, 0), mockSaves: report.scenarios.reduce((sum, item) => sum + item.mockSaves.length, 0), mockUploads: report.scenarios.reduce((sum, item) => sum + item.mockUploads, 0) };
  await writeFile(path.join(evidenceDir, 'browser-smoke-report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ ...report.summary, report: 'evidence/assignment-a/browser-smoke-report.json', errors: report.errors }, null, 2));
if (report.summary.failed) process.exitCode = 1;
