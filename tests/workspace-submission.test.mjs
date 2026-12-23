import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

// Narrow DOM/IDB doubles: this tests actual workspace event wiring, not browser
// layout, IndexedDB durability/rollback, or cross-tab lock implementation.
class Element {
  constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.children = []; this.events = {}; this.dataset = {}; this.value = ''; this.checked = false; this.disabled = false; this.hidden = false; this.textContent = ''; this.attributes = new Map(); this.classList = { add() {}, remove() {}, toggle() {} }; }
  append(...nodes) { this.children.push(...nodes.flatMap(node => node?.tagName === '#FRAGMENT' ? node.children : [node])); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  addEventListener(type, callback) { (this.events[type] ??= []).push(callback); }
  async fire(type) { for (const callback of this.events[type] ?? []) await callback({ target: this, currentTarget: this, preventDefault() {}, dataTransfer: { files: [] } }); }
  async click() { assert.equal(this.disabled, false, `${this.id || this.tagName} is disabled`); await this.fire('click'); }
  querySelectorAll(selector) { const out = []; for (const child of this.children) if (child instanceof Element) { if (selector === 'button' && child.tagName === 'BUTTON') out.push(child); out.push(...child.querySelectorAll(selector)); } return out; }
  setAttribute(key, value) { this.attributes.set(key, value); }
  hasAttribute(key) { return this.attributes.has(key) || (key === 'data-upload' && Object.hasOwn(this.dataset, 'upload')); }
  focus() {}
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0]; }
}
// Node structuredClone currently drops File.name; retain the immutable File in
// this narrow double (real browser IDB File serialization is outside this test).
function clone(value) {
  if (value instanceof File) return value;
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]));
  return value;
}
function fakeDatabase(markerWrites) {
  const stores = new Map();
  const db = { objectStoreNames: { contains: key => stores.has(key) }, createObjectStore(key) { stores.set(key, new Map()); }, close() {}, transaction() {
    const tx = { objectStore(name) { const store = stores.get(name); if (!store) throw Error(`Unknown store ${name}`); return {
      get(key) { return { result: clone(store.get(JSON.stringify(key))) }; },
      put(value, key) { if (name === 'submissions') markerWrites.push(clone(value)); store.set(JSON.stringify(key), clone(value)); return { result: key }; },
      getAll(range) { const prefix = JSON.stringify(range.lower).slice(0, -1); return { result: [...store].filter(([key]) => key.startsWith(prefix + ',')).map(([, value]) => clone(value)) }; },
      delete(key) { store.delete(JSON.stringify(key)); return {}; }
    }; }, abort() { queueMicrotask(() => tx.onabort?.()); } };
    queueMicrotask(() => tx.oncomplete?.()); return tx;
  } };
  return { open() { const req = { result: db }; queueMicrotask(() => { req.transaction = { abort() {} }; req.onupgradeneeded?.(); req.onsuccess?.(); }); return req; } };
}
async function until(predicate, label) {
  for (let n = 0; n < 100; n++) { if (predicate()) return; await new Promise(resolve => setImmediate(resolve)); }
  assert.fail(`Did not settle: ${label}`);
}
async function setup(t, { saveMode = 'success', closed = false, uploadMode = 'success', deferredUpload, lockBlocked = false, subjectName = '模拟科目', detailSubjectName = subjectName, initialState = 2, initialRemark = '', initialDocuments = [] } = {}) {
  const html = await readFile(new URL('../extension/workspace.html', import.meta.url), 'utf8');
  const nodes = {}, markerWrites = [];
  for (const match of html.matchAll(/<([\w-]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const node = new Element(match[1]); node.id = match[3]; node.disabled = /\bdisabled\b/.test(match[2]); node.hidden = /\bhidden\b/.test(match[2]); nodes[node.id] = node;
  }
  let lockAvailable = !lockBlocked;
  const globals = { document: { getElementById: id => { assert.ok(nodes[id], `Missing real HTML id ${id}`); return nodes[id]; }, createElement: tag => new Element(tag), createDocumentFragment: () => new Element('#fragment'), addEventListener() {}, body: new Element('body') }, window: { addEventListener() {} }, location: { hash: '' }, navigator: { locks: { request: (_name, _options, callback) => callback(lockAvailable ? {} : null) } }, chrome: { runtime: { sendMessage: async () => ({ enabled: false }) }, downloads: { onChanged: { addListener() {} } } }, indexedDB: fakeDatabase(markerWrites), IDBKeyRange: { bound: (lower, upper) => ({ lower, upper }) } };
  const descriptors = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => { for (const key of Object.keys(globals)) if (descriptors[key]) Object.defineProperty(globalThis, key, descriptors[key]); else delete globalThis[key]; });
  let account = 11, state = initialState, remark = initialRemark, documents = initialDocuments; const requests = [], saves = [], uploads = [];
  const uploadedUrl = 'https://example.test/mock-uploaded-document';
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input); assert.equal(url.origin, 'https://sendeltastudent.schoolis.cn'); requests.push(url.pathname);
    let data;
    switch (url.pathname) {
      case '/api/MemberShip/GetCurrentStudentInfo': data = { studentInfoId: account }; break;
      case '/api/School/GetSchoolSemesters': data = [{ id: 1, name: '模拟学期', isNow: true, startDate: '2020-01-01', endDate: '2099-12-31' }]; break;
      case '/api/LearningTask/GetList': data = { totalCount: 1, list: [{ id: 23, name: '模拟作业', subjectName, learningTaskState: state, endTime: '2099-12-31' }] }; break;
      case '/api/LearningTask/GetDetail': data = { id: 23, learningTaskName: '模拟作业', subjectName: detailSubjectName, learningTaskState: state, mode: 0, isFirstSubmissionClosed: closed, sourceType: 1, isSynchroToMobiled: 0, finishState: null, remark, learningTaskDocuments: [], learningTaskStudentDocuments: documents, teacherCommentDocuments: [] }; break;
      case '/api/LearningTask/UploadDocument': {
        assert.equal(options.method, 'POST'); assert.ok(options.body instanceof FormData);
        const file = options.body.get('fileBase'); assert.ok(file instanceof File); uploads.push(file);
        if (deferredUpload) await deferredUpload;
        if (uploadMode === 'network-error') throw new TypeError('Simulated upload failure');
        data = { url: uploadedUrl }; break;
      }
      case '/api/LearningTask/Save': {
        assert.equal(options.method, 'POST'); assert.equal(options.headers['Content-Type'], 'application/json'); saves.push(JSON.parse(options.body));
        if (saveMode !== 'not-committed-network-error') {
          state = 3; remark = saves.at(-1).remark; documents = saves.at(-1).learningTaskStudentDocuments.map((document, index) => ({ ...document, id: index + 1 }));
        }
        if (saveMode !== 'success') throw new TypeError('Simulated network failure');
        data = true; break;
      }
      default: assert.fail(`Unexpected endpoint: ${url.pathname}`);
    }
    return Response.json({ state: 0, data });
  });
  await import(`../extension/workspace.mjs?dom-test=${crypto.randomUUID()}`);
  if (lockBlocked) {
    await until(() => !nodes['retry-lock'].hidden && !nodes['retry-lock'].disabled, 'lock failure');
    assert.match(nodes['sync-status'].textContent, /其他标签页/);
    await nodes['retry-lock'].click();
    assert.equal(nodes.refresh.disabled, true);
    assert.equal(requests.length, 0, 'no network until ownership');
    lockAvailable = true;
    await nodes['retry-lock'].click();
  }
  await until(() => !nodes.refresh.disabled && nodes.list.querySelectorAll('button').length === 1, 'initial refresh');
  await nodes.list.querySelectorAll('button')[0].click();
  await until(() => !nodes.draft.disabled && !nodes['prepare-submit'].disabled, 'task selection');
  return { nodes, saves, requests, uploads, uploadedUrl, markerWrites, switchAccount: () => { account = 12; }, setClosed: value => { closed = value; }, setRemote: value => { state = value.state ?? state; remark = value.remark ?? remark; documents = value.documents ?? documents; } };
}
async function prepare(nodes, draft = '模拟纯文本答案') {
  nodes.draft.value = draft; await nodes.draft.fire('input');
  await nodes['prepare-submit'].click();
  assert.equal(nodes['submit-review'].hidden, false, nodes['submit-status'].textContent);
}
test('actual workspace DOM events: explicit consent saves once and verifies, without original page or ContinueAnswer', async t => {
  const { nodes, saves, requests } = await setup(t);
  await prepare(nodes);
  assert.equal(saves.length, 0);
  assert.equal(nodes['submit-confirm'].disabled, true);
  nodes['submit-consent'].checked = true; await nodes['submit-consent'].fire('change');
  await nodes['submit-confirm'].click();
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0], { learningTaskId: 23, remark: '模拟纯文本答案', learningTaskStudentDocuments: [] });
  assert.match(nodes['submit-status'].textContent, /正式提交成功/);
  await nodes['verify-submit'].click();
  assert.equal(saves.length, 1);
  assert.equal(requests.some(path => path.includes('ContinueAnswer')), false);
});
test('actual workspace DOM events: cancel after prepare sends no Save', async t => {
  const { nodes, saves } = await setup(t); await prepare(nodes);
  await nodes['submit-cancel'].click();
  assert.equal(nodes['submit-review'].hidden, true); assert.equal(nodes['submit-consent'].checked, false); assert.equal(saves.length, 0);
});
async function confirm(nodes) {
  nodes['submit-consent'].checked = true; await nodes['submit-consent'].fire('change');
  await nodes['submit-confirm'].click();
}
test('actual workspace DOM events: file selection uploads and submits the uploaded attachment', async t => {
  const { nodes, saves, uploads, requests, uploadedUrl } = await setup(t);
  nodes.files.files = [new File(['mock file bytes'], 'mock-answer.txt', { type: 'text/plain' })];
  await nodes.files.fire('change');
  await until(() => !nodes['upload-pending'].disabled, 'local file queued');
  assert.equal(uploads.length, 0, 'selection is local only');
  await nodes['upload-pending'].click();
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].name, 'mock-answer.txt');
  assert.equal(saves.length, 0, 'upload alone is not submission');
  await prepare(nodes); await confirm(nodes);
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0].learningTaskStudentDocuments, [{ id: 0, name: 'mock-answer.txt', type: '.txt', size: 15, url: uploadedUrl }]);
  assert.match(nodes['submit-status'].textContent, /正式提交成功/);
  assert.equal(requests.some(path => path.includes('ContinueAnswer')), false);
});
test('actual workspace DOM events: prepare auto-uploads a selected file once before consent, then saves once', async t => {
  const { nodes, saves, uploads, requests, uploadedUrl } = await setup(t);
  nodes.files.files = [new File(['mock file bytes'], 'mock-answer.txt', { type: 'text/plain' })];
  await nodes.files.fire('change');
  await until(() => !nodes['upload-pending'].disabled, 'local file queued');
  assert.equal(uploads.length, 0, 'selection is local only');
  const start = requests.length;
  // Deliberately do not click upload-pending: prepare owns pending-file upload.
  await prepare(nodes);
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].name, 'mock-answer.txt');
  assert.equal(saves.length, 0, 'automatic upload is not consent to Save');
  assert.equal(nodes['submit-confirm'].disabled, true);
  assert.equal(nodes['submit-consent'].checked, false);
  assert.match(nodes['submit-summary'].textContent, /附件 1 个/);
  assert.match(nodes['submit-files'].firstElementChild.textContent, /mock-answer\.txt/);
  const preparing = requests.slice(start);
  assert.ok(preparing.indexOf('/api/LearningTask/GetDetail') >= 0);
  assert.ok(preparing.indexOf('/api/LearningTask/GetDetail') < preparing.indexOf('/api/LearningTask/UploadDocument'), 'school state must be checked before sending the file');
  await confirm(nodes);
  assert.equal(uploads.length, 1, 'confirm must not upload again');
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0], { learningTaskId: 23, remark: '模拟纯文本答案', learningTaskStudentDocuments: [{ id: 0, name: 'mock-answer.txt', type: '.txt', size: 15, url: uploadedUrl }] });
  assert.match(nodes['submit-status'].textContent, /正式提交成功/);
  assert.equal(requests.some(path => path.includes('ContinueAnswer')), false);
});
function assertLateReview(nodes) {
  assert.equal(nodes['submit-review'].hidden, false, nodes['submit-status'].textContent);
  for (const id of ['submit-summary', 'submit-status']) {
    assert.match(nodes[id].textContent, /首次提交.*关闭/, `${id} warns that first submission is closed`);
    assert.match(nodes[id].textContent, /学校.*(?:拒绝|不接受)/, `${id} warns the school may reject it`);
    assert.match(nodes[id].textContent, /真实提交/, `${id} discloses this is a real submission`);
    assert.match(nodes[id].textContent, /不会自动重试/, `${id} promises no automatic retry`);
  }
  assert.equal(nodes['submit-confirm'].textContent, '确认尝试截止后提交');
}
test('actual workspace DOM events: ordinary closed physics preparation uploads once, warns and requires consent before Save', async t => {
  const { nodes, saves, uploads, requests, uploadedUrl, markerWrites } = await setup(t, { subjectName: '物理', closed: true });
  nodes.files.files = [new File(['mock file bytes'], 'physics-answer.txt', { type: 'text/plain' })];
  await nodes.files.fire('change');
  await until(() => !nodes['upload-pending'].disabled, 'local file queued');
  const start = requests.length;
  await prepare(nodes);
  const preparing = requests.slice(start);
  assert.ok(preparing.indexOf('/api/LearningTask/GetDetail') >= 0);
  assert.ok(preparing.indexOf('/api/LearningTask/GetDetail') < preparing.indexOf('/api/LearningTask/UploadDocument'));
  assertLateReview(nodes);
  assert.equal(uploads.length, 1);
  assert.equal(saves.length, 0);
  assert.equal(markerWrites.length, 0, 'preparation is not a submission attempt');
  assert.equal(nodes['submit-consent'].checked, false);
  assert.equal(nodes['submit-confirm'].disabled, true);
  await nodes['submit-confirm'].fire('click');
  assert.equal(saves.length, 0, 'a forced event without consent cannot submit');
  await confirm(nodes);
  assert.equal(uploads.length, 1, 'confirmation cannot upload again');
  assert.deepEqual(saves, [{ learningTaskId: 23, remark: '模拟纯文本答案', learningTaskStudentDocuments: [{ id: 0, name: 'physics-answer.txt', type: '.txt', size: 15, url: uploadedUrl }] }]);
  assert.match(nodes['submit-status'].textContent, /正式提交成功/);
});
test('actual workspace DOM events: failed auto-upload stays failed and prepare never retries it implicitly', async t => {
  const { nodes, saves, uploads } = await setup(t, { uploadMode: 'network-error' });
  nodes.files.files = [new File(['mock file bytes'], 'mock-answer.txt', { type: 'text/plain' })];
  await nodes.files.fire('change');
  await until(() => !nodes['upload-pending'].disabled, 'local file queued');
  await nodes['prepare-submit'].click();
  assert.equal(uploads.length, 1, 'prepare attempts a pending upload once');
  assert.equal(saves.length, 0);
  assert.equal(nodes['submit-review'].hidden, true);
  assert.equal(nodes['submit-confirm'].disabled, true);
  assert.ok(nodes.queue.querySelectorAll('button').some(button => /重试/.test(button.textContent)), 'failed queue entry exposes an explicit retry');
  assert.ok(nodes.queue.querySelectorAll('button').some(button => button.textContent === '移除本地文件'));
  assert.equal(nodes['upload-pending'].disabled, true, 'failed entry is not pending');
  assert.match(nodes['submit-status'].textContent, /重试/);
  assert.match(nodes['submit-status'].textContent, /移除/);
  await nodes['prepare-submit'].click();
  assert.equal(uploads.length, 1, 'prepare must not silently retry a failed upload');
  assert.equal(saves.length, 0);
  assert.equal(nodes['submit-review'].hidden, true);
  assert.equal(nodes['submit-consent'].checked, false);
  assert.match(nodes['submit-status'].textContent, /重试/);
  assert.match(nodes['submit-status'].textContent, /移除/);
});
test('actual workspace DOM events: committed Save with lost response succeeds through read reconciliation only', async t => {
  const { nodes, saves, requests } = await setup(t, { saveMode: 'committed-network-error' });
  await prepare(nodes); await confirm(nodes);
  assert.equal(saves.length, 1);
  assert.match(nodes['submit-status'].textContent, /正式提交成功/);
  assert.ok(requests.slice(requests.indexOf('/api/LearningTask/Save') + 1).includes('/api/LearningTask/GetDetail'));
  await nodes['verify-submit'].click(); assert.equal(saves.length, 1);
});
test('actual workspace DOM events: uncommitted Save error remains uncertain, verify is read only, prepare stays locked', async t => {
  const { nodes, saves, requests } = await setup(t, { saveMode: 'not-committed-network-error' });
  await prepare(nodes); await confirm(nodes);
  assert.equal(saves.length, 1);
  assert.match(nodes['submit-status'].textContent, /提交结果未确认/);
  assert.equal(nodes['prepare-submit'].disabled, true);
  const start = requests.length;
  await nodes['verify-submit'].click();
  assert.equal(saves.length, 1);
  assert.ok(requests.slice(start).length > 0);
  assert.ok(requests.slice(start).every(path => ['/api/MemberShip/GetCurrentStudentInfo', '/api/LearningTask/GetDetail'].includes(path)));
  assert.equal(nodes['prepare-submit'].disabled, true);
  assert.match(nodes['submit-status'].textContent, /防重锁保留/);
});
test('actual workspace DOM events: editing answer after prepare invalidates consent and review', async t => {
  const { nodes, saves } = await setup(t); await prepare(nodes);
  nodes['submit-consent'].checked = true; await nodes['submit-consent'].fire('change');
  assert.equal(nodes['submit-confirm'].disabled, false);
  nodes.draft.value = '修改后的模拟答案'; await nodes.draft.fire('input');
  await until(() => nodes['draft-status'].textContent === '草稿已保存在此浏览器，尚未提交到学校。', 'edited draft write');
  assert.equal(nodes['submit-review'].hidden, true);
  assert.equal(nodes['submit-consent'].checked, false);
  assert.equal(nodes['submit-confirm'].disabled, true);
  assert.equal(saves.length, 0);
});
test('actual workspace DOM events: account switch after confirmation preview blocks Save', async t => {
  const { nodes, saves, switchAccount } = await setup(t); await prepare(nodes);
  nodes['submit-consent'].checked = true; await nodes['submit-consent'].fire('change'); switchAccount();
  await nodes['submit-confirm'].click();
  assert.equal(saves.length, 0);
  assert.match(nodes['sync-status'].textContent + nodes['submit-status'].textContent, /账号已切换/);
});

