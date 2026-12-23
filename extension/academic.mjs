// Read-only school views. Keep imports safe for the MV3 reminder worker.
import { request, currentSemester, deadlineTime, SchoolError } from './school.mjs';

const DAY = 86400000;
const CST = 8 * 3600000;
const weekdays = [...'一二三四五六日'];
const str = v => typeof v === 'string' ? v.trim() : '';
const value = v => typeof v === 'number' && Number.isFinite(v) ? v : /^-?\d+(?:\.\d+)?$/.test(str(v)) ? Number(v) : null;
const key = v => str(v) || (Number.isSafeInteger(v) ? String(v) : '');
const bool = v => [1, '1', true, 'true'].includes(v) ? true : [0, '0', false, 'false'].includes(v) ? false : null;
const invalid = () => new SchoolError('format', '校宝返回的记录格式无法识别，请到原页面核对。');
const formatted = v => Number(v.toFixed(2)).toString();
const local = t => new Date(t + CST).toISOString();
const day = t => local(t).slice(0, 10);
const clock = t => local(t).slice(11, 16);
const short = t => day(t).slice(5).replace('-', '/');
const midnight = t => Math.floor((t + CST) / DAY) * DAY - CST;

function schoolTime(raw) {
  if (typeof raw === 'number' || /^\/Date\(-?\d+(?:[+-]\d{4})?\)\/$/.test(str(raw))) {
    const n = typeof raw === 'number' ? raw : Number(raw.match(/-?\d+/)[0]);
    return +new Date(Math.abs(n) < 1e11 ? n * 1000 : n);
  }
  const s = str(raw).replace(/^(\d{4})\/(\d\d)\/(\d\d)/, '$1-$2-$3');
  return deadlineTime(/^\d{4}-\d\d-\d\d$/.test(s) ? s + 'T00:00:00' : s);
}

export function monday(offset = 0, now = Date.now()) {
  return midnight(now) + (offset * 7 - (new Date(now + CST).getUTCDay() + 6) % 7) * DAY;
}

export function normalizeSchedule(rows) {
  if (!Array.isArray(rows)) throw invalid();
  const entries = rows.map(r => {
    if (!r) throw invalid();
    let start = schoolTime(r.beginTime), end = schoolTime(r.endTime);
    const allDay = bool(r.isAllDay) === true;
    if (allDay && Number.isFinite(start)) {
      start = midnight(start);
      if (!Number.isFinite(end) || end <= start) end = start + DAY;
      else if (end !== midnight(end)) end = midnight(end) + DAY;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw invalid();
    const teacher = (Array.isArray(r.teacherList) ? r.teacherList : [r.teacherList])
      .map(t => str(t) || str(t?.name) || str(t?.teacherName) || str(t?.eName) || str(t?.teacherEName))
      .filter(Boolean).join('、');
    const name = str(r.name) || str(r.eName) || str(r.classInfo?.name) || '校园活动';
    const adjustment = key(r.rearrangementType);
    return {
      id: key(r.id) || name + '-' + start, name, start, end, teacher, allDay,
      place: str(r.playgroundName) || str(r.playgroundEName),
      adjustment: adjustment === '0' ? '' : adjustment, remark: str(r.remark)
    };
  });
  return entries.sort((a, b) => a.start - b.start || a.end - b.end);
}

export async function loadSchedule(weekOffset = 0) {
  const start = monday(weekOffset), until = start + 7 * DAY;
  const data = await request('/api/Schedule/ListScheduleByParent', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ beginTime: day(start) + ' 00:00:00', endTime: day(until - 1) + ' 23:59:59' })
  });
  return normalizeSchedule(data).filter(e => e.start < until && e.end > start);
}

export async function loadScores(semesterId) {
  const id = semesterId || (await currentSemester()).id;
  const data = await request('/api/DynamicScore/GetStuSemesterDynamicScore', { query: { semesterId: id } });
  const rows = data?.studentSemesterDynamicScoreBasicDtos;
  if (!Array.isArray(rows)) throw invalid();
  return rows.map(r => {
    const name = str(r?.subjectName) || str(r?.subjectEName) || str(r?.className) || str(r?.classEName);
    if (!name) throw invalid();
    const stamp = schoolTime(r.updateDate);
    return {
      id: JSON.stringify([key(r.subjectId) || 'name-' + hash(name), key(r.classId)]),
      name, score: value(r.subjectScore), total: value(r.subjectTotalScore),
      level: str(r.levelString), updated: Number.isFinite(stamp) ? day(stamp) : '',
      included: bool(r.isInGrade) !== false
    };
  });
}

// RFC 5545 uses octets, not JS characters, to limit physical lines.
function fold(line) {
  const enc = new TextEncoder();
  let bytes = 0, result = '';
  for (const ch of line) {
    const len = enc.encode(ch).length;
    if (bytes + len > 75) { result += '\r\n '; bytes = 1; }
    result += ch;
    bytes += len;
  }
  return result;
}
function hash(s) {
  let n = 2166136261;
  for (const c of s) n = Math.imul(n ^ c.codePointAt(0), 16777619);
  return n >>> 0;
}
export function calendarText(entries, now = Date.now()) {
  const escape = text => str(text).replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n')
    .replace(/([;,])/g, '\\$1').replace(/[\x00-\x1f\x7f]/g, '');
  const utc = time => new Date(time).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'CALSCALE:GREGORIAN', 'PRODID:-//Assosar//Weekly Schedule//ZH'];
  for (const e of entries) {
    const date = t => e.allDay ? ';VALUE=DATE:' + day(t).replaceAll('-', '') : ':' + utc(t);
    lines.push('BEGIN:VEVENT', `UID:${hash(String(e.id) + e.name)}-${e.start}@assosar.local`, 'DTSTAMP:' + utc(now),
      'DTSTART' + date(e.start), 'DTEND' + date(e.end), 'SUMMARY:' + escape(e.name));
    if (e.place) lines.push('LOCATION:' + escape(e.place));
    if (e.teacher) lines.push('DESCRIPTION:' + escape(e.teacher));
    lines.push('END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

// Never put names, account tokens or draft content in this store. Keys isolate users and semesters.
const prefix = account => 'assosar-academic-1:' + encodeURIComponent(account) + ':';
function readLocal(account, semester) {
  try {
    const data = JSON.parse(localStorage.getItem(prefix(account) + semester));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* Non-persistent sessions still support calculations. */ }
  return {};
}
function saveLocal(account, semester, changes) {
  if (!account || !semester) return false;
  try {
    localStorage.setItem(prefix(account) + semester, JSON.stringify({ ...readLocal(account, semester), ...changes }));
    return true;
  } catch { return false; }
}
export function clearAcademic(account) {
  if (!account) return;
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k?.startsWith(prefix(account))) localStorage.removeItem(k);
  }
}

