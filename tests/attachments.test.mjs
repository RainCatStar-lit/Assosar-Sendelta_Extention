import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountAttachments, safeDownloadFilename } from '../extension/attachments.mjs';
import { SITE } from '../extension/school.mjs';

class Node {
  children = [];
  events = {};
  dataset = {};
  hidden = false;
  disabled = false;
  checked = false;
  value = '';
  textContent = '';
  get firstElementChild() { return this.children[0]; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(event, handler) { this.events[event] = handler; }
  change() { return this.events.change(); }
  click() { if (!this.disabled && !this.hidden) return this.events.click(); }
  focus() {}
}

const task = (id, subjectName = '英语', learningTaskState = 2) => ({ id, name: `作业 ${id}`, subjectName, learningTaskState });
const detail = (name) => Response.json({ state: 0, data: {
  name: '模拟作业', learningTaskDocuments: [
    { name, url: '/task.pdf?signature=not-for-display' },
    { name: '无效', url: 'http://example.test/bad.pdf' }
  ], learningTaskStudentDocuments: [{ name: '学生.pdf', url: 'https://cdn.example.test/student.pdf' }],
  teacherCommentDocuments: [{ name: '评语.pdf', url: 'https://cdn.example.test/comment.pdf' }]
} });
function deferred() {
  let resolve;
  const promise = new Promise(fn => { resolve = fn; });
  return { promise, resolve };
}

function setup(t, {
  items = [task('one')], read = id => detail(`${id}.pdf`), verifyAccount = async () => {},
  start = async (_, id) => id, search = async () => [], getTask
} = {}) {
  const names = 'subject pending-only include-others preview cancel download select-all actions results status selection'.split(' ');
  const nodes = Object.fromEntries(names.map(name => [name, new Node()]));
  let owner = 'alice', listener;
  const calls = [], reads = [];
  const downloads = {
    download(options) { calls.push(options); return start(options, calls.length); },
    onChanged: { addListener(fn) { listener = fn; } }, search
  };
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousChrome = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    getElementById(id) { return nodes[id.slice(6)]; }, createElement() { return new Node(); }
  } });
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: { downloads } });
  t.after(() => {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
    if (previousChrome) Object.defineProperty(globalThis, 'chrome', previousChrome);
    else delete globalThis.chrome;
  });
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, SITE);
    assert.equal(url.pathname, '/api/LearningTask/GetDetail');
    assert.equal(options.credentials, 'include');
    const id = url.searchParams.get('learningTaskId');
    reads.push(id);
    return read(id);
  });
  const reset = mountAttachments({ getItems: () => items, getAccount: () => owner, verifyAccount, getTask });
  return {
    nodes, reset, reads, calls,
    chooseSubject(text) { nodes.subject.value = nodes.subject.children.find(option => option.textContent === text).value; nodes.subject.change(); },
    switchTo(next) { owner = next; reset(); },
    rows: () => nodes.results.children,
    check(index) { const checkbox = nodes.results.children[index].children[0].children[0]; checkbox.checked = true; checkbox.change(); },
    state: index => nodes.results.children[index].children[2].textContent,
    changeDownload: (id, current) => listener({ id, state: { current } })
  };
}

test('download filenames are one portable component and preserve a short extension when trimmed', () => {
  assert.equal(safeDownloadFilename('　..．/..\\作品：第 1 章?.pdf. '), '_.._作品_第 1 章_.pdf');
  assert.equal(safeDownloadFilename('COM¹ .txt'), '_COM1 .txt');
  assert.equal(safeDownloadFilename('nul'), '_nul');
  assert.equal(safeDownloadFilename('CONOUT$.pdf'), '_CONOUT$.pdf');
  assert.equal(safeDownloadFilename('..'), '未命名附件');
  assert.equal(safeDownloadFilename('foo\u202Epdf\u0000\uD800'), 'foo_pdf__');
  const long = safeDownloadFilename(`${'试🙂'.repeat(100)}.pdf`);
  assert.match(long, /\.pdf$/);
  assert.ok(new TextEncoder().encode(long).length <= 200);
  assert.equal(long.includes('\uFFFD'), false);
});

test('filters by grouped subject and unsubmitted, defaults to teacher task files and downloads only checked rows', async (t) => {
  const app = setup(t, { items: [task('one', '英语 (A)'), task('two', '英语', 3), task('three', '数学'), task('four', '英语')] });
  const { nodes, calls, reads } = app;
  app.chooseSubject('英语');
  nodes['pending-only'].checked = true;
  nodes['pending-only'].change();
  await nodes.preview.click();
  assert.deepEqual(reads, ['one', 'four']);
  assert.equal(app.rows().length, 2);
  assert.ok(nodes.download.disabled);
  assert.equal(calls.length, 0);
  assert.doesNotMatch(JSON.stringify(app.rows()), /signature|学生\.pdf|评语\.pdf/);
  app.check(1);
  await nodes.download.click();
  assert.deepEqual(calls, [{ url: `${SITE}/task.pdf?signature=not-for-display`, filename: 'four.pdf', conflictAction: 'uniquify', saveAs: false }]);
  assert.match(app.state(0), /待勾选/);
  assert.match(app.state(1), /尚未确认完成/);
  app.changeDownload(999, 'complete');
  assert.match(app.state(1), /尚未确认完成/);
  app.changeDownload(1, 'complete');
  assert.match(app.state(1), /已完成/);
  assert.match(nodes.status.textContent, /未确认完成 0 项 · 已完成 1 项/);
});

