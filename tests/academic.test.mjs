import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monday, normalizeSchedule, loadSchedule, calendarText, loadScores, scoreHistory,
  estimateGpa, clearAcademic, attendanceStats, attendanceSummary, attendancePage, requiredExamScore,
  mergeDaySchedule, layoutTimetableRows, subjectName } from '../extension/academic.mjs';

function fixture(t, answer) {
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    const parsed = new URL(url);
    calls.push({ path: parsed.pathname, query: Object.fromEntries(parsed.searchParams), options });
    const data = answer(parsed.pathname, options);
    return new Response(JSON.stringify({ state: 0, data }));
  };
  t.after(() => { globalThis.fetch = oldFetch; });
  return calls;
}

test('UTC+8 week boundary works on a Sunday evening in UTC and across calendar years', () => {
  const now = Date.parse('2026-12-27T16:00:00Z');
  assert.equal(monday(0, now), now);
  assert.equal(monday(0, now - 1), now - 7 * 86400000);
  assert.equal(monday(1, now), Date.parse('2027-01-03T16:00:00Z'));
});

test('schedule reads the requested week in school time, orders and normalizes teacher/location/date fields', async t => {
  const calls = fixture(t, (_, opts) => {
    const { beginTime, endTime } = JSON.parse(opts.body);
    return [
      { id: 3, name: 'Third', beginTime: endTime.slice(0, 10) + 'T16:00:00', endTime, rearrangementType: 2 },
      { id: 1, isAllDay: true, name: 'First', beginTime: beginTime.slice(0, 10), endTime: beginTime.slice(0, 10) },
      { id: 2, name: 'Second', beginTime: beginTime.slice(0, 10) + ' 08:00:00', endTime: beginTime.slice(0, 10) + ' 09:00:00',
        playgroundName: 'Room', teacherList: [{ teacherName: 'A' }, 'B'] }
    ];
  });
  const data = await loadSchedule(-2);
  assert.deepEqual(data.map(r => r.id), ['1', '2', '3']);
  assert.equal(data[0].start, monday(-2));
  assert.equal(data[0].end - data[0].start, 86400000);
  assert.equal(data[1].start, data[0].start + 8 * 3600000);
  assert.equal(data[1].teacher, 'A、B');
  assert.equal(data[1].place, 'Room');
  assert.equal(data[2].adjustment, '2');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/api/Schedule/ListScheduleByParent');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(data[2].end, monday(-1) - 1000);
  assert.throws(() => normalizeSchedule([{ beginTime: '2026-02-30', endTime: '2026-03-01' }]), /格式/);
  assert.throws(() => normalizeSchedule([{ beginTime: '2026-02-03', endTime: '2026-02-01' }]), /格式/);
});

test('consecutive sessions of the same subject merge across section tags and short breaks', () => {
  const dayStart = monday(0, Date.parse('2026-12-16T04:00:00Z'));
  const entries = normalizeSchedule([
    { id: 1, name: '[1] 物理', teacherList: ['王'], playgroundName: '实验楼 110', beginTime: '2026-12-14 09:00', endTime: '2026-12-14 09:45' },
    { id: 2, name: '[2] 物理', teacherList: ['李'], playgroundName: '艺术楼 201', beginTime: '2026-12-14 09:50', endTime: '2026-12-14 10:35' },
    { id: 3, name: '物理', teacherList: ['王'], playgroundName: '实验楼 110', beginTime: '2026-12-14 10:40', endTime: '2026-12-14 11:25' },
    { id: 4, name: '化学', teacherList: ['陈'], playgroundName: '实验楼 110', beginTime: '2026-12-14 11:25', endTime: '2026-12-14 12:10' },
    { id: 5, name: '物理', teacherList: ['王'], playgroundName: '实验楼 110', beginTime: '2026-12-14 13:00', endTime: '2026-12-14 13:45' },
    { id: 9, name: '物理', teacherList: ['王'], playgroundName: '实验楼 110', beginTime: '2026-12-14 14:10', endTime: '2026-12-14 14:55' },
    { id: 6, name: '数学', beginTime: '2026-12-15 09:00', endTime: '2026-12-15 09:45' },
    { id: 7, name: '通宵', beginTime: '2026-12-13 23:00', endTime: '2026-12-14 00:30' },
    { id: 8, name: '通宵', beginTime: '2026-12-14 00:30', endTime: '2026-12-14 01:30' }
  ]);
  const blocks = mergeDaySchedule(entries, dayStart);
  assert.deepEqual(blocks.map(b => b.name), ['通宵', '物理', '化学', '物理', '物理']);
  assert.equal(blocks[0].start, dayStart);
  assert.equal(blocks[0].end, dayStart + 90 * 60000);
  assert.deepEqual(blocks[0].parts.map(p => p.id), ['7', '8']);
  assert.equal(blocks[1].start, Date.parse('2026-12-14T01:00:00Z'));
  assert.equal(blocks[1].end, Date.parse('2026-12-14T03:25:00Z'));
  assert.deepEqual(blocks[1].parts.map(p => p.id), ['1', '2', '3']);
  assert.equal(blocks[2].parts.length, 1, 'a different subject must not merge');
  assert.equal(blocks[3].parts.length, 1, 'a long break must not merge');
  assert.equal(blocks[4].parts.length, 1, 'a long break must not merge');
  assert.equal(blocks.some(b => b.name === '数学'), false, 'another day is excluded');
});