test('actual workspace DOM events: closed math uses the ordinary entry and exact visible draft, with no class-only UI', async t => {
  const { nodes, saves, requests } = await setup(t, { subjectName: '数学', closed: true });
  assert.equal(Object.hasOwn(nodes, 'class-probe-panel'), false);
  assert.equal(Object.hasOwn(nodes, 'prepare-class-probe'), false);
  const draft = '数学：确认提交这段用户填写的文字';
  await prepare(nodes, draft);
  assertLateReview(nodes);
  assert.equal(nodes['submit-answer'].textContent, draft);
  assert.match(nodes['submit-summary'].textContent, /数学/);
  assert.doesNotMatch(nodes['submit-summary'].textContent, /探针/);
  assert.equal(saves.length, 0);
  await confirm(nodes);
  assert.deepEqual(saves, [{ learningTaskId: 23, remark: draft, learningTaskStudentDocuments: [] }]);
  assert.match(nodes['submit-status'].textContent, /正式提交成功/);
  assert.match(nodes['submit-status'].textContent, /匹配/);
  assert.equal(nodes['prepare-submit'].disabled, true);
  await nodes['prepare-submit'].fire('click');
  await nodes['submit-confirm'].fire('click');
  await nodes['verify-submit'].click();
  assert.equal(saves.length, 1, 'verified submission cannot be sent a second time');
  assert.equal(requests.some(path => path.includes('ContinueAnswer')), false);
});
test('actual workspace DOM events: closed class meeting uses the same ordinary entry as every other subject', async t => {
  const { nodes, saves } = await setup(t, { subjectName: '班会', closed: true });
  await prepare(nodes);
  assertLateReview(nodes);
  assert.doesNotMatch(nodes['submit-summary'].textContent, /探针/);
  await confirm(nodes);
  assert.equal(saves.length, 1);
  assert.match(nodes['submit-status'].textContent, /正式提交成功/);
});
for (const [before, after] of [[false, true], [true, false]]) {
  test(`actual workspace DOM events: changed closed flag ${before}->${after} aborts without marker or Save until fresh review and consent`, async t => {
    const { nodes, saves, requests, markerWrites, setClosed } = await setup(t, { subjectName: '物理', closed: before });
    await prepare(nodes);
    assert.equal(nodes['submit-confirm'].textContent, before ? '确认尝试截止后提交' : '确认交作业');
    setClosed(after);
    const start = requests.length;
    await confirm(nodes);
    assert.ok(requests.slice(start).includes('/api/LearningTask/GetDetail'), 'confirmation must reread the school flag');
    assert.match(nodes['submit-status'].textContent, /变化|改变|不一致/);
    assert.match(nodes['submit-status'].textContent, /重新.*(?:检查|核对|确认)/);
    assert.equal(nodes['submit-review'].hidden, true);
    assert.equal(nodes['submit-consent'].checked, false);
    assert.equal(nodes['submit-confirm'].disabled, true);
    assert.equal(saves.length, 0);
    assert.equal(markerWrites.length, 0, 'changed flag must abort before creating a durable marker');
    assert.equal(nodes['prepare-submit'].disabled, false, 'preflight rejection cannot create a duplicate-submit lock');
    await nodes['submit-confirm'].fire('click');
    assert.equal(saves.length, 0, 'old consent cannot be reused');
    await nodes['prepare-submit'].click();
    assert.equal(nodes['submit-review'].hidden, false, nodes['submit-status'].textContent);
    assert.equal(nodes['submit-consent'].checked, false);
    assert.equal(nodes['submit-confirm'].disabled, true);
    if (after) assertLateReview(nodes);
    else {
      assert.equal(nodes['submit-confirm'].textContent, '确认交作业');
      assert.doesNotMatch(nodes['submit-summary'].textContent, /首次提交.*关闭/);
    }
    assert.equal(markerWrites.length, 0);
    await confirm(nodes);
    assert.equal(saves.length, 1, 'fresh review and consent can submit the changed school state');
    assert.match(nodes['submit-status'].textContent, /正式提交成功/);
  });
}
test('actual workspace DOM events: closed submission with committed lost response reconciles without another write', async t => {
  const { nodes, saves, requests } = await setup(t, { subjectName: '物理', closed: true, saveMode: 'committed-network-error' });
  await prepare(nodes); assertLateReview(nodes); await confirm(nodes);
  assert.equal(saves.length, 1);
  assert.match(nodes['submit-status'].textContent, /正式提交成功/);
  assert.match(nodes['submit-status'].textContent, /匹配/);
  assert.ok(requests.slice(requests.indexOf('/api/LearningTask/Save') + 1).includes('/api/LearningTask/GetDetail'));
  await nodes['verify-submit'].click();
  await nodes['prepare-submit'].fire('click');
  await nodes['submit-confirm'].fire('click');
  assert.equal(saves.length, 1);
});
test('actual workspace DOM events: uncommitted closed Save failure retains marker and blocks every repeat path after reload', async t => {
  const { nodes, saves, requests, markerWrites } = await setup(t, { subjectName: '数学', closed: true, saveMode: 'not-committed-network-error' });
  await prepare(nodes); await confirm(nodes);
  assert.equal(saves.length, 1);
  assert.ok(markerWrites.length > 0, 'an actual Save attempt has a durable marker');
  assert.match(nodes['submit-status'].textContent, /提交结果未确认/);
  assert.equal(nodes['prepare-submit'].disabled, true);
  await nodes['prepare-submit'].fire('click');
  nodes['submit-consent'].checked = true; await nodes['submit-consent'].fire('change');
  await nodes['submit-confirm'].fire('click');
  const start = requests.length;
  await nodes['verify-submit'].click();
  assert.match(nodes['submit-status'].textContent, /防重锁保留/);
  assert.ok(requests.slice(start).every(path => ['/api/MemberShip/GetCurrentStudentInfo', '/api/LearningTask/GetDetail'].includes(path)));
  await nodes['reload-detail'].click();
  await until(() => !nodes.draft.disabled, 'uncertain marker reloaded');
  assert.equal(nodes['prepare-submit'].disabled, true);
  await nodes['prepare-submit'].fire('click');
  await nodes['submit-confirm'].fire('click');
  assert.equal(saves.length, 1, 'reloading cannot clear the durable uncertain marker');
});
test('actual workspace DOM events: editing closed draft invalidates review and consent, then ordinary prepare requires fresh consent', async t => {
  const { nodes, saves, markerWrites } = await setup(t, { subjectName: '物理', closed: true });
  await prepare(nodes);
  nodes['submit-consent'].checked = true; await nodes['submit-consent'].fire('change');
  assert.equal(nodes['submit-confirm'].disabled, false);
  const draft = '编辑后的物理草稿';
  nodes.draft.value = draft; await nodes.draft.fire('input');
  await until(() => nodes['draft-status'].textContent === '草稿已保存在此浏览器，尚未提交到学校。', 'edited late draft write');
  assert.equal(nodes['submit-review'].hidden, true);
  assert.equal(nodes['submit-consent'].checked, false);
  assert.equal(nodes['submit-confirm'].disabled, true);
  assert.equal(nodes['submit-confirm'].textContent, '确认交作业', 'editing clears the prior closed preview');
  await nodes['submit-confirm'].fire('click');
  assert.equal(saves.length, 0);
  assert.equal(markerWrites.length, 0);
  await nodes['prepare-submit'].click();
  assertLateReview(nodes);
  assert.equal(nodes['submit-answer'].textContent, draft);
  assert.equal(nodes['submit-consent'].checked, false);
  assert.equal(nodes['submit-confirm'].disabled, true);
  await confirm(nodes);
  assert.equal(saves[0].remark, draft);
});
test('actual workspace DOM events: closed attachment-only ordinary submission preserves uploaded payload', async t => {
  const { nodes, saves, uploads, uploadedUrl } = await setup(t, { subjectName: '数学', closed: true });
  nodes.files.files = [new File(['mock file bytes'], 'math-answer.txt', { type: 'text/plain' })];
  await nodes.files.fire('change');
  await until(() => !nodes['upload-pending'].disabled, 'attachment-only ordinary submission queued');
  await nodes['prepare-submit'].click();
  assertLateReview(nodes);
  assert.equal(nodes.draft.value, '');
  assert.equal(uploads.length, 1);
  assert.equal(saves.length, 0);
  assert.equal(nodes['submit-consent'].checked, false);
  assert.equal(nodes['submit-confirm'].disabled, true);
  await confirm(nodes);
  assert.equal(uploads.length, 1);
  assert.deepEqual(saves, [{ learningTaskId: 23, remark: '', learningTaskStudentDocuments: [{ id: 0, name: 'math-answer.txt', type: '.txt', size: 15, url: uploadedUrl }] }]);
  assert.match(nodes['submit-status'].textContent, /正式提交成功/);
});
test('actual workspace DOM events: empty closed ordinary submission never fabricates an answer or opens consent review', async t => {
  const { nodes, saves, uploads, markerWrites } = await setup(t, { subjectName: '物理', closed: true });
  await nodes['prepare-submit'].click();
  assert.equal(nodes.draft.value, '');
  assert.equal(nodes['submit-review'].hidden, true);
  assert.equal(nodes['submit-consent'].checked, false);
  assert.equal(nodes['submit-confirm'].disabled, true);
  await nodes['submit-confirm'].fire('click');
  assert.equal(uploads.length, 0);
  assert.equal(saves.length, 0);
  assert.equal(markerWrites.length, 0);
});
for (const flag of [null, 'false', 'true', 0, 1, 'missing']) {
  test(`actual workspace DOM events: unknown closed flag ${JSON.stringify(flag)} rejects ordinary preparation before uploading`, async t => {
    const { nodes, saves, uploads, requests, markerWrites, setClosed } = await setup(t, { subjectName: '数学', closed: true });
    setClosed(flag === 'missing' ? undefined : flag);
    nodes.draft.value = '关闭状态未知不可提交'; await nodes.draft.fire('input');
    nodes.files.files = [new File(['mock file bytes'], 'unknown-closed.txt', { type: 'text/plain' })];
    await nodes.files.fire('change');
    await until(() => !nodes['upload-pending'].disabled, 'unknown closed file queued');
    const start = requests.length;
    await nodes['prepare-submit'].click();
    assert.ok(requests.slice(start).includes('/api/LearningTask/GetDetail'));
    assert.equal(nodes['submit-review'].hidden, true);
    assert.equal(nodes['submit-consent'].checked, false);
    assert.equal(nodes['submit-confirm'].disabled, true);
    await nodes['submit-confirm'].fire('click');
    assert.equal(uploads.length, 0, 'unknown flag must be rejected before UploadDocument');
    assert.equal(saves.length, 0);
    assert.equal(markerWrites.length, 0);
  });
}
test('actual workspace DOM events: closed confirmation still rejects an account switch before marker or Save', async t => {
  const { nodes, saves, markerWrites, switchAccount } = await setup(t, { subjectName: '物理', closed: true });
  await prepare(nodes); switchAccount(); await confirm(nodes);
  assert.equal(saves.length, 0);
  assert.equal(markerWrites.length, 0);
  assert.match(nodes['sync-status'].textContent + nodes['submit-status'].textContent, /账号已切换/);
});
for (const remote of [
  { state: 3 }, { state: 4 }, { state: 5 },
  { remark: '学校已有的答案，不能覆盖' },
  { documents: [{ id: 91, name: 'server-answer.txt', type: '.txt', size: 11, url: 'https://example.test/server-answer' }] }
]) {
  test(`actual workspace DOM events: closed flag cannot bypass existing school submission ${JSON.stringify(remote)}`, async t => {
    const { nodes, saves, uploads, markerWrites, setRemote } = await setup(t, { subjectName: '数学', closed: true });
    setRemote(remote);
    nodes.draft.value = '不得覆盖学校已有内容'; await nodes.draft.fire('input');
    nodes.files.files = [new File(['mock file bytes'], 'must-not-upload.txt', { type: 'text/plain' })];
    await nodes.files.fire('change');
    await until(() => !nodes['upload-pending'].disabled, 'guarded local file queued');
    await nodes['prepare-submit'].click();
    assert.equal(nodes['submit-review'].hidden, true);
    assert.equal(nodes['submit-confirm'].disabled, true);
    await nodes['submit-confirm'].fire('click');
    assert.equal(uploads.length, 0);
    assert.equal(saves.length, 0);
    assert.equal(markerWrites.length, 0);
  });
}
test('actual workspace DOM events: remote content arriving after a closed preview is rechecked before marker or Save', async t => {
  const { nodes, saves, requests, markerWrites, setRemote } = await setup(t, { subjectName: '物理', closed: true });
  await prepare(nodes);
  setRemote({ remark: '另一个页面已经写入的答案' });
  const start = requests.length;
  await confirm(nodes);
  assert.ok(requests.slice(start).includes('/api/LearningTask/GetDetail'));
  assert.equal(nodes['submit-review'].hidden, true);
  assert.equal(nodes['submit-confirm'].disabled, true);
  assert.equal(saves.length, 0);
  assert.equal(markerWrites.length, 0);
});

