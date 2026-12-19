// Offline academic-page exercise. No school session, browser profile or extension permissions.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require(process.env.PLAYWRIGHT_ROOT || 'playwright'); }
catch { playwright = require(path.resolve(path.dirname(process.execPath), '../node_modules/playwright')); }
const { chromium } = playwright;
const executablePath = process.env.CHROMIUM_PATH || (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : undefined);
const origin = 'https://assosar-academic.invalid';
const files = new Map();
for (const name of ['academic.css', 'academic.mjs', 'school.mjs']) {
  files.set('/' + name, await readFile(new URL('../extension/' + name, import.meta.url), 'utf8'));
}
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
:root { --bg:#eef3fa; --line:#16244316; --soft:#1624430a; --card:#ffffffda; --ink:#172033; --muted:#61718a;
  --blue:#0069ce; --green:#158048; --orange:#c87200; --red:#d53737; --shadow:0 4px 24px #15387606; }
body { margin:0; padding:16px; font:14px/1.5 system-ui,sans-serif; background:var(--bg); color:var(--ink); }
button, input { border:1px solid var(--line); font:inherit; color:inherit; border-radius:10px; padding:6px 10px; background:var(--card); }
</style><link rel="stylesheet" href="academic.css"><div id="view"></div></html>`;
const browser = await chromium.launch({ headless: true, executablePath,
  args: ['--disable-background-networking', '--no-first-run', '--disable-component-update', '--host-resolver-rules=MAP * ~NOTFOUND'] });
const errors = [];
try {
  for (const width of [1250, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 920 }, locale: 'zh-CN', timezoneId: 'UTC', serviceWorkers: 'block' });
    await context.route('**/*', route => {
      const { origin: urlOrigin, pathname } = new URL(route.request().url());
      if (urlOrigin === origin && pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
      if (urlOrigin === origin && files.has(pathname)) return route.fulfill({
        contentType: pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: files.get(pathname)
      });
      errors.push('Blocked unexpected browser request: ' + pathname);
      return route.abort('blockedbyclient');
    });
    const page = await context.newPage();
    page.setDefaultTimeout(4000);
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-12-16T01:10:00Z'));
    await page.goto(origin);
    await page.evaluate(async () => {
      const { mountAcademic, normalizeSchedule, clearAcademic } = await import('/academic.mjs');
      const semester = { id: 'mock', name: '秋季学期', begin: '2026-09-01', end: '2027-01-31' };
      const courses = normalizeSchedule([
        { name: '微积分', teacherList: ['任课教师'], playgroundName: '实验楼 203', beginTime: '2026-12-16 09:00', endTime: '2026-12-16 09:45', remark: '带计算器', rearrangementType: 2 },
        { name: '英语写作', beginTime: '2026-12-16 10:00', endTime: '2026-12-16 10:45', playgroundName: '文科楼 310' },
        { name: '美术', beginTime: '2026-12-14 10:00', endTime: '2026-12-14 10:45', playgroundName: '艺术楼 201' },
        { name: '物理', beginTime: '2026-12-17 09:00', endTime: '2026-12-17 09:45', playgroundName: '实验楼 110' },
        { name: '校园开放日', beginTime: '2026-12-18', endTime: '2026-12-18', isAllDay: true }
      ]);
      globalThis.fetch = async (url, options) => {
        const { pathname, searchParams } = new URL(url);
        const subjectId = searchParams.get('SubjectId');
        const data = ({
          GetSubjectAttendanceStatistic: [{ subjectId: 1, subjectName: '微积分', normalCount: 8, lateCount: 0, earlyLeaveCount: 0, absentCount: 2 },
            { subjectId: 2, subjectName: 'AP English Language and Composition', normalCount: 10, lateCount: 0, earlyLeaveCount: 0, absentCount: 0 }],
          GetAttendanceStatistic: { includeLateInAttendance: true, includeEarlyInAttendance: false },
          GetSubjectAttendanceDetail: { totalCount: 3, list: [
            { subjectId, attendanceState: 2, beginTime: '2026-12-16 09:00', endTime: '2026-12-16 09:45' },
            { subjectId, attendanceState: '正常', beginTime: '2026-12-14 10:00' },
            { subjectId, attendanceState: '正常', beginTime: '2026-12-14 11:00' }
          ] }
        })[pathname.split('/').at(-1)];
        if (!data || options.method !== 'GET') throw new Error('No fixture');
        return new Response(JSON.stringify({ state: 0, data }));
      };
      const ctx = {
        account: 'fixture', semester, items: [{ id: 'A', name: '英文阅读', learningTaskState: 2, endTime: '2026-12-16 19:00' }],
        openTask: id => { window.opened = id; },
        verify: async () => { if (window.invalid) throw new Error('switched'); },
        hiddenScores: false, setHiddenScores: hide => { ctx.hiddenScores = hide; },
        week: async offset => offset === 0 ? courses : [],
        grades: async () => [
          { id: '1', name: '微积分', score: window.mark || 86, total: 100, level: '', updated: '2026-12-14' },
          { id: '2', name: 'AP English Language and Composition', score: 46, total: 50, level: '', updated: '2026-12-11' },
          { id: '3', name: '设计', score: null, total: null, level: 'B+', updated: '' }
        ]
      };
      window.mount = view => {
        window.unmount?.();
        window.unmount = mountAcademic(document.getElementById('view'), view, ctx);
      };
      window.clearLocal = () => clearAcademic(ctx.account);
      window.mount('schedule');
    });
    const expectFits = async name => {
      const max = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.equal(max, width, name + ' overflows');
      if (process.env.ACADEMIC_PREVIEW === name + width) {
        const png = await page.screenshot({ fullPage: true });
        console.log('PREVIEW=' + png.toString('base64'));
      }
    };
    const button = name => page.getByRole('button', { name, exact: true });
    await page.getByText('距下课 35 分钟').waitFor();
    await expectFits('schedule');
    assert.equal(await page.locator('.ac-current').count(), 1);
    if (width > 1000) await page.locator('.ac-now').waitFor();
    await page.locator('.ac-current').click();
    await page.getByText('带计算器').waitFor();
    await page.locator('.ac-due').click();
    assert.equal(await page.evaluate(() => window.opened), 'A');
    const [download] = await Promise.all([page.waitForEvent('download'), button('导出课表 .ics').click()]);
    assert.equal(download.suggestedFilename(), 'Assosar-2026-12-14.ics');
    const text = await readFile(await download.path(), 'utf8');
    assert.ok(text.includes('SUMMARY:微积分') && !text.includes('英文阅读'));
    await page.getByLabel('导出时含待交作业').check();
    const [combined] = await Promise.all([page.waitForEvent('download'), button('导出课表 .ics').click()]);
    assert.ok((await readFile(await combined.path(),'utf8')).includes('截止 · 英文阅读'));
    await button('下一周').click();
    await page.getByText('校宝没有返回这一周的课程。').waitFor();
    await button('本周').click();
    await page.locator('.ac-current').waitFor();

    await page.evaluate(() => { window.mount('scores'); });
    await page.locator('.ac-score-row').getByText('86 / 100').waitFor();
    await page.getByLabel('微积分 目标百分比').fill('90');
    await page.getByLabel('微积分 假设百分比').fill('96');
    await page.getByLabel('微积分 权重').fill('2');
    assert.equal(await page.locator('.ac-stat strong').nth(1).textContent(), '3.90');
    await page.evaluate(() => { window.mark = 91; });
    await button('刷新').click();
    await page.getByText('+5 分').waitFor();
    assert.equal(await page.getByLabel('微积分 目标百分比').inputValue(), '90');
    await expectFits('scores');
    await button('微积分').click();
    assert.equal(await page.locator('.ac-history:visible .ac-row').count(), 2);
    const need = page.locator('.ac-required:visible');
    assert.match(await need.textContent(), /86 \/ 100/);
    await page.getByLabel('微积分 下次考试权重百分比').fill('30');
    await page.getByLabel('微积分 下次考试满分').fill('50');
    assert.match(await need.textContent(), /43.84 \/ 50 分，按整分计需 44 分/);
    await expectFits('planner');
    await page.getByLabel('微积分 目标百分比').fill('98');
    assert.match(await need.textContent(), /仍低于目标/);
    await button('微积分').click();
    await button('设计').click();
    await page.getByLabel('设计 目标百分比').fill('90');
    await page.getByLabel('设计 当前百分比').fill('89');
    assert.match(await need.textContent(), /94 \/ 100/);
    await button('隐藏成绩').click();
    assert.equal(await page.locator('.ac-number').count(), 0);
    assert.ok(!(await page.locator('#view').textContent()).includes('91'));
    await button('显示成绩').click();
    await page.locator('.ac-score-row').getByText('91 / 100').waitFor();

    await page.evaluate(() => window.mount('attendance'));
    await page.getByText('1 门课低于个人提醒线').waitFor();
    await page.getByText('已加载 3 / 3 条').waitFor();
    await expectFits('attendance');
    await button('2026-12-14 · 已加载 2 节').click();
    assert.equal(await page.locator('.ac-records .ac-bar').count(), 2);
    await page.getByLabel('低于此比例时提醒').fill('70');
    await page.getByText('暂无课程低于个人提醒线').waitFor();
    await page.locator('.ac-att-table button').nth(1).click();
    await page.getByText('AP English Language and Composition · 逐节记录').waitFor();
    await page.evaluate(() => { window.invalid = true; window.mount('attendance'); });
    await button('重新加载').waitFor();
    assert.equal(await page.locator('.ac-att-table').count(), 0);
    await page.evaluate(() => { window.unmount(); window.clearLocal(); });
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('Academic fixture OK: 1250px + 390px, schedule/ICS, scores/privacy, attendance/thresholds. No external requests.');
} finally {
  await browser.close();
}