test('subject labels ignore leading section tags', () => {
  assert.equal(subjectName('[1] TOEFL Reading'), 'TOEFL Reading');
  assert.equal(subjectName('【W16特殊】 Self Study'), 'Self Study');
  assert.equal(subjectName('[01][A] 数学 '), '数学');
  assert.equal(subjectName('  '), '');
});

test('week rows align by start time, span overlapping periods and ignore gaps', () => {
  const mondayStart = Date.parse('2026-12-14T00:00:00+08:00');
  const at = (day, hour, minute) => mondayStart + day * 86400000 + (hour * 60 + minute) * 60000;
  const days = [
    { date: mondayStart, blocks: [
      { start: at(0, 8, 0), end: at(0, 9, 30) },
      { start: at(0, 10, 0), end: at(0, 10, 45) },
      { start: at(0, 19, 0), end: at(0, 20, 25) }
    ] },
    { date: at(1, 0, 0), blocks: [
      { start: at(1, 8, 0), end: at(1, 8, 45) },
      { start: at(1, 9, 0), end: at(1, 9, 45) },
      { start: at(1, 20, 40), end: at(1, 22, 0) }
    ] }
  ];
  const geometry = layoutTimetableRows(days);
  assert.deepEqual(geometry.rowStarts, [480, 540, 600, 1140, 1240]);
  assert.deepEqual(geometry.rowEnds, [570, 585, 645, 1225, 1320]);
  assert.deepEqual(geometry.breaksBefore, [false, false, false, true, false]);
  assert.deepEqual(geometry.days[0], [{ row: 0, span: 2 }, { row: 2, span: 1 }, { row: 3, span: 1 }]);
  assert.deepEqual(geometry.days[1], [{ row: 0, span: 1 }, { row: 1, span: 1 }, { row: 4, span: 1 }]);
});

test('staggered starts share a row and double periods keep their own span', () => {
  const mondayStart = Date.parse('2026-12-14T00:00:00+08:00');
  const at = (day, hour, minute) => mondayStart + day * 86400000 + (hour * 60 + minute) * 60000;
  const days = [
    { date: mondayStart, blocks: [
      { start: at(0, 7, 40), end: at(0, 8, 10) },
      { start: at(0, 8, 10), end: at(0, 8, 50) },
      { start: at(0, 9, 0), end: at(0, 9, 40) },
      { start: at(0, 9, 50), end: at(0, 10, 30) },
      { start: at(0, 10, 40), end: at(0, 12, 10) },
      { start: at(0, 14, 35), end: at(0, 15, 20) },
      { start: at(0, 19, 0), end: at(0, 20, 25) }
    ] },
    { date: at(1, 0, 0), blocks: [
      { start: at(1, 7, 40), end: at(1, 7, 55) },
      { start: at(1, 8, 0), end: at(1, 8, 40) },
      { start: at(1, 8, 50), end: at(1, 10, 20) },
      { start: at(1, 10, 30), end: at(1, 12, 0) },
      { start: at(1, 14, 35), end: at(1, 15, 20) },
      { start: at(1, 20, 40), end: at(1, 22, 0) }
    ] },
    { date: at(2, 0, 0), blocks: [
      { start: at(2, 9, 40), end: at(2, 10, 20) },
      { start: at(2, 10, 30), end: at(2, 11, 10) },
      { start: at(2, 11, 20), end: at(2, 12, 0) }
    ] }
  ];
  const geometry = layoutTimetableRows(days);
  assert.deepEqual(geometry.rowStarts, [460, 480, 530, 580, 630, 680, 875, 1140, 1240]);
  assert.deepEqual(geometry.breaksBefore, [false, false, false, false, false, false, true, true, false]);
  assert.deepEqual(geometry.days[0], [
    { row: 0, span: 1 }, { row: 1, span: 1 }, { row: 2, span: 1 }, { row: 3, span: 1 },
    { row: 4, span: 2 }, { row: 6, span: 1 }, { row: 7, span: 1 }
  ]);
  assert.deepEqual(geometry.days[1], [
    { row: 0, span: 1 }, { row: 1, span: 1 }, { row: 2, span: 2 },
    { row: 4, span: 2 }, { row: 6, span: 1 }, { row: 8, span: 1 }
  ]);
  assert.deepEqual(geometry.days[2], [{ row: 3, span: 1 }, { row: 4, span: 1 }, { row: 5, span: 1 }]);
});