// One point per observed change. A refresh without new marks must not erase the last delta.
export function scoreHistory(old, current, now = Date.now()) {
  const history = (Array.isArray(old) ? old : []).filter(p => p && Number.isSafeInteger(p.at) && Math.abs(p.at) < 8.64e15 - CST &&
    (p.score === null || Number.isFinite(p.score)) && (p.total === null || Number.isFinite(p.total)));
  const last = history.at(-1);
  const { score, total, level } = current;
  if (score !== null || level) {
    if (!last || last.score !== score || last.total !== total || last.level !== level) {
      history.push({ at: now, score, total, level });
    }
  }
  return history.slice(-40);
}
function percentage(r) {
  return Number.isFinite(r.score) && r.total > 0 ? 100 * r.score / r.total : null;
}
const scale = [[93,4], [90,3.7], [87,3.3], [83,3], [80,2.7], [77,2.3], [73,2], [70,1.7], [67,1.3], [63,1], [60,0.7]];
export function estimateGpa(rows) {
  let weight = 0, sum = 0, points = 0, count = 0;
  for (const { pct, units } of rows) {
    if (!Number.isFinite(pct) || pct < 0 || !Number.isFinite(units) || units <= 0) continue;
    weight += units;
    sum += pct * units;
    points += (scale.find(([min]) => pct >= min)?.[1] ?? 0) * units;
    count++;
  }
  return { average: weight ? sum / weight : null, gpa: weight ? points / weight : null, count };
}

// Weight is the next assessment's share of the final mark, not the course's GPA credit weight.
export function requiredExamScore(current, target, weight, full) {
  if (![target, weight, full].every(Number.isFinite) || target < 0 || target > 100 ||
      weight <= 0 || weight > 100 || full <= 0 || (weight < 100 && (!Number.isFinite(current) || current < 0))) return null;
  const fraction = weight / 100;
  const fixed = weight === 100 ? 0 : current * (1 - fraction);
  const best = fixed + weight;
  const needed = (target - fixed) / weight * full;
  if (target > best + 1e-9) return { status: 'unreachable', required: null, best };
  // Round upward to the next hundredth, discounting floating-point noise at exact boundaries.
  const required = Math.max(0, Math.ceil(needed * 100 - 1e-8) / 100);
  return { status: required ? 'reachable' : 'secured', required, best };
}

// Local threshold calculations use the course summary counts, never undocumented state codes.
export function attendanceStats(row, policy = {}) {
  const [normal, late, early, absent] = ['normalCount', 'lateCount', 'earlyLeaveCount', 'absentCount'].map(k => value(row?.[k]));
  if (![normal, late, early, absent].every(n => Number.isSafeInteger(n) && n >= 0)) throw invalid();
  const total = normal + late + early + absent;
  const attended = normal + (policy.late ? late : 0) + (policy.early ? early : 0);
  return { normal, late, early, absent, total, rate: total ? attended * 100 / total : null };
}

export async function attendanceSummary(semester) {
  const query = { BeginTime: semester.begin, EndTime: semester.end };
  const [data, summary] = await Promise.all([
    request('/api/Attendance/GetSubjectAttendanceStatistic', { query }),
    request('/api/Attendance/GetAttendanceStatistic', { query: { ...query, AttendanceType: 1 } }).catch(error => {
      if (error.code === 'auth') throw error;
      return null;
    })
  ]);
  if (!Array.isArray(data)) throw invalid();
  const late = bool(summary?.includeLateInAttendance), early = bool(summary?.includeEarlyInAttendance);
  const policy = late != null && early != null ? { late, early } : {};
  const courses = data.map(r => {
    if (!key(r?.subjectId)) throw invalid();
    return { id: key(r.subjectId), name: str(r.subjectName) || str(r.subjectEName) || '未命名课程', ...attendanceStats(r, policy) };
  });
  return { policy, courses };
}

// Some school responses represent the date and clock in separate fields.
function attendanceTimes(row, semester) {
  const begin = schoolTime(semester.begin), end = schoolTime(semester.end) + DAY;
  const valid = n => Number.isFinite(n) && n >= begin && n < end;
  const starts = [row.beginAt, row.beginTime], ends = [row.endAt, row.endTime];
  const dates = [...starts, row.attendanceTime].map(schoolTime).filter(valid);
  if (!dates.length) return {};
  function combine(parts) {
    const full = parts.map(schoolTime).find(n => valid(n) && midnight(n) !== n);
    if (full !== undefined) return full;
    const time = parts.map(str).find(s => /^\d{2}:\d{2}(?::\d{2})?$/.test(s));
    if (time) {
      const combined = schoolTime(day(dates[0]) + 'T' + time);
      if (valid(combined)) return combined;
    }
    return parts.map(schoolTime).find(valid);
  }
  return { time: combine(starts) ?? dates[0], end: combine(ends) };
}

export async function attendancePage(semester, subjectId, index) {
  const data = await request('/api/Attendance/GetSubjectAttendanceDetail', { query: {
    BeginTime: semester.begin, EndTime: semester.end, SubjectId: subjectId,
    'Page.PageIndex': index, 'Page.PageSize': 80
  } });
  if (!Array.isArray(data?.list)) throw invalid();
  const total = value(data.totalCount);
  if (total === null || total < 0 || !Number.isSafeInteger(total)) throw invalid();
  const rows = data.list.map(r => {
    if (!r || (key(r.subjectId) && key(r.subjectId) !== key(subjectId))) throw invalid();
    const state = key(r.attendanceState);
    return { ...attendanceTimes(r, semester), state: /^\d+$/.test(state) ? '状态 ' + state : state || '未标明状态',
      excused: bool(r.isExcused) === true };
  });
  return { total, rows };
}

// All school text is inserted as text nodes.
function el(tag, cls = '', text = '') {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== '') node.textContent = text;
  return node;
}
function group(cls, ...children) {
  const node = el('div', cls);
  node.append(...children);
  return node;
}
const note = text => el('span', 'ac-note', text);
const heading = text => el('h3', 'ac-heading', text);
const row = (...nodes) => group('ac-row', ...nodes);
const panel = (...nodes) => group('ac-panel', ...nodes);
const bar = (...nodes) => group('ac-bar', ...nodes);
function action(label, fn, cls) {
  const button = el('button', cls, label);
  button.type = 'button';
  button.addEventListener('click', fn);
  return button;
}
function numberInput(label, initial, min, max) {
  const field = el('input', 'ac-number');
  field.type = 'number';
  field.min = min;
  field.max = max;
  field.step = 'any';
  field.value = initial;
  field.setAttribute('aria-label', label);
  return field;
}
function stat(label, value) {
  return group('ac-stat', note(label), el('strong', '', value));
}
function message(node, text, retry) {
  const box = group('ac-message', note(text));
  box.setAttribute('role', 'status');
  if (retry) box.append(action('重新加载', retry));
  node.replaceChildren(box);
}
function errorText(error) {
  return error instanceof SchoolError ? error.message : '暂时无法读取，请重试或在校宝原页查看。';
}

const BLOCK_H = 68;   // one single-period course block, excluding the adjustable gap
const ROW_GAP = 14;   // extra blank band between morning/afternoon and afternoon/evening
const BREAK_MIN = 60; // a gap of at least this many minutes counts as a major break
const ROW_MATCH_MIN = 15; // shifted start times (e.g. Monday 08:10 vs 08:00) share one row
const MERGE_GAP = 20 * 60000; // short breaks inside a double period still count as one block
const CHIP_GAP_KEY = 'assosar-schedule-gap-v1';
const CHIP_GAP_DEFAULT = 4, CHIP_GAP_MAX = 12;

function interfaceFontScale() {
  if (typeof getComputedStyle !== 'function' || typeof document === 'undefined') return 1;
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-font-scale'));
  return Number.isFinite(value) && value > 0 ? Math.min(1.6, Math.max(0.75, value)) : 1;
}

