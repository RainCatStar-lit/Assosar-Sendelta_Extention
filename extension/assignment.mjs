import { deadlineTime, compareAssignmentDeadlines } from './school.mjs';

// Only task IDs live in these two sets. Never consult them in the submission path.
const key = account => 'assosar-marks-v1:' + account;

export function readMarks(account) {
  let saved;
  if (account) {
    try { saved = JSON.parse(globalThis.localStorage.getItem(key(account))); }
    catch { /* Preferences are optional, even when local storage is blocked. */ }
  }
  const ids = array => new Set(Array.isArray(array) ? array.filter(x => typeof x === 'string') : []);
  return { pinned: ids(saved?.pinned), done: ids(saved?.done) };
}

export function toggleMark(account, id, field) {
  if (!account || !id || !['pinned', 'done'].includes(field)) throw new Error('无效的本地标记。');
  const next = readMarks(account);
  const target = next[field];
  if (target.has(id)) target.delete(id);
  else target.add(id);
  globalThis.localStorage.setItem(key(account), JSON.stringify({ pinned: [...next.pinned], done: [...next.done] }));
  return next;
}

export function clearMarks(account) {
  if (account) globalThis.localStorage?.removeItem(key(account));
}

const minute = 60_000;
const day = 24 * 60 * minute;
export const schoolDay = ms => Math.floor((ms + 8 * 60 * minute) / day);

export const ASSIGNMENT_STATUSES = ['all', 'pending', 'overdue', 'submitted'];

export function assignmentStatus(item, now = Date.now()) {
  const state = item?.learningTaskState;
  if (state === 2) {
    const due = deadlineTime(item.endTime);
    return Number.isFinite(due) && due < now ? 'overdue' : 'pending';
  }
  return [3, 4, 5].includes(state) ? 'submitted' : 'unpublished';
}

export function filterAssignments(items, status = 'all', now = Date.now()) {
  const list = Array.isArray(items) ? items : [];
  if (status === 'all' || !ASSIGNMENT_STATUSES.includes(status)) return list;
  return list.filter(item => assignmentStatus(item, now) === status);
}

export function relativeDue(due, now, precise = false) {
  if (!Number.isFinite(due)) return '';
  const ms = due - now;
  if (ms < 0) return '已逾期';
  if (ms < 60 * minute && precise) {
    const seconds = Math.ceil(ms / 1000);
    return '剩 ' + Math.floor(seconds / 60) + ' 分 ' + (seconds % 60) + ' 秒';
  }
  if (ms < minute) return '不足 1 分钟';
  if (ms < 60 * minute) return '剩 ' + Math.floor(ms / minute) + ' 分钟';
  const hours = Math.floor(ms / (60 * minute));
  if (hours < 24) {
    const m = Math.floor(ms / minute) % 60;
    return '剩 ' + hours + ' 小时' + (m ? ' ' + m + ' 分' : '');
  }
  return '剩 ' + Math.floor(hours / 24) + ' 天' + (precise && hours % 24 ? ' ' + (hours % 24) + ' 小时' : '');
}

export function groupByDate(items, pinned, now) {
  const order = ['置顶', '今天', '明天', '本周稍后', '后续', '未设截止时间', '逾期未交', '已提交与批改', '其他'];
  const groups = new Map(order.map(name => [name, []]));
  const today = schoolDay(now);
  // Jan 1st 1970 was Thursday. Sunday is the last day of a school week.
  const sunday = today + 6 - ((today + 3) % 7);
  function bucket(item) {
    if (pinned.has(item.id)) return '置顶';
    if (item.learningTaskState !== 2) return [3, 4, 5].includes(item.learningTaskState) ? '已提交与批改' : '其他';
    const due = deadlineTime(item.endTime);
    if (!Number.isFinite(due)) return '未设截止时间';
    if (due < now) return '逾期未交';
    const date = schoolDay(due);
    if (date === today) return '今天';
    if (date === today + 1) return '明天';
    return date <= sunday ? '本周稍后' : '后续';
  }
  for (const item of items) groups.get(bucket(item)).push(item);
  return Array.from(groups, ([name, entries]) => ({
    name, items: entries.sort(name === '逾期未交' ? (a, b) => compareAssignmentDeadlines(b, a) : compareAssignmentDeadlines)
  })).filter(group => group.items.length);
}

export function nextPending(items, done, now) {
  const pending = items.filter(item => item.learningTaskState === 2 && !done.has(item.id));
  const sorted = pending.sort(compareAssignmentDeadlines);
  return sorted.find(item => deadlineTime(item.endTime) >= now)
    ?? sorted.find(item => !Number.isFinite(deadlineTime(item.endTime)))
    ?? sorted.at(-1);
}