test('ICS has exclusive all-day end, UTC instant, escaped text, stable UID and UTF-8 folding', () => {
  const entries = normalizeSchedule([
    { id: 'ID_SHOULD_NOT_APPEAR', name: '日程', beginTime: '2026-09-01', endTime: '2026-09-01 23:59:59', isAllDay: 1 },
    { id: 42, name: '课,程;一\\\r\nEND:VEVENT\r\n' + '学'.repeat(48), beginTime: '2026-09-02 08:15', endTime: '2026-09-02 09:00' }
  ]);
  const text = calendarText(entries);
  assert.ok(text.endsWith('END:VCALENDAR\r\n'));
  assert.equal(text.match(/\r\nEND:VEVENT\r\n/g).length, 2);
  assert.ok(!text.includes('ID_SHOULD_NOT_APPEAR'));
  assert.ok(text.includes('DTSTART;VALUE=DATE:20260901\r\nDTEND;VALUE=DATE:20260902'));
  assert.ok(text.includes('DTSTART:20260902T001500Z'));
  assert.ok(text.includes('SUMMARY:课\\,程\\;一\\\\\\nEND:VEVENT\\n'));
  assert.ok(text.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  assert.ok(text.replaceAll('\r\n ', '').includes('学'.repeat(48)));
  assert.deepEqual(text.match(/UID:.+/g), calendarText(entries, 1).match(/UID:.+/g));
});

test('scores preserve zero and grade-only entries, avoid confusing a missing total with 100', async t => {
  const calls = fixture(t, () => ({ studentSemesterDynamicScoreBasicDtos: [
    { subjectId: 2, classId: 3, subjectName: '甲', subjectScore: 0, subjectTotalScore: '75', updateDate: '2026-05-01T18:00:00Z' },
    { subjectId: 2, classId: 4, subjectName: '乙', subjectScore: '', subjectTotalScore: null, levelString: 'B', isInGrade: false }
  ] }));
  const [a, b] = await loadScores('2026');
  assert.equal(a.score, 0);
  assert.equal(a.total, 75);
  assert.equal(a.updated, '2026-05-02');
  assert.notEqual(a.id, b.id);
  assert.equal(b.score, null);
  assert.equal(b.total, null);
  assert.equal(b.level, 'B');
  assert.equal(b.included, false);
  assert.deepEqual(calls[0].query, { semesterId: '2026' });
  assert.equal(calls[0].options.method, 'GET');
});

test('history holds unique consecutive changes, caps growth and excludes names', () => {
  const row = { score: 0, total: 75, name: 'A', level: '' };
  let history = scoreHistory([], row, 1);
  history = scoreHistory(history, row, 2);
  assert.deepEqual(history, [{ score: 0, total: 75, level: '', at: 1 }]);
  for (let i = 1; i <= 45; i++) history = scoreHistory(history, { ...row, score: i }, 3 + i);
  assert.equal(history.length, 40);
  assert.equal(history[0].score, 6);
  assert.equal(history.at(-1).score, 45);
});

test('weighted GPA skips absent marks and zero weights while counting a genuine zero', () => {
  assert.deepEqual(estimateGpa([{ pct: null, units: 2 }]), { count: 0, average: null, gpa: null });
  const gpa = estimateGpa([{ pct: 93, units: 3 }, { pct: 0, units: 1 }, { pct: 80, units: 0 }]);
  assert.deepEqual(gpa, { count: 2, average: 69.75, gpa: 3 });
  assert.equal(estimateGpa([{ pct: 89.99, units: 1 }]).gpa, 3.3);
});

test('reverse exam calculator distinguishes reachable, secured and unreachable targets at arbitrary full marks', () => {
  assert.equal(requiredExamScore(91, 90, 20, 100).required, 86);
  assert.equal(requiredExamScore(80, 84, 30, 50).required, 46.67);
  assert.equal(requiredExamScore(90, 92, 20, 100).required, 100);
  assert.equal(requiredExamScore(100, 80, 20, 100).status, 'secured');
  assert.deepEqual(requiredExamScore(80, 85, 20, 100), { status: 'unreachable', required: null, best: 84 });
  assert.equal(requiredExamScore(null, 90, 100, 50).required, 45);
  assert.equal(requiredExamScore(null, 90, 40, 100), null);
  assert.equal(requiredExamScore(55, 90, 0, 100), null);
  assert.equal(requiredExamScore(55, null, 15, 100), null);
});

test('clear removes only the selected account across semesters', t => {
  const old = globalThis.localStorage;
  const keys = ['assosar-academic-1:22:a', 'assosar-academic-1:22:b', 'assosar-academic-1:222:a', 'draft'];
  globalThis.localStorage = { get length() { return keys.length; }, key: i => keys[i], removeItem(k) { keys.splice(keys.indexOf(k), 1); } };
  t.after(() => { globalThis.localStorage = old; });
  clearAcademic('22');
  assert.deepEqual(keys, ['assosar-academic-1:222:a', 'draft']);
});

test('attendance respects inclusion flags, avoids dividing by zero and refuses unknown counters', () => {
  const counts = { normalCount: 7, lateCount: 1, earlyLeaveCount: 1, absentCount: 1 };
  assert.equal(attendanceStats(counts).rate, 70);
  assert.equal(attendanceStats(counts, { late: true, early: false }).rate, 80);
  assert.equal(attendanceStats({ normalCount: 0, lateCount: 0, earlyLeaveCount: 0, absentCount: 0 }).rate, null);
  assert.throws(() => attendanceStats({ ...counts, absentCount: null }), /格式/);
});

test('attendance requests summary and detail read-only, preserves numeric state codes and rejects cross-subject responses', async t => {
  const semester = { begin: '2026-08-01', end: '2027-01-31' };
  const calls = fixture(t, path => {
    if (path.endsWith('/GetAttendanceStatistic')) return { includeEarlyInAttendance: true, includeLateInAttendance: false };
    if (path.endsWith('Detail')) return { totalCount: 1, list: [{ subjectId: 42, attendanceState: 5, isExcused: true, beginTime: '2026-09-01 10:00' }] };
    return [{ subjectId: 42, subjectName: '甲', normalCount: 1, lateCount: 1, earlyLeaveCount: 1, absentCount: 1 }];
  });
  const { courses } = await attendanceSummary(semester);
  assert.equal(courses[0].rate, 50);
  const result = await attendancePage(semester, courses[0].id, 1);
  assert.equal(result.rows[0].state, '状态 5');
  assert.equal(result.rows[0].excused, true);
  assert.equal(result.rows[0].time, Date.parse('2026-09-01T02:00:00Z'));
  await assert.rejects(attendancePage(semester, '43', 1), /格式/);
  assert.equal(calls[2].query.SubjectId, '42');
  assert.equal(calls[2].query['Page.PageIndex'], '1');
  assert.ok(calls.every(c => c.options.method === 'GET' && c.query.BeginTime === semester.begin));
});

test('attendance combines date and clock fields in UTC+8 without guessing unknown enum values', async t => {
  fixture(t, () => ({ totalCount: 1, list: [{ subjectId: 3, beginTime: '2026-12-16', beginAt: '09:05:00', endAt: '09:50:00' }] }));
  const { rows: [record] } = await attendancePage({ begin: '2026-09-01', end: '2027-01-31' }, 3, 1);
  assert.equal(record.time, Date.parse('2026-12-16T01:05:00Z'));
  assert.equal(record.end, Date.parse('2026-12-16T01:50:00Z'));
  assert.equal(record.state, '未标明状态');
});

test('optional attendance policy errors fall back to normal attendance share, but auth errors remain fatal', async t => {
  const old = globalThis.fetch;
  let status = 400;
  const semester = { begin: '2026-09-01', end: '2027-01-31' };
  globalThis.fetch = async url => url.includes('GetAttendanceStatistic')
    ? new Response('', { status }) : new Response(JSON.stringify({ state: 0, data: [
      { subjectId: 1, normalCount: 16, lateCount: 3, earlyLeaveCount: 0, absentCount: 1 }
    ] }));
  t.after(() => { globalThis.fetch = old; });
  const summary = await attendanceSummary(semester);
  assert.deepEqual(summary.policy, {});
  assert.equal(summary.courses[0].rate, 80);
  status = 401;
  await assert.rejects(attendanceSummary(semester), { code: 'auth' });
});
