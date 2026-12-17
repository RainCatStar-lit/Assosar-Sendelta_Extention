import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  deadlineTime, registerReminders, REMINDER_ALARM, REMINDER_KEY, REMINDER_NOTIFICATION,
} from '../extension/reminders.mjs';

const now = Date.parse('2026-09-01T04:00:00Z');
const pending = (id, endTime) => ({ id, name: 'Private assignment title', subjectName: 'Private subject', url: 'https://private.test/document', endTime, learningTaskState: 2 });
const origin = 'chrome-extension://extension-id/';
const sender = { id: 'extension-id', url: `${origin}workspace.html` };

function event() {
  const listeners = new Set();
  return {
    addListener: listener => listeners.add(listener),
    hasListener: listener => listeners.has(listener),
    removeListener: listener => listeners.delete(listener),
    send: (...args) => [...listeners].map(listener => listener(...args)),
  };
}

async function mock({ disk = {}, alarms = new Map(), granted = false, active = new Map() } = {}) {
  const notices = [], tabs = [], reads = [], badges = [];
  const cfg = { granted, account: 'student-A', items: [], error: undefined, afterItems: undefined, failNotice: false,
    time: now, semester: 'semester-secret', scores: [], schedule: [] };
  const notifications = {
    onClicked: event(),
    create: async (id, notification) => {
      if (cfg.failNotice) throw new Error('creation failed');
      notices.push({ id, ...notification });
      active.set(id, notification);
    },
    clear: async id => active.delete(id),
  };
  const browser = {
    runtime: { id: sender.id, getURL: path => origin + path, onMessage: event(), onInstalled: event(), onStartup: event() },
    alarms: {
      onAlarm: event(), get: async name => alarms.get(name),
      create: async (name, settings) => alarms.set(name, settings),
      clear: async name => alarms.delete(name),
    },
    storage: { local: {
      get: async key => ({ [key]: structuredClone(disk[key]) }),
      set: async values => Object.assign(disk, structuredClone(values)),
      remove: async key => { delete disk[key]; },
    } },
    permissions: { contains: async () => cfg.granted, onAdded: event(), onRemoved: event() },
    get notifications() { return cfg.granted ? notifications : undefined; },
    tabs: { create: async tab => tabs.push(tab) },
    action: { setBadgeText: async ({ text }) => badges.push(text) },
  };
  const school = {
    getAccount: async () => {
      reads.push('account');
      if (cfg.error) throw cfg.error;
      return cfg.account;
    },
    getAssignments: async () => {
      reads.push('assignments');
      if (cfg.afterItems) await cfg.afterItems();
      return { semester: { id: cfg.semester, name: 'Private semester' }, items: cfg.items };
    },
    loadSchedule: async offset => {
      reads.push('schedule:' + offset);
      if (cfg.scheduleError) throw cfg.scheduleError;
      if (cfg.afterSchedule) await cfg.afterSchedule();
      return cfg.schedule;
    },
    loadScores: async semester => {
      reads.push('scores:' + semester);
      return cfg.scores;
    },
  };
  await registerReminders(browser, school, () => cfg.time);
  const enablePermission = () => {
    cfg.granted = true;
    browser.permissions.onAdded.send({ permissions: ['notifications'] });
  };
  const disablePermission = async () => {
    cfg.granted = false;
    active.clear(); // Chromium removes notification access when the optional grant disappears.
    await Promise.all(browser.permissions.onRemoved.send({ permissions: ['notifications'] }));
  };
  function message(type, account = 'student-A', enabled, source = sender, details = {}) {
    return new Promise(resolve => {
      const responses = browser.runtime.onMessage.send({ type: `reminders:${type}`, account, enabled, ...details }, source, resolve);
      if (!responses.includes(true)) resolve(undefined);
    });
  }
  const poll = (name = REMINDER_ALARM) => Promise.all(browser.alarms.onAlarm.send({ name }));
  const configure = (options, count, account = 'student-A') => message('configure', account, undefined, sender, { options, count });
  return { disk, alarms, active, cfg, notices, tabs, reads, badges, browser, notifications, enablePermission, disablePermission, message, configure, poll };
}