test('can opt in to other attachments and reconciles completed, interrupted and rejected browser jobs', async (t) => {
  const app = setup(t, {
    start: async (_, id) => { if (id === 3) throw new Error('signature=not-for-display'); return id; },
    search: async ({ id }) => id === 1 ? [{ state: 'complete' }] : []
  });
  const { nodes } = app;
  nodes['include-others'].checked = true;
  nodes['include-others'].change();
  await nodes.preview.click();
  assert.equal(app.rows().length, 3);
  nodes['select-all'].click();
  assert.equal(nodes.selection.textContent, '已勾选 3 项');
  nodes['select-all'].click();
  assert.equal(nodes.selection.textContent, '已勾选 0 项');
  nodes['select-all'].click();
  await nodes.download.click();
  app.changeDownload(2, 'interrupted');
  assert.match(app.state(0), /已完成/);
  assert.match(app.state(1), /下载中断/);
  assert.match(app.state(2), /未能交给浏览器/);
  assert.match(nodes.status.textContent, /已完成 1 项 · 中断 1 项 · 未交给浏览器 1 项/);
  assert.doesNotMatch(nodes.status.textContent, /signature/);
  nodes['select-all'].click();
  assert.equal(nodes.selection.textContent, '已勾选 2 项');
});

test('reports partial detail failures and clears stale selections on refresh', async (t) => {
  const app = setup(t, { items: [task('one'), task('two')], read: id => id === 'two' ? new Response('', { status: 500 }) : detail('one.pdf') });
  const { nodes } = app;
  app.chooseSubject('英语');
  await nodes.preview.click();
  assert.equal(app.rows().length, 1);
  assert.match(nodes.status.textContent, /1 项作业详情读取失败，结果不完整/);
  app.check(0);
  const subjectBeforeRefresh = nodes.subject.value;
  app.reset({ disabled: true });
  assert.ok(nodes.preview.disabled && nodes.download.disabled);
  assert.ok(nodes.results.hidden);
  app.reset();
  assert.equal(nodes.subject.value, subjectBeforeRefresh);
  assert.ok(nodes.download.disabled);
  assert.equal(app.calls.length, 0);
});

test('stopping a preview ignores the in-flight detail and schedules no further reads', async (t) => {
  const response = deferred(), inRead = deferred();
  const app = setup(t, { items: [task('one'), task('two')], read: () => { inRead.resolve(); return response.promise; } });
  const preview = app.nodes.preview.click();
  await inRead.promise;
  app.nodes.cancel.click();
  response.resolve(detail('one.pdf'));
  await preview;
  assert.deepEqual(app.reads, ['one']);
  assert.equal(app.rows().length, 0);
  assert.equal(app.calls.length, 0);
  assert.equal(app.nodes.preview.disabled, false);
  assert.match(app.nodes.status.textContent, /已停止预览/);
});

test('previous-account detail results do not overwrite a new preview or continue scanning', async (t) => {
  const previous = deferred(), inRead = deferred();
  let count = 0;
  const app = setup(t, {
    items: [task('one'), task('two')],
    read: id => { if (++count !== 1) return detail(`${id}-bob.pdf`); inRead.resolve(); return previous.promise; }
  });
  const { nodes, reads } = app;
  const pendingPreview = nodes.preview.click();
  await inRead.promise;
  app.switchTo('bob');
  await nodes.preview.click();
  assert.equal(app.rows()[0].children[0].children[1].textContent, 'one-bob.pdf');
  previous.resolve(detail('alice.pdf'));
  await pendingPreview;
  assert.deepEqual(reads, ['one', 'one', 'two']);
  assert.doesNotMatch(JSON.stringify(app.rows()), /alice\.pdf/);
});

test('account switch while a browser call is pending stops subsequent submissions and ignores its events', async (t) => {
  const browserStart = deferred(), browserId = deferred();
  const app = setup(t, {
    items: [task('one'), task('two')],
    start: () => { browserStart.resolve(); return browserId.promise; }
  });
  const { nodes } = app;
  await nodes.preview.click();
  nodes['select-all'].click();
  const sending = nodes.download.click();
  await browserStart.promise;
  app.switchTo('bob');
  browserId.resolve(1);
  await sending;
  app.changeDownload(1, 'complete');
  assert.equal(app.calls.length, 1);
  assert.equal(app.rows().length, 0);
  assert.match(nodes.status.textContent, /请选择范围/);
});

test('account verification failure before downloads leaves them unsubmitted', async (t) => {
  let checked = 0;
  const app = setup(t, { verifyAccount: async () => { if (++checked === 3) throw new Error('switched'); } });
  const { nodes } = app;
  await nodes.preview.click();
  app.check(0);
  await nodes.download.click();
  assert.equal(app.calls.length, 0);
  assert.match(nodes.status.textContent, /无法确认当前校宝账号/);
});

test('lists the open assignment first, then its subject, then the remaining attachments', async (t) => {
  const items = [
    task('one', '英语'), task('two', '数学'), task('three', '英语 (A)'),
    task('four', '物理'), task('five', '数学'), task('six', '物理')
  ];
  const app = setup(t, { items, getTask: () => items[4] });
  await app.nodes.preview.click();
  const names = app.rows().map(row => row.children[0].children[1].textContent);
  assert.deepEqual(names, ['five.pdf', 'two.pdf', 'four.pdf', 'six.pdf', 'one.pdf', 'three.pdf']);
});

test('keeps the original attachment order when no assignment is open', async (t) => {
  const items = [task('one', '英语'), task('two', '数学'), task('three', '英语')];
  const app = setup(t, { items });
  await app.nodes.preview.click();
  const names = app.rows().map(row => row.children[0].children[1].textContent);
  assert.deepEqual(names, ['two.pdf', 'one.pdf', 'three.pdf']);
});