test('retry waits for owning tab to release the lock without reloading or requesting data early', async t => {
  const { nodes, requests, saves } = await setup(t, { lockBlocked: true });
  assert.equal(nodes['retry-lock'].hidden, true);
  assert.equal(nodes.refresh.disabled, false);
  assert.ok(requests.includes('/api/LearningTask/GetList'));
  assert.equal(saves.length, 0);
});

test('queue progress uses file count and hides the write-ahead error until the upload actually fails', async t => {
  const { promise, resolve } = Promise.withResolvers();
  const { nodes, uploads, saves } = await setup(t, { deferredUpload: promise });
  nodes.files.files = [new File(['a'], 'first.txt'), new File(['b'], 'second.txt')];
  await nodes.files.fire('change');
  await until(() => !nodes['upload-pending'].disabled, 'files queued');
  const attempt = nodes['prepare-submit'].click();
  await until(() => uploads.length === 1, 'first file in flight');
  try {
    assert.equal(nodes['queue-progress'].hidden, false);
    assert.equal(nodes['queue-progress'].max, 2);
    assert.equal(nodes['prepare-submit'].disabled, true);
    assert.match(nodes['prepare-submit'].textContent, /1\/2/);
    assert.match(nodes['queue-status'].textContent, /1\/2/);
    assert.equal(nodes.queue.firstElementChild.dataset.state, 'uploading');
    assert.doesNotMatch(nodes.queue.firstElementChild.children[1].textContent, /未确认|失败/);
  } finally { resolve(); }
  await attempt;
  assert.equal(nodes['queue-progress'].hidden, true);
  assert.equal(uploads.length, 2);
  assert.equal(nodes['submit-review'].hidden, false);
  assert.equal(nodes['submit-confirm'].disabled, true);
  assert.equal(saves.length, 0);
});
