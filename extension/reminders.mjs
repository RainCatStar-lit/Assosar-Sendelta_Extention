import { SITE, getAccount, getAssignments, deadlineTime } from './school.mjs';
export { deadlineTime } from './school.mjs';

export const REMINDER_KEY = 'assignmentRemindersV1';
export const REMINDER_ALARM = 'school-assignment-reminders';
export const REMINDER_NOTIFICATION = 'school-assignment-summary';
const TASKS_URL = `${SITE}/Home#!/task/list`;
const PERMISSIONS = { permissions: ['notifications'] };
const HOUR = 3600000;
export const LEAD_HOURS = Object.freeze([1, 3, 6, 12, 24, 48, 72]);
const preferenceKey = account => 'assosar-notices-v1-' + account;
const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
// school.mjs normalizes positive numeric IDs to strings and rejects sentinel IDs.
const isId = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) &&
  !/^(?:0+|-\d+|undefined|null|nan|false|unknown|anonymous)$/i.test(value);

export function normalizeNoticeOptions(value) {
  const time = (key, fallback) => validTime(value?.[key]) ? value[key] : fallback;
  const hours = Array.isArray(value?.hours) ? LEAD_HOURS.filter(hour => value.hours.includes(hour)) : [24];
  const quietFrom = time('quietFrom', '22:00'), quietTo = time('quietTo', '07:00');
  return {
    fresh: value?.fresh !== false, graded: value?.graded === true, hours,
    scores: value?.scores === true, schedule: value?.schedule === true,
    digest: value?.digest === true, digestAt: time('digestAt', '08:00'),
    quiet: value?.quiet === true && quietFrom !== quietTo, quietFrom, quietTo,
    badge: value?.badge === true,
  };
}

function portalClock(now) {
  const inChina = new Date(now + 8 * HOUR);
  const stamp = inChina.toISOString();
  inChina.setUTCDate(inChina.getUTCDate() - (inChina.getUTCDay() + 6) % 7);
  return { day: stamp.slice(0, 10), time: stamp.slice(11, 16), monday: inChina.toISOString().slice(0, 10) };
}

export function isQuiet({ quiet, quietFrom, quietTo }, now) {
  if (!quiet) return false;
  const { time } = portalClock(now);
  return quietFrom < quietTo ? time >= quietFrom && time < quietTo : time >= quietFrom || time < quietTo;
}

// Keep only an order-independent change fingerprint, never a grade or timetable row.
async function signature(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, v => v.toString(16).padStart(2, '0')).join('');
}

async function academicChanges(school, options, account, semester, now) {
  const result = {};
  const queries = [];
  if (options.scores && semester?.id) queries.push(async () => {
    const scores = await school.loadScores(semester.id);
    const data = scores.map(({ id, score, total, level, updated }) => JSON.stringify([id, score, total, level, updated])).sort();
    result.scores = { period: await signature([account, semester.id]), hash: await signature([account, data]) };
  });
  if (options.schedule) queries.push(async () => {
    const schedule = await school.loadSchedule(0);
    const data = schedule.map(({ name, start, end, place, teacher, allDay }) => JSON.stringify([name, start, end, place, teacher, allDay])).sort();
    result.schedule = { period: portalClock(now).monday, hash: await signature([account, data]) };
  });
  // A missing optional endpoint must not prevent assignment reminders.
  const reads = await Promise.allSettled(queries.map(query => query()));
  const auth = reads.find(entry => entry.status === 'rejected' && entry.reason?.code === 'auth');
  if (auth) throw auth.reason;
  return result;
}

function evaluate(state, items, now, options, academic) {
  const seen = new Set(state.seen);
  const deadlines = new Set(state.deadlines.filter(key => Number(key.split(':')[1]) > now));
  const previousGraded = new Set(state.graded);
  const graded = new Set();
  const dueCounts = new Map();
  const messages = [];
  const { day, time } = portalClock(now);
  let newCount = 0, checkedCount = 0, pending = 0, today = 0, overdue = 0;
  for (const { id, endTime, learningTaskState } of items) {
    if (!isId(id) || learningTaskState === 1) continue;
    if (options.graded && learningTaskState === 4) {
      if (state.graded && seen.has(id) && !previousGraded.has(id)) checkedCount++;
      graded.add(id);
    }
    if (!seen.has(id)) {
      if (state.baseline && options.fresh) newCount++;
      seen.add(id);
    }
    if (learningTaskState !== 2) continue;
    pending++;
    const due = deadlineTime(endTime);
    if (!Number.isFinite(due)) continue;
    if (due <= now) { overdue++; continue; }
    if (portalClock(due).day === day) today++;
    // When several thresholds are crossed between polls, send only the nearest.
    // Preserve the v1 format for existing 24-hour deduplication markers.
    const key = hour => id + ':' + due + (hour === 24 ? '' : ':' + hour);
    const hour = options.hours.find(h => due <= now + h * HOUR);
    if (!hour || LEAD_HOURS.some(h => h <= hour && deadlines.has(key(h)))) continue;
    deadlines.add(key(hour));
    dueCounts.set(hour, (dueCounts.get(hour) || 0) + 1);
  }
  const next = { account: state.account, baseline: true, seen: [...seen], deadlines: [...deadlines] };
  if (options.graded) next.graded = [...graded];
  if (newCount) messages.push(`${newCount} 项新作业`);
  if (checkedCount) messages.push(`${checkedCount} 项作业已批改`);
  for (const hour of options.hours) {
    if (dueCounts.has(hour)) messages.push(`${dueCounts.get(hour)} 项未提交作业将在 ${hour} 小时内截止`);
  }
  for (const [key, label] of [['scores', '学期成绩有更新'], ['schedule', '本周课表有变动']]) {
    if (!options[key]) continue;
    const previous = state[key], current = academic[key];
    if (previous && current && previous.period === current.period && previous.hash !== current.hash) messages.push(label);
    if (current || previous) next[key] = current || previous;
  }
  if (state.digestDay) next.digestDay = state.digestDay;
  if (options.digest && time >= options.digestAt && state.digestDay !== day) {
    messages.push(`今日摘要 · 待交 ${pending} 项，今天剩余 ${today} 项到期，逾期 ${overdue} 项`);
    next.digestDay = day;
  }
  return { messages, pending, next };
}