function loadChipGap() {
  try {
    const raw = localStorage.getItem(CHIP_GAP_KEY);
    if (raw == null) return CHIP_GAP_DEFAULT;
    const value = Math.round(Number(raw));
    return Number.isFinite(value) ? Math.min(CHIP_GAP_MAX, Math.max(0, value)) : CHIP_GAP_DEFAULT;
  } catch { return CHIP_GAP_DEFAULT; }
}
function saveChipGap(value) {
  try { localStorage.setItem(CHIP_GAP_KEY, String(value)); } catch { /* storage may be unavailable */ }
}

// The school labels sections like "[1] TOEFL Reading"; the subject is the name without that tag.
export function subjectName(name) {
  const text = str(name);
  const clean = text.replace(/^(?:(?:\[[^\]]*\]|【[^】]*】)\s*)+/u, '').trim();
  return clean || text;
}

// Join consecutive sessions of the same subject into one block, allowing the short
// break between periods and aggregating their details.
export function mergeDaySchedule(entries, dayStart) {
  const dayEnd = dayStart + DAY;
  const items = entries
    .filter(e => !e.allDay && e.start < dayEnd && e.end > dayStart)
    .map(e => ({ ...e, start: Math.max(e.start, dayStart), end: Math.min(e.end, dayEnd) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const item of items) {
    const last = merged.at(-1);
    if (last && item.start - last.end <= MERGE_GAP &&
        subjectName(last.name) === subjectName(item.name)) {
      last.end = Math.max(last.end, item.end);
      last.parts.push(item);
      last.name = subjectName(last.name);
    } else {
      merged.push({ ...item, parts: [item] });
    }
  }
  return merged;
}

// Place overlapping blocks side by side: one lane per concurrent block in an overlap cluster.
function layoutLanes(blocks) {
  const sorted = [...blocks].sort((a, b) => a.start - b.start || a.end - b.end);
  let index = 0;
  while (index < sorted.length) {
    let end = sorted[index].end, last = index;
    while (last + 1 < sorted.length && sorted[last + 1].start < end) {
      last++;
      end = Math.max(end, sorted[last].end);
    }
    const cluster = sorted.slice(index, last + 1), laneEnds = [];
    for (const block of cluster) {
      let lane = laneEnds.findIndex(edge => edge <= block.start);
      if (lane < 0) { lane = laneEnds.length; laneEnds.push(0); }
      laneEnds[lane] = block.end;
      block.lane = lane;
    }
    for (const block of cluster) block.lanes = laneEnds.length;
    index = last + 1;
  }
  return sorted;
}

// Compress a week into equal-height period rows: nearby start times from different
// days share a row, long breaks (lunch, after school) are flagged via breaksBefore,
// and a block spanning another period keeps that span so columns remain comparable.
export function layoutTimetableRows(days) {
  const points = [];
  days.forEach((day, dayIndex) => day.blocks.forEach((block, blockIndex) => {
    points.push({
      dayIndex, blockIndex,
      start: Math.round((block.start - day.date) / 60000),
      end: Math.round((block.end - day.date) / 60000)
    });
  }));
  const minutes = [...new Set(points.map(point => point.start))].sort((a, b) => a - b);
  const rowStarts = [], rowLatest = [], rowOf = new Map();
  for (const minute of minutes) {
    const last = rowStarts.length - 1;
    if (last >= 0 && minute - rowLatest[last] <= ROW_MATCH_MIN) {
      rowLatest[last] = minute;
    } else {
      rowStarts.push(minute);
      rowLatest.push(minute);
    }
    rowOf.set(minute, rowStarts.length - 1);
  }
  const rowEnds = rowStarts.slice();
  const rows = days.map(day => day.blocks.map(() => null));
  for (const point of points) {
    const row = rowOf.get(point.start);
    let span = 1;
    while (row + span < rowStarts.length && rowLatest[row + span] < point.end) span++;
    rows[point.dayIndex][point.blockIndex] = { row, span };
    for (let index = row; index < row + span; index++) {
      rowEnds[index] = Math.max(rowEnds[index], point.end);
    }
  }
  const breaksBefore = rowStarts.map((start, index) =>
    index > 0 && start - rowEnds[index - 1] >= BREAK_MIN);
  return { rowStarts, rowEnds, breaksBefore, days: rows };
}

function schedule(root, ctx, alive) {
  let offset = 0, ticket = 0, timer;
  let stopPreview = () => {};
  let gap = loadChipGap();
  root.style.setProperty('--ac-gap', gap + 'px');
  let listMode = root.clientWidth > 0 && root.clientWidth < 820;
  let narrow = listMode, observer = null;
  const onResize = () => {
    if (!root.clientWidth) return;
    const next = root.clientWidth < 820;
    if (next === narrow) return;
    narrow = next;
    listMode = next;
    reload(false);
  };
  const reload = async force => {
    clearInterval(timer);
    stopPreview();
    const id = ++ticket, base = monday(offset);
    const current = () => alive() && id === ticket;
    const title = heading(`${day(base).slice(0, 4)} 年  ${short(base)} – ${short(base + 6 * DAY)}`);
    const move = step => { offset = step === 0 ? 0 : offset + step; reload(false); };
    const prev = action('‹', () => move(-1), 'ac-chevron');
    const next = action('›', () => move(1), 'ac-chevron');
    prev.setAttribute('aria-label', '上一周');
    next.setAttribute('aria-label', '下一周');
    const mode = action(listMode ? '周视图' : '列表', () => { listMode = !listMode; reload(false); });
    const include = el('input');
    include.type = 'checkbox';
    const includeLabel = el('label', 'check');
    includeLabel.append(include, '导出时含待交作业');
    const gapInput = el('input');
    gapInput.type = 'range';
    gapInput.min = '0'; gapInput.max = String(CHIP_GAP_MAX); gapInput.step = '1';
    gapInput.value = String(gap);
    gapInput.setAttribute('aria-label', '课程块间隙');
    const gapOut = el('output', '', gap + 'px');
    const gapLabel = el('label', 'ac-gap');
    gapLabel.append(document.createTextNode('间隙'), gapInput, gapOut);
    gapLabel.hidden = listMode;
    gapInput.addEventListener('input', () => {
      gap = Math.min(CHIP_GAP_MAX, Math.max(0, Math.round(Number(gapInput.value) || 0)));
      root.style.setProperty('--ac-gap', gap + 'px');
      gapOut.textContent = gap + 'px';
      gapInput.setAttribute('aria-valuetext', gap + ' px');
      saveChipGap(gap);
    });
    const download = action('导出课表 .ics', () => {
      const events = include.checked ? [...entries, ...tasks.map(t => ({
        id: 'task-' + t.id, start: t.start, end: t.start + 60000, name: '截止 · ' + t.name
      }))] : entries;
      const url = URL.createObjectURL(new Blob([calendarText(events)], { type: 'text/calendar;charset=utf-8' }));
      const link = el('a');
      link.download = 'Assosar-' + day(base) + '.ics';
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
    download.disabled = true;
    const body = group('ac-stack');
    root.replaceChildren(bar(row(title, row(prev, action('本周', () => move(0)), next)),
      row(mode, action('刷新', () => reload(true)), gapLabel, includeLabel, download)), body);
    message(body, '正在读取本周课程…');
    let entries;
    try {
      entries = await ctx.week(offset, force);
    } catch (e) {
      if (current()) message(body, errorText(e), () => reload(true));
      return;
    }
    if (!current()) return;
    download.disabled = !entries.length;
    const tasks = ctx.items.filter(t => t.learningTaskState === 2)
      .map(t => ({ ...t, start: deadlineTime(t.endTime), task: true }))
      .filter(t => t.start >= base && t.start < base + 7 * DAY)
      .sort((a, b) => a.start - b.start);
    include.disabled = tasks.length === 0;
    include.onchange = () => { download.disabled = !entries.length && !(include.checked && tasks.length); };
    const days = weekdays.map((w, i) => {
      const date = base + i * DAY;
      const all = entries.filter(e => e.start < date + DAY && e.end > date);
      return { date, label: '周' + w, courses: all.filter(e => !e.allDay), extras: [
        ...all.filter(e => e.allDay), ...tasks.filter(t => midnight(t.start) === date)
      ] };
    });
    const today = midnight(Date.now());
    const focus = group('ac-focus'), board = group('ac-board');
    const timed = entries.filter(e => !e.allDay);
    const chips = new Map();
    const partsOf = e => e.parts ?? [e];
    const placesOf = e => [...new Set(partsOf(e).map(p => p.place).filter(Boolean))];
    const teachersOf = e => [...new Set(partsOf(e).map(p => p.teacher).filter(Boolean))];
    const adjustmentsOf = e => [...new Set(partsOf(e).map(p => p.adjustment).filter(Boolean))];
    const remarksOf = e => [...new Set(partsOf(e).map(p => p.remark).filter(Boolean))];
    // Floating preview lives on document.body so view transforms, scroll
    // containers and narrow timetable columns cannot clip or reposition it.
    const popover = group('ac-course-popover');
    popover.id = 'ac-course-popover';
    popover.hidden = true;
    popover.setAttribute('role', 'tooltip');
    popover.setAttribute('aria-label', '课程详情');
    const popTitle = el('strong', 'ac-pop-title');
    const popClose = el('button', 'ac-pop-close', '×');
    popClose.type = 'button';
    popClose.setAttribute('aria-label', '关闭课程预览');
    const popBody = group('ac-pop-body');
    const popHead = group('ac-pop-head');
    popHead.append(popTitle, popClose);
    popover.append(popHead, popBody);
    let previewChip = null, previewPinned = false, previewHoverTimer = 0, previewHideTimer = 0;
    function fillPreview(e) {
      const parts = partsOf(e);
      const weekday = '周' + weekdays[(new Date(e.start + CST).getUTCDay() + 6) % 7];
      const when = group('ac-pop-when');
      when.append(el('strong', '', e.allDay ? '全天' : clock(e.start) + ' – ' + clock(e.end)),
        el('span', '', short(e.start) + ' · ' + weekday + (parts.length > 1 ? ' · 连堂 ' + parts.length + ' 节' : '')));
      popBody.replaceChildren(when);
      const places = placesOf(e), teachers = teachersOf(e);
      if (places.length || teachers.length) {
        const facts = group('ac-pop-facts');
        for (const [label, list] of [['地点', places], ['教师', teachers]]) {
          if (!list.length) continue;
          const fact = group('ac-pop-fact');
          fact.append(el('span', '', label), el('strong', '', list.join(' / ')));
          facts.append(fact);
        }
        popBody.append(facts);
      }
      if (parts.length > 1) {
        popBody.append(el('p', 'ac-pop-parts', '连堂：' + parts.map(p =>
          clock(p.start) + '–' + clock(p.end) + (places.length > 1 && p.place ? ' · ' + p.place : '')).join('、')));
      }
      for (const mark of adjustmentsOf(e)) popBody.append(el('p', 'ac-pop-warn', '调课标记 ' + mark + '，具体安排请以校宝为准。'));
      for (const remark of remarksOf(e)) popBody.append(el('p', 'ac-pop-remark', remark));
    }
    function placePreview() {
      if (popover.hidden || !previewChip) return;
      const rect = previewChip.getBoundingClientRect();
      if (!previewChip.isConnected || rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth) {
        closePreview();
        return;
      }
      const margin = 10, gap = 8;
      const width = popover.offsetWidth, height = popover.offsetHeight;
      let left = rect.left + rect.width / 2 - width / 2;
      left = Math.max(margin, Math.min(left, innerWidth - width - margin));
      let top = rect.bottom + gap;
      if (top + height > innerHeight - margin) {
        const above = rect.top - gap - height;
        top = above >= margin ? above : Math.max(margin, innerHeight - height - margin);
      }
      popover.style.left = Math.round(left) + 'px';
      popover.style.top = Math.round(top) + 'px';
    }
    function openPreview(e, b, pinned) {
      clearTimeout(previewHoverTimer);
      clearTimeout(previewHideTimer);
      if (previewChip && previewChip !== b) {
        previewChip.removeAttribute('aria-describedby');
        previewChip.setAttribute('aria-expanded', 'false');
      }
      if (previewChip !== b || popover.hidden) fillPreview(e);
      previewChip = b;
      previewPinned = pinned;
      b.setAttribute('aria-describedby', popover.id);
      b.setAttribute('aria-expanded', 'true');
      popover.hidden = false;
      placePreview();
    }
    function closePreview(restore = false) {
      clearTimeout(previewHoverTimer);
      clearTimeout(previewHideTimer);
      if (previewChip) {
        previewChip.removeAttribute('aria-describedby');
        previewChip.setAttribute('aria-expanded', 'false');
        if (restore) previewChip.focus({ preventScroll: true });
      }
      previewChip = null;
      previewPinned = false;
      popover.hidden = true;
    }
    function scheduleHide(delay = 170) {
      clearTimeout(previewHideTimer);
      previewHideTimer = setTimeout(() => { if (!previewPinned) closePreview(); }, delay);
    }
    function attachPreview(e, b) {
      b.setAttribute('aria-haspopup', 'true');
      b.setAttribute('aria-expanded', 'false');
      b.addEventListener('pointerenter', event => {
        if (event.pointerType && event.pointerType !== 'mouse') return;
        clearTimeout(previewHideTimer);
        if (!popover.hidden && previewPinned) return;
        clearTimeout(previewHoverTimer);
        previewHoverTimer = setTimeout(() => openPreview(e, b, false), 140);
      });
      b.addEventListener('pointerleave', () => {
        clearTimeout(previewHoverTimer);
        if (!previewPinned) scheduleHide();
      });
      b.addEventListener('focus', () => {
        if (typeof b.matches === 'function' && b.matches(':focus-visible')) openPreview(e, b, false);
      });
      b.addEventListener('blur', () => { if (!previewPinned) scheduleHide(100); });
    }
    const onPreviewPointerDown = event => {
      if (popover.hidden) return;
      if (popover.contains(event.target) || (previewChip && previewChip.contains(event.target))) return;
      closePreview();
    };
    const onPreviewKeyDown = event => {
      if (event.key !== 'Escape' || popover.hidden) return;
      event.stopPropagation();
      closePreview(true);
    };
    const onPreviewViewportChange = () => { if (!popover.hidden) placePreview(); };
    popClose.addEventListener('click', () => closePreview(true));
    popover.addEventListener('pointerenter', () => { clearTimeout(previewHideTimer); });
    popover.addEventListener('pointerleave', () => { if (!previewPinned) scheduleHide(); });
    document.addEventListener('pointerdown', onPreviewPointerDown, true);
    document.addEventListener('keydown', onPreviewKeyDown);
    window.addEventListener('resize', onPreviewViewportChange);
    window.addEventListener('scroll', onPreviewViewportChange, true);
    document.body.append(popover);
    stopPreview = () => {
      closePreview();
      document.removeEventListener('pointerdown', onPreviewPointerDown, true);
      document.removeEventListener('keydown', onPreviewKeyDown);
      window.removeEventListener('resize', onPreviewViewportChange);
      window.removeEventListener('scroll', onPreviewViewportChange, true);
      popover.remove();
    };
    function chip(e) {
      if (e.task) {
        const b = action('', () => ctx.openTask(e.id), 'ac-chip ac-due');
        b.append(el('small', '', clock(e.start) + ' 截止'), el('b', '', e.name));
        return b;
      }
      const b = action('', () => {
        if (!popover.hidden && previewPinned && previewChip === b) closePreview();
        else openPreview(e, b, true);
      }, 'ac-chip ac-tone-' + (hash(e.name) % 5));
      attachPreview(e, b);
      const places = placesOf(e).join(' / '), teachers = teachersOf(e).join(' / ');
      b.setAttribute('aria-label', [
        e.allDay ? '全天' : clock(e.start) + ' – ' + clock(e.end), e.name, places, teachers,
        ...adjustmentsOf(e).map(mark => '调课标记 ' + mark)
      ].filter(Boolean).join('，'));
      b.append(el('small', '', e.allDay ? '全天' : clock(e.start) + ' – ' + clock(e.end)), el('b', '', e.name));
      if (places) b.append(el('span', '', places));
      if (teachers) b.append(el('span', '', teachers));
      const marks = adjustmentsOf(e);
      if (marks.length) b.append(el('em', '', '调课标记 ' + marks.join('、')));
      if (!e.allDay) chips.set(b, e);
      return b;
    }
    const header = d => group('ac-day' + (d.date === today ? ' ac-today' : ''), note(d.label), el('strong', '', short(d.date)));
    let marker, axis = null;
    body.replaceChildren(focus);
    focus.hidden = offset !== 0;
    if (!entries.length) body.append(note('校宝没有返回这一周的课程。'));
    if (listMode) {
      for (const d of days) {
        const events = [...d.extras, ...mergeDaySchedule(d.courses, d.date)].sort((a, b) => a.start - b.start);
        const card = group('ac-agenda', header(d), group('ac-agenda-events', ...events.map(chip)));
        if (!events.length) card.lastChild.append(note('暂无安排'));
        body.append(card);
      }
    } else {
      // Trim empty leading/trailing day columns so a normal school week does not waste two empty columns.
      const present = d => d.courses.length > 0 || d.extras.length > 0;
      const first = days.findIndex(present), last = days.findLastIndex(present);
      const shown = first < 0 ? [] : days.slice(first, last + 1);
      if (shown.length) {
        const mergedDays = shown.map(d => ({ ...d, blocks: mergeDaySchedule(d.courses, d.date) }));
        const geometry = layoutTimetableRows(mergedDays);
        const scale = interfaceFontScale();
        const blockH = Math.round(BLOCK_H * scale);
        const rowGap = Math.round(ROW_GAP * scale);
        const rows = geometry.rowStarts.length, pad = 10;
        const rowTops = [], rowGaps = [];
        let cursor = pad;
        for (let index = 0; index < rows; index++) {
          const extra = index > 0 && geometry.breaksBefore[index] ? rowGap : 0;
          rowGaps[index] = extra;
          cursor += extra;
          rowTops[index] = cursor;
          cursor += blockH;
        }
        const baseHeight = rows ? cursor + pad : 0;
        const height = rows ? `calc(${baseHeight}px + ${rows - 1} * var(--ac-gap))` : '0px';
        const columns = '60px repeat(' + shown.length + ', minmax(104px, 1fr))';
        board.style.gridTemplateColumns = columns;
        board.style.maxWidth = (60 + shown.length * 260) + 'px';
        board.style.marginInline = 'auto';
        board.append(group('ac-day', note('东八区')), ...shown.map(header));
        if (shown.some(d => d.extras.length)) {
          board.append(group('ac-slot', note('全天'), note('待交')),
            ...shown.map(d => group('ac-cell ac-extras', ...d.extras.map(chip))));
        }
        if (rows) {
          const grid = group('ac-timegrid'), times = group('ac-times'), layer = group('ac-days');
          grid.style.gridTemplateColumns = columns;
          times.style.height = layer.style.height = height;
          layer.style.gridTemplateColumns = 'repeat(' + shown.length + ', minmax(0, 1fr))';
          geometry.rowStarts.forEach((minute, index) => {
            const label = el('span', '', clock(base + minute * 60000));
            label.style.top = `calc(${rowTops[index] + 2}px + ${index} * var(--ac-gap))`;
            times.append(label);
          });
          for (let index = 1; index < rows; index++) {
            const line = el('i', 'ac-hourline');
            line.style.top = `calc(${rowTops[index]}px + ${index} * var(--ac-gap))`;
            layer.append(line);
          }
          mergedDays.forEach((d, dayIndex) => {
            const column = group('ac-daycol' + (d.date === today ? ' ac-current-col' : ''));
            const spots = new Map(d.blocks.map((block, index) => [block, geometry.days[dayIndex][index]]));
            for (const e of layoutLanes(d.blocks)) {
              const spot = spots.get(e);
              const b = chip(e);
              if (spot.span > 1) b.classList.add('ac-multi');
              const spanGap = rowGaps.slice(spot.row + 1, spot.row + spot.span)
                .reduce((sum, gap) => sum + gap, 0);
              b.style.top = `calc(${rowTops[spot.row]}px + ${spot.row} * var(--ac-gap))`;
              b.style.height = `calc(${spot.span * blockH + spanGap}px + ${spot.span - 1} * var(--ac-gap))`;
              const share = 100 / e.lanes;
              b.style.left = e.lanes > 1
                ? `calc(${e.lane * share}% + var(--ac-gap) * 0.5)`
                : 'calc(var(--ac-gap) * 0.5)';
              b.style.width = e.lanes > 1 ? `calc(${share}% - var(--ac-gap))` : 'calc(100% - var(--ac-gap))';
              column.append(b);
            }
            layer.append(column);
          });
          marker = group('ac-now', el('span'));
          marker.hidden = true;
          layer.append(marker);
          grid.append(times, layer);
          board.append(grid);
          axis = { shown, pad, rowH: blockH, rowTops, rowStarts: geometry.rowStarts, rowEnds: geometry.rowEnds };
        }
        body.append(group('ac-scroll', board));
      }
    }
    body.append(note('点击课程查看备注。橙色为未交作业，可直接打开。导出的日历包含所选周的课程、活动及其地点、教师信息。'));
    if (offset !== 0) return;
    const label = note(''), titleLive = heading(''), remaining = el('strong', 'ac-countdown');
    const progress = el('progress');
    progress.setAttribute('aria-label', '本节课进度');
    focus.append(group('ac-live', label, titleLive), remaining, progress);
    function update() {
      const now = Date.now();
      if (today !== midnight(now)) { reload(true); return; }
      const active = timed.find(e => e.start <= now && now < e.end);
      const course = active || timed.find(e => e.start > now);
      label.textContent = active ? '正在上课' : course ? '下一节  ·  ' + short(course.start) : '本周';
      titleLive.textContent = course ? [course.name, course.place, clock(course.start) + ' – ' + clock(course.end)].filter(Boolean).join('  ·  ') : '没有更多已排课程';
      progress.hidden = !active;
      if (active) progress.value = (now - active.start) / (active.end - active.start);
      const minutes = course ? Math.ceil(((active ? course.end : course.start) - now) / 60000) : 0;
      const duration = minutes >= 1440 ? Math.floor(minutes / 1440) + ' 天 ' + Math.floor(minutes % 1440 / 60) + ' 小时'
        : (minutes >= 60 ? Math.floor(minutes / 60) + ' 小时 ' : '') + (minutes % 60) + ' 分钟';
      remaining.textContent = course ? '距' + (active ? '下' : '上') + '课 ' + duration : '';
      for (const [b, e] of chips) b.classList.toggle('ac-current', now >= e.start && now < e.end);
      if (marker && axis) {
        // Rows have equal height and may be separated by blank break bands; use rowTops.
        const m = (now - today) / 60000;
        let row = -1;
        for (let index = 0; index < axis.rowStarts.length; index++) {
          if (axis.rowStarts[index] > m) break;
          row = index;
        }
        const visible = row >= 0 && m < axis.rowEnds[row] && axis.shown.some(d => d.date === today);
        marker.hidden = !visible;
        if (visible) {
          const from = axis.rowStarts[row];
          const next = row + 1 < axis.rowStarts.length ? axis.rowStarts[row + 1] : axis.rowEnds[row];
          const to = Math.max(from + 1, Math.min(axis.rowEnds[row], next));
          const fraction = Math.min(1, Math.max(0, (m - from) / (to - from)));
          marker.style.top = `calc(${axis.rowTops[row] + fraction * axis.rowH}px + ${row} * var(--ac-gap))`;
          marker.firstChild.textContent = clock(now);
        }
      }
    }
    update();
    timer = setInterval(update, 15000);
  };
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(onResize);
    observer.observe(root);
  }
  window.addEventListener('resize', onResize);
  reload(false);
  return () => {
    ticket++;
    clearInterval(timer);
    stopPreview();
    observer?.disconnect();
    window.removeEventListener('resize', onResize);
  };
}

function sparkline(points, name) {
  const values = points.map(percentage).filter(Number.isFinite);
  if (values.length < 2) return note('待积累');
  const ns = 'http://www.w3.org/2000/svg';
  const graph = document.createElementNS(ns, 'svg');
  graph.setAttribute('viewBox', '0 0 112 34');
  graph.setAttribute('role', 'img');
  graph.setAttribute('aria-label', name + '近期百分比 ' + values.map(formatted).join('，'));
  const min = Math.min(...values) - 1, max = Math.max(...values) + 1;
  const coords = values.map((p, i) => [4 + i * 104 / (values.length - 1), 30 - 26 * (p - min) / (max - min)]);
  const line = document.createElementNS(ns, 'polyline');
  line.setAttribute('points', coords.map(p => p.join(',')).join(' '));
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', 'currentColor');
  line.setAttribute('stroke-linejoin', 'round');
  line.setAttribute('stroke-width', '2');
  const end = document.createElementNS(ns, 'circle');
  end.setAttribute('cx', coords.at(-1)[0]);
  end.setAttribute('cy', coords.at(-1)[1]);
  end.setAttribute('r', 3);
  end.setAttribute('fill', 'currentColor');
  graph.append(line, end);
  return graph;
}
function scoreLabel(r) {
  const mark = r.score == null ? '' : String(r.score) + (r.total > 0 ? ' / ' + r.total : '');
  return [mark, str(r.level)].filter(Boolean).join('  ·  ') || '暂无成绩';
}
function scoreDelta(points, current) {
  const past = points.at(-2);
  if (!past || current.score == null || past.score == null) return note(past ? '—' : '首次记录');
  const absolute = current.total === past.total;
  const before = absolute ? past.score : percentage(past);
  const after = absolute ? current.score : percentage(current);
  if (before == null || after == null) return note('满分有变');
  const change = after - before;
  return el('span', change > 0 ? 'ac-good' : change < 0 ? 'ac-bad' : 'ac-note',
    (change > 0 ? '+' : '') + formatted(change) + (absolute ? ' 分' : ' 个百分点'));
}

function examPlanner(r, goal) {
  const current = percentage(r);
  const mark = numberInput(r.name + ' 当前百分比', current == null ? '' : formatted(current), 0, 100);
  const weight = numberInput(r.name + ' 下次考试权重百分比', 20, 0.01, 100);
  const full = numberInput(r.name + ' 下次考试满分', 100, 0.01, 1000000);
  full.step = '0.01';
  const output = el('output', 'ac-required');
  output.setAttribute('aria-live', 'polite');
  const fields = group('ac-exam-fields');
  const add = (title, input) => {
    const label = el('label');
    label.append(note(title), input);
    fields.append(label);
    input.required = true;
    input.addEventListener('input', calculate);
  };
  if (current == null) add('当前成绩 %', mark);
  add('下次考试权重 %', weight);
  add('下次考试满分', full);
  const intro = note('');
  function calculate() {
    const prior = current ?? value(mark.value), target = value(goal.value), share = value(weight.value), points = value(full.value);
    intro.textContent = (prior == null ? '当前百分比未知' : '当前 ' + formatted(prior) + '%') +
      (target == null ? '' : '  ·  目标 ' + target + '%');
    output.className = 'ac-required';
    if (target == null || !goal.validity.valid) {
      output.textContent = '先在上方「目标 %」填写希望达到的总评百分比。';
      return;
    }
    const result = requiredExamScore(prior, target, share, points);
    if (!result || !weight.validity.valid || !full.validity.valid || (current == null && share !== 100 && !mark.validity.valid)) {
      output.textContent = '请核对当前成绩、考试权重和满分。权重须大于 0 且不超过 100%。';
      return;
    }
    if (result.status === 'unreachable') {
      output.classList.add('ac-warn');
      output.textContent = '即使下次满分，预计总评最高约 ' + formatted(result.best) + '%，仍低于目标。';
      return;
    }
    const whole = Math.ceil(result.required);
    const extra = whole !== result.required && whole <= points ? '，按整分计需 ' + whole + ' 分' : '';
    output.textContent = '下次至少需要 ' + result.required + ' / ' + points + ' 分' + extra + '。';
  }
  goal.addEventListener('input', calculate);
  calculate();
  return group('ac-exam', bar(heading('反推下次考试所需分数'), intro), fields, output,
    note('假设下次考试占总评的指定比例，其余部分保持当前成绩。所需分数向上取到小数点后两位，未计入额外加分或学校取整规则。'));
}

function scores(root, ctx, alive) {
  const { account, semester } = ctx;
  let hidden = ctx.hiddenScores, ticket = 0;
  const reload = async force => {
    const id = ++ticket;
    const toggle = action(hidden ? '显示成绩' : '隐藏成绩', () => {
      hidden = !hidden;
      ctx.setHiddenScores(hidden);
      if (alive()) reload(false);
    });
    const content = group('ac-stack');
    const controls = row(toggle);
    root.replaceChildren(bar(heading(semester.name), controls), content);
    if (hidden) {
      message(content, '成绩与模拟结果已隐藏。');
      return;
    }
    controls.append(action('刷新', () => reload(true)));
    const current = () => alive() && id === ticket;
    message(content, '正在读取本学期成绩…');
    let rows;
    try {
      rows = await ctx.grades(force);
    } catch (e) {
      if (current()) message(content, errorText(e), () => reload(true));
      return;
    }
    if (!current()) return;
    if (!rows.length) { message(content, '本学期还没有发布成绩。'); return; }
    const data = readLocal(account, semester.id);
    const histories = { ...data.histories }, goals = { ...data.goals };
    const warning = el('p', 'ac-warn');
    const save = changes => {
      if (!saveLocal(account, semester.id, changes)) warning.textContent = '本机未能保存历史或设置，当前页面仍可试算。';
    };
    const metrics = group('ac-metrics');
    const inputs = [];
    const reset = action('还原试算', () => {
      for (const { pctInput, units, r } of inputs) {
        pctInput.value = '';
        units.value = r.included === false ? 0 : 1;
      }
      calculate();
    });
    const rules = el('details', 'ac-rules');
    rules.append(el('summary', '', '查看试算规则'), note('采用百分比换算的 4.0 模型。权重默认为 1，标记为不计分的课程默认为 0。缺少分数或满分的科目仅在填写假设百分比后参与试算。'),
      el('p', 'ac-note', scale.map(([n, g]) => `≥${n}% → ${g.toFixed(1)}`).join('  ·  ') + '  ·  低于 60% → 0'));
    const summary = panel(bar(heading('GPA 试算'), reset), metrics, note('仅供个人规划。试算不会改动校宝成绩，结果与学校官方 GPA 可能不同。'), rules);
    const sheet = group('ac-sheet');
    const titles = ['科目', '本次成绩', '较上次变化', '本地趋势', '目标 %', '假设 %', '权重'];
    sheet.append(group('ac-score-row ac-head', ...titles.map(note)));
    const list = panel(bar(heading('各科表现'), note('点击科目查看记录、反推下次考试所需分数')), sheet,
      note('目标和最近 40 次变化按账号、学期保存在本机，未加密。历史从首次查看起记录。试算和权重在离开页面后重置。'));
    content.replaceChildren(summary, list, warning);
    const inputCell = (i, field) => group('ac-field', note(titles[i]), field);
    function calculate() {
      const before = [], after = [];
      let met = 0, targets = 0, valid = true;
      for (const { r, goal, pctInput, units, progress } of inputs) {
        const pct = percentage(r), target = value(goal.value);
        const weight = value(units.value);
        if (!units.validity.valid || !pctInput.validity.valid || weight === null || !goal.validity.valid) valid = false;
        before.push({ pct, units: weight });
        after.push({ pct: pctInput.value === '' ? pct : value(pctInput.value), units: weight });
        progress.textContent = '';
        if (target !== null && goal.validity.valid && pct != null) {
          targets++;
          if (pct >= target) met++;
          progress.className = pct >= target ? 'ac-good' : 'ac-warn';
          progress.textContent = pct >= target ? '已达标' : '差 ' + formatted(target - pct) + ' 个百分点';
        }
      }
      const base = estimateGpa(before), whatIf = estimateGpa(after);
      const show = v => valid && v != null ? v.toFixed(2) : '—';
      metrics.replaceChildren(stat('当前试算 GPA', show(base.gpa)), stat('假设 GPA', show(whatIf.gpa)),
        stat('假设均分 %', show(whatIf.average)), stat('目标达成', targets ? met + ' / ' + targets : '—'));
      if (!valid) metrics.append(el('p', 'ac-warn', '请核对输入范围。百分比和权重为 0 至 100，权重不能为空。'));
    }
    for (const r of rows) {
      const points = scoreHistory(histories[r.id], r);
      histories[r.id] = points;
      const historyPanel = group('ac-expanded'), records = group('ac-history');
      historyPanel.hidden = true;
      for (const p of [...points].reverse()) {
        records.append(row(note(day(p.at) + '  ' + clock(p.at)), el('span', '', scoreLabel(p))));
      }
      if (!points.length) records.append(note('暂无记录'));
      const showHistory = action(r.name, () => {
        historyPanel.hidden = !historyPanel.hidden;
        showHistory.setAttribute('aria-expanded', String(!historyPanel.hidden));
      }, 'ac-link');
      showHistory.setAttribute('aria-expanded', 'false');
      const goal = numberInput(r.name + ' 目标百分比', value(goals[r.id]) ?? '', 0, 100);
      historyPanel.append(examPlanner(r, goal), heading('最近变化'), records);
      const pctInput = numberInput(r.name + ' 假设百分比', '', 0, 100);
      const pct = percentage(r);
      pctInput.placeholder = pct === null ? '—' : formatted(pct);
      const units = numberInput(r.name + ' 权重', r.included === false ? 0 : 1, 0, 100);
      units.required = true;
      const progress = el('small');
      const goalCell = inputCell(4, goal);
      goalCell.append(progress);
      for (const field of [goal, pctInput, units]) field.addEventListener('input', calculate);
      goal.addEventListener('change', () => {
        if (!goal.validity.valid) { goal.reportValidity(); return; }
        goals[r.id] = value(goal.value);
        save({ goals });
      });
      inputs.push({ r, goal, pctInput, units, progress });
      sheet.append(group('ac-score-row',
        group('ac-subject', showHistory, note(r.updated ? '更新于 ' + r.updated : '')),
        el('strong', '', scoreLabel(r)), scoreDelta(points, r),
        group('ac-spark', sparkline(points, r.name)), goalCell, inputCell(5, pctInput), inputCell(6, units)), historyPanel);
    }
    save({ histories });
    calculate();
  };
  reload(false);
}


function monthStart(time, offset = 0) {
  const d = new Date(time + CST);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1) - CST;
}

function attendanceDetail(container, ctx, course, active) {
  const records = [];
  const { semester } = ctx;
  let page = 0, total = 0, chosen = null, month = null, shown = 10;
  const first = monthStart(schoolTime(semester.begin)), end = monthStart(schoolTime(semester.end));
  const calendar = group('ac-stack'), list = group('ac-stack'), status = row();
  container.replaceChildren(heading(course.name + ' · 逐节记录'), calendar, list, status);

  function draw() {
    const previous = action('‹', () => shift(-1), 'ac-chevron');
    const next = action('›', () => shift(1), 'ac-chevron');
    previous.disabled = month <= first;
    next.disabled = month >= end;
    previous.setAttribute('aria-label', '上个月');
    next.setAttribute('aria-label', '下个月');
    function shift(n) {
      month = monthStart(month, n);
      chosen = null;
      shown = 10;
      draw();
    }
    const grid = group('ac-heat');
    for (const w of weekdays) grid.append(note(w));
    const counts = new Map();
    for (const rec of records) {
      if (!Number.isFinite(rec.time)) continue;
      const t = midnight(rec.time);
      counts.set(t, (counts.get(t) || 0) + 1);
    }
    const start = monday(0, month);
    for (let time = start; time < monthStart(month, 1); time += DAY) {
      if (time < month) { grid.append(el('span')); continue; }
      const count = counts.get(time) || 0;
      const btn = action(String(Number(day(time).slice(-2))), () => {
        chosen = chosen === time ? null : time;
        shown = 10;
        draw();
      }, 'ac-date ac-intensity-' + Math.min(count, 3));
      btn.title = `${day(time)} · 已加载 ${count} 节`;
      btn.setAttribute('aria-label', btn.title);
      btn.setAttribute('aria-pressed', String(chosen === time));
      btn.disabled = !count;
      grid.append(btn);
    }
    const title = `${day(month).slice(0, 4)} 年 ${Number(day(month).slice(5, 7))} 月`;
    calendar.replaceChildren(bar(heading(title), row(previous, next)), grid,
      note('颜色越深，当天已加载的记录越多。点日期筛选，再点一次清除。'));
    const filtered = chosen == null ? records : records.filter(rec => midnight(rec.time) === chosen);
    const lines = group('ac-records');
    list.replaceChildren(bar(heading(chosen == null ? '全部日期' : day(chosen)), note(filtered.length + ' 条记录')), lines);
    for (const rec of filtered.slice(0, shown)) {
      const t = rec.time;
      let when = '日期未提供';
      if (Number.isFinite(t)) {
        when = short(t) + (t === midnight(t) ? '' : '  ' + clock(t));
        if (rec.end > t && midnight(rec.end) === midnight(t)) when += ' – ' + clock(rec.end);
      }
      lines.append(bar(el('span', '', when), el('span', 'ac-note', rec.state + (rec.excused ? ' · 已获准请假' : ''))));
    }
    if (filtered.some(r => r.state.startsWith('状态 '))) list.append(note('数字状态按校宝原始编号显示，含义请以原站为准。'));
    if (filtered.length > shown) list.append(action('再显示 10 条', () => { shown += 10; draw(); }));
  }

  async function more() {
    status.replaceChildren(note('正在读取考勤明细…'));
    try {
      await ctx.verify();
      if (!active()) return;
      const result = await attendancePage(semester, course.id, page + 1);
      await ctx.verify();
      if (!active()) return;
      if ((result.total > records.length && !result.rows.length) || records.length + result.rows.length > result.total) throw invalid();
      total = result.total;
      page++;
      records.push(...result.rows);
      records.sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
      if (month === null) month = monthStart(records.find(r => Number.isFinite(r.time))?.time ?? Math.min(end, Math.max(first, Date.now())));
      if (records.length) draw();
      status.replaceChildren(note(total ? `已加载 ${records.length} / ${total} 条` : '这门课程未返回逐节记录。'));
      if (records.length < total) status.append(action('加载更多日期', more));
    } catch (e) {
      if (active()) status.replaceChildren(note(errorText(e)), action('重试', more));
    }
  }
  more();
}

function attendance(root, ctx, alive) {
  const { account } = ctx;
  let semester = ctx.semester;
  let ticket = 0;
  const reload = async () => {
    const id = ++ticket;
    const active = () => alive() && id === ticket;
    message(root, '正在汇总本学期考勤…');
    let summary;
    try {
      await ctx.verify();
      if (!active()) return;
      // Pre-upgrade assignment caches carry only the semester ID and name.
      if (!semester?.begin || !semester?.end) {
        const fresh = await currentSemester();
        if (semester?.id && semester.id !== fresh.id) throw new SchoolError('semester', '当前学期已更改，请先同步校宝。');
        semester = fresh;
        if (!active()) return;
      }
      summary = await attendanceSummary(semester);
      await ctx.verify();
    } catch (e) {
      if (active()) message(root, errorText(e), reload);
      return;
    }
    if (!active()) return;
    const { courses, policy } = summary;
    root.replaceChildren(bar(heading(semester.name), action('刷新', reload)));
    if (!courses.length) { root.append(panel(note('校宝未返回本学期的课程考勤。'))); return; }
    const overall = courses.reduce((s, c) => {
      for (const field of ['normal', 'late', 'early', 'absent', 'total']) s[field] += c[field];
      return s;
    }, { normal: 0, late: 0, early: 0, absent: 0, total: 0 });
    const rate = attendanceStats({
      normalCount: overall.normal, lateCount: overall.late, earlyLeaveCount: overall.early, absentCount: overall.absent
    }, policy).rate;
    const pct = n => n == null ? '—' : formatted(n) + '%';
    const usePolicy = policy.late != null && policy.early != null;
    const metric = usePolicy ? '估算出勤率' : '正常占比';
    const rule = usePolicy
      ? `根据课次估算。迟到${policy.late ? '计入' : '不计入'}出勤，早退${policy.early ? '计入' : '不计入'}出勤。以校宝正式统计为准。`
      : '未获取学校迟到和早退计分规则。这里仅按正常课次占比提示。';
    const threshold = numberInput('低于此比例时提醒', value(readLocal(account, semester.id).threshold) ?? 90, 0, 100);
    threshold.required = true;
    const warnings = el('span', 'ac-warn'), saveNote = note('');
    const table = group('ac-att-table'), detail = panel();
    root.append(panel(group('ac-metrics ac-metrics-att', stat(metric, pct(rate)), stat('正常 / 总节数', overall.normal + ' / ' + overall.total),
      stat('迟到', overall.late), stat('早退', overall.early), stat('缺勤', overall.absent)), note(rule)),
      group('ac-two', panel(bar(heading('按科目'), row(note('低于'), threshold, note('% 提醒'))), warnings, table, saveNote), detail));
    const titles = ['科目', '正常', '迟到', '早退', '缺勤', metric];
    table.append(group('ac-att-row ac-head', ...titles.map(note)));
    const buttons = new Map();
    let selected, selection = 0;
    function select(course) {
      if (selected === course) return;
      selected = course;
      const current = ++selection;
      for (const [btn, r] of buttons) btn.setAttribute('aria-pressed', String(course === r));
      attendanceDetail(detail, { ...ctx, semester }, course, () => active() && selection === current);
    }
    for (const c of courses.sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101))) {
      const button = action('', () => select(c), 'ac-att-row');
      button.append(el('b', '', c.name), ...[c.normal, c.late, c.early, c.absent].map(n => el('span', '', n)),
        el('strong', '', pct(c.rate)));
      buttons.set(button, c);
      table.append(button);
    }
    function highlight() {
      let below = 0;
      for (const [btn, c] of buttons) {
        const warn = threshold.validity.valid && c.rate != null && c.rate < Number(threshold.value);
        if (warn) below++;
        btn.lastChild.classList.toggle('ac-bad', warn);
      }
      warnings.textContent = !threshold.validity.valid ? '请输入 0 至 100 的提醒比例。' : below
        ? `${below} 门课低于个人提醒线` : '暂无课程低于个人提醒线';
    }
    threshold.addEventListener('input', highlight);
    threshold.addEventListener('change', () => {
      if (!threshold.validity.valid) return;
      saveNote.textContent = saveLocal(account, semester.id, { threshold: Number(threshold.value) }) ? '' : '本机未能保存提醒线。';
    });
    highlight();
    select(courses[0]);
  };
  reload();
}


export function mountAcademic(root, view, ctx) {
  const host = group('ac-root');
  root.replaceChildren(host);
  let mounted = true;
  const alive = () => mounted && host.parentNode === root;
  const clean = ({schedule, scores, attendance})[view](host, ctx, alive);
  return () => {
    mounted = false;
    clean?.();
    host.remove();
  };
}