test('MV3 wiring uses an opt-in notification permission and a valid local PNG', async () => {
  const manifest = JSON.parse(await readFile(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background.type, 'module');
  assert.deepEqual(manifest.optional_permissions, ['notifications']);
  assert.ok(manifest.permissions.includes('alarms') && manifest.permissions.includes('storage'));
  assert.ok(!manifest.permissions.includes('notifications'));
  const icon = await readFile(new URL('../extension/icon-128.png', import.meta.url));
  assert.equal(icon.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});

test('off by default, restricted message sender, optional grant and live consent', async () => {
  const h = await mock();
  assert.deepEqual(await h.message('get'), { enabled: false });
  assert.equal(await h.message('set', 'student-A', true, { ...sender, url: 'https://sendeltastudent.schoolis.cn/' }), undefined);
  assert.equal(await h.message('get', 'student-A', undefined, { ...sender, url: `${sender.url}#other` }), undefined);
  assert.equal(await h.message('get', 'student-A', undefined, { ...sender, url: `${origin}other.html#panel` }), undefined);
  assert.equal(await h.message('get', 'student-A', undefined, { ...sender, url: `${sender.url}?other#panel` }), undefined);
  assert.equal(await h.message('get', 'student-A', undefined, { ...sender, id: 'different-extension' }), undefined);
  assert.deepEqual(await h.message('get', 'student-A', undefined, { ...sender, url: `${sender.url}#panel` }), { enabled: false });
  assert.equal((await h.message('set', 'student-A', true)).enabled, false);
  await h.poll();
  assert.deepEqual(h.reads, []);
  assert.equal(h.alarms.size, 0);
  h.enablePermission();
  assert.equal((await h.message('set', 'student-B', true)).enabled, false);
  assert.equal(h.alarms.size, 0);
  assert.deepEqual(await h.message('set', 'student-A', true), { enabled: true });
  assert.deepEqual(await h.message('get'), { enabled: true });
  assert.deepEqual(await h.message('get', 'student-B'), { enabled: false });
  assert.deepEqual(h.alarms.get(REMINDER_ALARM), { delayInMinutes: 1, periodInMinutes: 30 });
  const before = h.reads.length;
  await h.poll('not-ours');
  assert.equal(h.reads.length, before);
  assert.deepEqual(await h.message('set', 'student-A', false), { enabled: false });
  assert.deepEqual(h.disk, {});
  assert.equal(h.alarms.size, 0);
});

test('verified first poll baselines only new tasks; counts and deadline dedup persist across restarts', async () => {
  const first = await mock({ granted: true });
  await first.message('set', 'student-A', true);
  first.cfg.items = [
    pending('soon', '2026-09-02T12:00:00'), // Exactly 24 hours, portal time.
    pending('later', '2026-09-02T12:00:01'),
    pending('now', '2026-09-01T12:00:00'),
    pending('invalid', '2026-09-31T00:00:00'),
    { ...pending('submitted', '2026-09-01T19:00:00'), learningTaskState: 3 },
  ];
  first.reads.length = 0;
  await first.poll();
  assert.deepEqual(first.reads, ['account', 'assignments', 'account']);
  assert.deepEqual(first.notices, [{
    id: REMINDER_NOTIFICATION, type: 'basic', title: '校宝作业提醒',
    iconUrl: `${origin}icon-128.png`, message: '1 项未提交作业将在 24 小时内截止',
  }]);
  const h = await mock({ disk: first.disk, granted: true });
  assert.ok(h.alarms.has(REMINDER_ALARM)); // A new browser lifetime lost the alarm, but not storage.
  h.cfg.items = [...first.cfg.items, pending('new', '2026-09-01T18:00:00+08:00'), pending('new-later', '2026-09-05')];
  await Promise.all([h.poll(), h.poll()]); // A duplicate in-flight alarm shares one poll.
  assert.deepEqual(h.reads, ['account', 'assignments', 'account']);
  assert.equal(h.notices[0].message, '2 项新作业；1 项未提交作业将在 24 小时内截止');
  await h.poll();
  assert.equal(h.notices.length, 1);
  assert.deepEqual(Object.keys(h.disk[REMINDER_KEY]).sort(), ['account', 'baseline', 'deadlines', 'seen']);
  assert.doesNotMatch(JSON.stringify(h.disk), /Private|https:|semester-secret/);
  await Promise.all(h.notifications.onClicked.send('someone-elses-notification'));
  await Promise.all(h.notifications.onClicked.send(REMINDER_NOTIFICATION));
  assert.deepEqual(h.tabs, [{ url: 'https://sendeltastudent.schoolis.cn/Home#!/task/list' }]);
});

test('mismatch before or after reads and logout pause without cross-account state changes', async () => {
  const h = await mock({ granted: true });
  await h.message('set', 'student-A', true);
  h.cfg.items = [pending('soon', '2026-09-01')];
  await h.poll();
  assert.ok(h.active.has(REMINDER_NOTIFICATION));
  const baseline = structuredClone(h.disk);
  h.cfg.account = 'student-B';
  h.reads.length = 0;
  await h.poll();
  assert.deepEqual(h.reads, ['account']);
  assert.equal(h.active.size, 0);
  assert.deepEqual(h.disk, baseline);
  h.cfg.account = 'student-A';
  h.cfg.items.push(pending('foreign', '2026-09-01'));
  h.cfg.afterItems = () => { h.cfg.account = 'student-B'; };
  await h.poll();
  assert.deepEqual(h.disk, baseline);
  assert.equal(h.notices.length, 1);
  h.cfg.error = { code: 'auth' };
  await h.poll();
  assert.deepEqual(h.disk, baseline);
  h.cfg.error = undefined;
  h.cfg.afterItems = undefined;
  assert.deepEqual(await h.message('set', 'student-B', true), { enabled: true });
  assert.deepEqual(await h.message('get', 'student-A'), { enabled: false });
  await h.poll();
  assert.equal(h.notices[1].message, '2 项未提交作业将在 24 小时内截止');
});

test('offline poll does not consume baseline; a reported notification failure is retryable', async () => {
  const h = await mock({ granted: true });
  await h.message('set', 'student-A', true);
  h.cfg.items = [pending('soon', '2026-09-01')];
  h.cfg.error = { code: 'network' };
  await h.poll();
  assert.equal(h.disk[REMINDER_KEY].baseline, false);
  h.cfg.error = undefined;
  h.cfg.failNotice = true;
  await h.poll();
  assert.equal(h.disk[REMINDER_KEY].baseline, false);
  h.cfg.failNotice = false;
  await h.poll();
  assert.equal(h.disk[REMINDER_KEY].baseline, true);
  assert.equal(h.notices.length, 1);
});

test('disabling or revoking permission invalidates an already in-flight portal poll', async () => {
  for (const revoke of [false, true]) {
    const h = await mock({ granted: true });
    await h.message('set', 'student-A', true);
    h.cfg.items = [pending('soon', '2026-09-01')];
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    h.cfg.afterItems = () => { entered.resolve(); return release.promise; };
    const polling = h.poll();
    await entered.promise;
    if (revoke) await h.disablePermission();
    else await h.message('set', 'student-A', false);
    release.resolve();
    await polling;
    assert.equal(h.notices.length, 0);
    assert.deepEqual(h.disk, {});
    assert.equal(h.alarms.size, 0);
  }
});

test('deadline parser honors explicit offsets, implicit CST, and the end of date-only deadlines', () => {
  assert.equal(deadlineTime('2026-09-01 12:00:00'), now);
  assert.equal(deadlineTime('2026-09-01T04:00:00Z'), now);
  assert.equal(deadlineTime('2026-09-01T12:00:00+0800'), now);
  assert.equal(deadlineTime('2026-09-01'), Date.parse('2026-09-01T15:59:59.999Z'));
  for (const value of ['', '2026-02-30', '2026-09-01T24:00:00', 'next Wednesday', null]) {
    assert.ok(Number.isNaN(deadlineTime(value)), String(value));
  }
});

test('takeover accepts trusted options, badge is local and opt-in, unknown fields discarded, accounts separate', async () => {
  const h = await mock();
  const takeover = { ...sender, url: sender.url + '#takeover' };
  const before = await h.message('options', 'student-A', undefined, takeover);
  assert.equal(before.enabled, false);
  assert.equal(before.options.badge, false);
  assert.equal(before.options.schedule, false);
  assert.equal(before.options.scores, false);
  const { options } = await h.configure({ badge: true, hours: [0, 1, 3, 3, 999], arbitrary: 'Private detail' }, 3);
  assert.equal(h.badges.at(-1), '3');
  assert.deepEqual(options.hours, [1, 3]);
  assert.equal((await h.message('options', 'student-B')).options.badge, false);
  assert.doesNotMatch(JSON.stringify(h.disk), /Private/);
  await h.message('badge', 'student-A', undefined, takeover, { count: 200 });
  assert.equal(h.badges.at(-1), '99+');
  await h.message('badge', null, undefined, takeover, { count: 1 });
  assert.equal(h.badges.at(-1), '');
  await h.poll();
  assert.deepEqual(h.reads, []);
  assert.equal(h.alarms.size, 0);
});

test('multiple due windows collapse, retain nearest on delayed polls, and graded work only notifies on transitions', async () => {
  const h = await mock({ granted: true });
  await h.message('set', 'student-A', true);
  await h.configure({ hours: [1, 3, 12, 24], graded: true, fresh: false, badge: true });
  h.cfg.items = [
    pending('active', '2026-09-01 20:45'),
    { ...pending('checked'), learningTaskState: 4 },
    { ...pending('reviewing'), learningTaskState: 5 }
  ];
  await h.poll();
  assert.equal(h.badges.at(-1), '1');
  assert.equal(h.notices[0].message, '1 项未提交作业将在 12 小时内截止');
  h.cfg.items[2].learningTaskState = 4;
  h.cfg.items.push(pending('future', '2026-10-01'));
  h.cfg.time = Date.parse('2026-09-01T19:45:00+08:00');
  await h.poll();
  assert.equal(h.badges.at(-1), '2');
  assert.equal(h.notices.at(-1).message, '1 项作业已批改；1 项未提交作业将在 1 小时内截止');
  await h.poll();
  assert.equal(h.notices.length, 2);
  h.cfg.time = Date.parse('2026-09-01T21:00:00+08:00');
  await h.poll();
  assert.equal(h.notices.length, 2);
});

test('quiet hours defer overnight, daily count follows UTC+8 and survives restart', async () => {
  const h = await mock({ granted: true });
  await h.message('set', 'student-A', true);
  await h.configure({ digest: true, digestAt: '07:00', quiet: true, quietFrom: '22:00', quietTo: '08:00', hours: [] });
  h.reads.length = 0;
  for (const t of ['2026-09-01T22:00:00+08:00', '2026-09-02T07:59:59+08:00']) {
    h.cfg.time = Date.parse(t);
    await h.poll();
  }
  assert.deepEqual(h.reads, []);
  h.cfg.items = [pending('late', '2026-09-01'), pending('soon', '2026-09-02'), pending('later', '2026-09-03')];
  h.cfg.time += 1000;
  await h.poll();
  assert.match(h.notices[0].message, /待交 3 项，今天剩余 1 项到期，逾期 1 项/);
  const restarted = await mock({ granted: true, disk: h.disk });
  restarted.cfg.items = h.cfg.items;
  restarted.cfg.time = h.cfg.time + 60000;
  await restarted.poll();
  assert.equal(restarted.notices.length, 0);
  restarted.cfg.time += 86400000;
  await restarted.poll();
  assert.match(restarted.notices[0].message, /逾期 2 项/);
});

test('optional score and timetable comparisons ignore order, isolate errors and reset each term or week', async () => {
  const h = await mock({ granted: true });
  await h.message('set', 'student-A', true);
  await h.configure({ scores: true, schedule: true, hours: [] });
  h.cfg.schedule = [{ name: 'Private course', start: 800, end: 900, teacher: 'Private teacher' }];
  h.cfg.scores = [{ id: 'Private subject', score: 89.1253 }, { id: 'Private test', score: 55 }];
  await h.poll();
  assert.ok(h.reads.includes('schedule:0'));
  assert.ok(h.reads.includes('scores:semester-secret'));
  h.cfg.scores.reverse();
  await h.poll();
  assert.equal(h.notices.length, 0);
  h.cfg.scores[0].score++;
  h.cfg.schedule[0].start++;
  await h.poll();
  assert.equal(h.notices.at(-1).message, '学期成绩有更新；本周课表有变动');
  assert.doesNotMatch(JSON.stringify([h.disk, h.notices]), /Private|semester-secret|89\.1253/);
  h.cfg.scheduleError = { code: 'network' };
  h.cfg.items = [pending('new', '2026-10-01')];
  await h.poll();
  assert.equal(h.notices.at(-1).message, '1 项新作业');
  h.cfg.scheduleError = null;
  h.cfg.semester = 'semester-2';
  h.cfg.time += 7 * 86400000;
  h.cfg.scores[0].score++;
  h.cfg.schedule[0].start++;
  await h.poll();
  assert.equal(h.notices.length, 2);
  const saved = structuredClone(h.disk);
  h.cfg.scores[0].score++;
  h.cfg.afterSchedule = () => { h.cfg.account = 'student-B'; };
  await h.poll();
  assert.equal(h.notices.length, 2);
  assert.deepEqual(h.disk, saved);
  h.cfg.afterSchedule = null;
  h.cfg.account = 'student-A';
  await h.configure({ scores: false, schedule: false });
  assert.equal(h.disk[REMINDER_KEY].scores, undefined);
  assert.equal(h.disk[REMINDER_KEY].schedule, undefined);
});
