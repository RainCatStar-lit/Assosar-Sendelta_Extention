import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearMarks, readMarks, toggleMark, schoolDay, relativeDue, groupByDate, nextPending, assignmentStatus, filterAssignments } from '../extension/assignment.mjs';

const now = Date.parse('2026-12-16T11:15:00+08:00');
const item = (id, endTime, learningTaskState = 2) => ({ id, endTime, learningTaskState });

test('Agenda uses school time and does not count an undated or submitted task as overdue', () => {
  const rows = [
    item('A', '2026-12-16T15:59:59Z'),
    item('B', '2026-12-16T16:00:00Z'),
    item('C', '2026-12-20'),
    item('D', '2026-12-21'),
    item('E', '2026-12-15'),
    item('F', ''),
    item('G', '2026-12-10', 3),
    item('H', '2026-12-10', 1),
    item('I', '2026-12-16 10:15:00'),
    item('J', '2026-12-16 17:15:00'),
    item('K', '2026-12-16 17:35:00')
  ];
  const groups = groupByDate(rows, new Set(['K']), now);
  assert.deepEqual(groups.map(group => [group.name, group.items.map(row => row.id)]), [
    ['置顶', ['K']], ['今天', ['J', 'A']], ['明天', ['B']], ['本周稍后', ['C']],
    ['后续', ['D']], ['未设截止时间', ['F']], ['逾期未交', ['I', 'E']], ['已提交与批改', ['G']], ['其他', ['H']]
  ]);
  assert.equal(nextPending(rows, new Set(['J']), now)?.id, 'K');
  assert.equal(nextPending(rows.slice(4, 8), new Set(['F']), now)?.id, 'E');
  assert.equal(nextPending(rows.slice(6, 8), new Set(), now), undefined);
  assert.equal(schoolDay(now), schoolDay(Date.parse('2026-12-16T15:59:59Z')));
  assert.equal(schoolDay(now) + 1, schoolDay(Date.parse('2026-12-16T16:00:00Z')));
});

test('Tomorrow always covers Monday, including a Sunday day boundary', () => {
  const result = groupByDate([item('Mon','2026-12-21'), item('Tue','2026-12-22')], new Set(), Date.parse('2026-12-20T12:00:00+08:00'));
  assert.deepEqual(result.map(g => g.name), ['明天', '后续']);
});

test('Relative countdown handles short, exact, missing and overdue dates', () => {
  assert.equal(relativeDue(NaN, now), '');
  assert.equal(relativeDue(now - 5, now), '已逾期');
  assert.equal(relativeDue(now + 50, now), '不足 1 分钟');
  assert.equal(relativeDue(now + 61_000, now, true), '剩 1 分 1 秒');
  assert.equal(relativeDue(now + 60 * 65_000, now), '剩 1 小时 5 分');
  assert.equal(relativeDue(now + 90_000_000, now, true), '剩 1 天 1 小时');
});

test('assignment status filters separate pending, overdue, submitted and unpublished tasks', () => {
  const rows = [
    item('pending', '2026-12-20'),
    item('overdue', '2026-12-15'),
    item('submitted', '2026-12-10', 3),
    item('graded', '2026-12-10', 4),
    item('returned', '2026-12-10', 5),
    item('draft', '2026-12-20', 1),
    item('undated', '')
  ];
  assert.deepEqual(filterAssignments(rows, 'all', now).map(row => row.id), rows.map(row => row.id));
  assert.deepEqual(filterAssignments(rows, 'pending', now).map(row => row.id), ['pending', 'undated']);
  assert.deepEqual(filterAssignments(rows, 'overdue', now).map(row => row.id), ['overdue']);
  assert.deepEqual(filterAssignments(rows, 'submitted', now).map(row => row.id), ['submitted', 'graded', 'returned']);
  assert.deepEqual(filterAssignments(rows, 'unknown', now).map(row => row.id), rows.map(row => row.id));
  assert.equal(assignmentStatus({ learningTaskState: 5 }, now), 'submitted');
  assert.equal(assignmentStatus({ learningTaskState: 1 }, now), 'unpublished');
});

test('Pin and personal checkoffs store only IDs in the local account and never affect school state', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const memory = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: id => memory.get(id), removeItem: id => memory.delete(id), setItem: (id, val) => memory.set(id, val)
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  const row = Object.freeze(item('id-1', '2026-12-17'));
  toggleMark('one', row.id, 'pinned');
  toggleMark('one', row.id, 'done');
  assert.ok(readMarks('one').done.has(row.id));
  assert.ok(readMarks('one').pinned.has(row.id));
  assert.equal(row.learningTaskState, 2);
  assert.equal(readMarks('two').pinned.size, 0);
  assert.equal(readMarks(null).done.size, 0);
  toggleMark('one', row.id, 'done');
  assert.equal(readMarks('one').done.size, 0);
  assert.deepEqual(JSON.parse([...memory.values()][0]), { pinned: ['id-1'], done: [] });
  toggleMark('two', row.id, 'pinned');
  clearMarks('one');
  assert.equal(readMarks('one').pinned.size, 0);
  assert.equal(readMarks('two').pinned.size, 1);
});