// The I/O seam keeps all background behavior testable without a live portal or Chrome profile.
export function registerReminders(browser, school = { getAccount, getAssignments }, now = Date.now) {
  const storage = browser.storage.local;
  let revision = 0;
  let pendingPoll;
  let boundClick;
  let queue = Promise.resolve();
  function serial(work) {
    const job = queue.then(work);
    queue = job.catch(() => {});
    return job;
  }

  async function read() {
    const state = (await storage.get(REMINDER_KEY))[REMINDER_KEY];
    if (!isId(state?.account)) return null;
    const record = {
      account: state.account,
      baseline: state.baseline === true,
      seen: Array.isArray(state.seen) ? state.seen.filter(isId) : [],
      deadlines: Array.isArray(state.deadlines) ? state.deadlines.filter(key =>
        typeof key === 'string' && /^[a-zA-Z0-9_-]{1,128}:-?\d{1,16}(?::\d{1,2})?$/.test(key)) : [],
    };
    if (Array.isArray(state.graded)) record.graded = state.graded.filter(isId);
    const isDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);
    const isHash = hash => typeof hash === 'string' && /^[\da-f]{64}$/.test(hash);
    for (const key of ['scores', 'schedule']) {
      const { period, hash } = state[key] || {};
      if (isHash(hash) && (key === 'scores' ? isHash(period) : isDay(period))) record[key] = { period, hash };
    }
    if (isDay(state.digestDay)) record.digestDay = state.digestDay;
    return record;
  }
  async function optionsFor(account) {
    const key = preferenceKey(account);
    return normalizeNoticeOptions((await storage.get(key))[key]);
  }
  async function badge(count = 0) {
    const text = Number.isSafeInteger(count) && count > 0 ? count > 99 ? '99+' : String(count) : '';
    try {
      if (text) await browser.action?.setBadgeBackgroundColor?.({ color: '#007AFF' });
      await browser.action?.setBadgeText?.({ text });
    } catch { /* A missing action must not block notifications. */ }
  }

  const save = state => storage.set({ [REMINDER_KEY]: state });
  const granted = () => browser.permissions.contains(PERMISSIONS);
  const clearNotice = () => Promise.resolve().then(() => browser.notifications?.clear(REMINDER_NOTIFICATION)).catch(() => {});
  async function ensureAlarm() {
    if (!(await browser.alarms.get(REMINDER_ALARM))) {
      await browser.alarms.create(REMINDER_ALARM, { delayInMinutes: 1, periodInMinutes: 30 });
    }
  }
  async function removeOptIn() {
    await storage.remove(REMINDER_KEY);
    revision++;
    await clearNotice();
    await badge();
    await browser.alarms.clear(REMINDER_ALARM);
  }
  async function reconcile() {
    const state = await read();
    if (state && await granted()) {
      await ensureAlarm();
    } else if (state) {
      await removeOptIn();
    } else {
      await clearNotice();
      await browser.alarms.clear(REMINDER_ALARM);
    }
  }

  async function settings({ type, account, enabled, options, count }) {
    if (type === 'reminders:badge') return serial(async () => {
      const show = isId(account) && (await optionsFor(account)).badge;
      await badge(show ? count : 0);
      return { badge: show };
    });
    if (!isId(account) || (type === 'reminders:set' && typeof enabled !== 'boolean')) {
      return { enabled: false, error: '请先同步校宝作业后重试。' };
    }
    return serial(async () => {
      const state = await read();
      if (type === 'reminders:get') return { enabled: state?.account === account && await granted() };
      if (type === 'reminders:options') {
        return { enabled: state?.account === account && await granted(), options: await optionsFor(account) };
      }
      if (type === 'reminders:configure') {
        if (!options || typeof options !== 'object' || Array.isArray(options)) return { error: '提醒选项无效。' };
        const prefs = normalizeNoticeOptions(options);
        const changes = { [preferenceKey(account)]: prefs };
        if (state?.account === account) {
          for (const key of ['scores', 'schedule', 'graded']) if (!prefs[key]) delete state[key];
          changes[REMINDER_KEY] = state;
        }
        await storage.set(changes);
        if (state?.account === account) revision++;
        await badge(prefs.badge ? count : 0);
        return { options: prefs };
      }
      if (!enabled) {
        if (state?.account === account) await removeOptIn();
        return { enabled: false };
      }
      // Confirm live login before accepting opt-in; not needed to read settings or stop them.
      if (!await granted()) return { enabled: false, error: '请先允许扩展发送通知。' };
      try {
        if (await school.getAccount() !== account) return { enabled: false, error: '校宝账号已切换，请同步后重试。' };
      } catch {
        return { enabled: false, error: '无法确认校宝登录状态，请登录并同步后重试。' };
      }
      if (!await granted()) return { enabled: false, error: '请先允许扩展发送通知。' };
      bindClick();
      await ensureAlarm();
      if (state?.account !== account) {
        await clearNotice();
        if (state) await badge();
        await save({ account, baseline: false, seen: [], deadlines: [] });
        revision++;
      }
      return { enabled: true };
    });
  }

  async function poll() {
    const { state, options, ticket } = await serial(async () => {
      const state = await read();
      return { state, options: state && await optionsFor(state.account), ticket: revision };
    });
    if (!state || !await granted() || isQuiet(options, now())) return;
    const pause = () => serial(async () => {
      if (ticket !== revision) return;
      await clearNotice();
      await badge();
    });
    let items, semester, academic;
    try {
      if (await school.getAccount() !== state.account) return pause();
      ({ items, semester } = await school.getAssignments());
      if (ticket !== revision) return;
      academic = await academicChanges(school, options, state.account, semester, now());
      if (await school.getAccount() !== state.account) return pause();
    } catch (error) {
      if (error?.code === 'auth') await pause();
      return; // Offline/timeouts/malformed portal responses leave the baseline untouched.
    }
    return serial(async () => {
      if (!await granted() || ticket !== revision || isQuiet(options, now())) return;
      const { next, messages, pending } = evaluate(state, items, now(), options, academic);
      const notifying = messages.length > 0;
      if (options.badge) await badge(pending);
      if (!notifying && JSON.stringify(next) === JSON.stringify(state)) return;
      if (notifying && !browser.notifications?.create) return;
      // Commit before displaying: if the worker is torn down after display, the
      // next worker does not repeat it. Roll back only on a reported create error.
      await save(next);
      if (!notifying || ticket !== revision) return;
      try {
        await browser.notifications.create(REMINDER_NOTIFICATION, {
          type: 'basic',
          iconUrl: browser.runtime.getURL('icon-128.png'),
          title: options.schedule || options.scores || options.digest ? 'Assosar 学习提醒' : '校宝作业提醒',
          message: messages.join('；'),
        });
      } catch {
        await save(state);
      }
    });
  }

  function runPoll() {
    if (!pendingPoll) {
      pendingPoll = poll().catch(() => {}).finally(() => { pendingPoll = undefined; });
    }
    return pendingPoll;
  }
  function onClick(id) {
    if (id !== REMINDER_NOTIFICATION) return;
    return Promise.resolve().then(() => browser.tabs.create({ url: TASKS_URL })).catch(() => {});
  }
  function bindClick() {
    try {
      const event = browser.notifications?.onClicked;
      if (!event || (event === boundClick && event.hasListener(onClick))) return;
      event.addListener(onClick);
      boundClick = event;
    } catch { /* Optional API access can disappear when the browser revokes permission. */ }
  }

  const workspaceURL = browser.runtime.getURL('workspace.html');
  const allowedPages = new Set([workspaceURL, workspaceURL + '#panel', workspaceURL + '#takeover']);
  const allowedMessages = new Set(['reminders:get', 'reminders:set', 'reminders:options', 'reminders:configure', 'reminders:badge']);
  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id || !allowedPages.has(sender.url) || !allowedMessages.has(message?.type)) return;
    void settings(message).then(sendResponse, () => sendResponse({ enabled: false, error: '提醒设置暂时不可用，请稍后重试。' }));
    return true;
  });
  browser.alarms.onAlarm.addListener(alarm => alarm.name === REMINDER_ALARM ? runPoll() : undefined);
  const start = () => serial(reconcile).catch(() => {});
  const reset = () => serial(async () => { await badge(); await reconcile(); }).catch(() => {});
  browser.runtime.onStartup.addListener(reset);
  browser.runtime.onInstalled.addListener(reset);
  browser.permissions.onAdded.addListener(({ permissions }) => {
    if (permissions?.includes('notifications')) bindClick();
  });
  browser.permissions.onRemoved.addListener(({ permissions }) => {
    if (!permissions?.includes('notifications')) return;
    revision++; // Immediately invalidate any poll in flight.
    try { boundClick?.removeListener(onClick); } catch { /* API already revoked. */ }
    boundClick = undefined;
    return serial(removeOptIn).catch(() => {});
  });
  bindClick();
  return start();
}
