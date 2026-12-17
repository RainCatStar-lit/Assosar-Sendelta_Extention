import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { SITE, SchoolError, getAccount, getAssignments, getAssignment, uploadAttachment, groupAssignments, compareAssignmentDeadlines } from '../extension/school.mjs';

function stubFetch(t, ...steps) {
  let index = 0;
  return t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, SITE);
    assert.equal(options.credentials, 'include');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.cache, 'no-store');
    assert.ok(options.signal instanceof AbortSignal);
    const step = steps[index++];
    assert.ok(step, 'unexpected extra request');
    return typeof step === 'function' ? step(url, options) : step;
  });
}

const success = (data) => Response.json({ state: 0, data });
const hasCode = (code) => (error) => error instanceof SchoolError && error.code === code;
const semester = { id: 123, isNow: true, name: '示例学期', startDate: '2026-08-01T00:00:00', endDate: '2027-01-31T00:00:00' };
const row = (id) => ({ id, name: `Task ${id}`, subjectName: '数学', endTime: '2026-09-01', learningTaskState: '2', extra: 'discard' });

test('account returns only the stable session student ID', async (t) => {
  const fetchMock = stubFetch(t, (url, { method }) => {
    assert.equal(url.pathname, '/api/MemberShip/GetCurrentStudentInfo');
    assert.equal(method, 'GET');
    return success({ isAuthenticated: true, studentInfoId: 42, loginName: 'example' });
  }, success({ isAuthenticated: true, studentInfoId: '42', loginName: 'renamed' }));
  assert.equal(await getAccount(), '42');
  assert.equal(await getAccount(), '42');
  assert.equal(fetchMock.mock.callCount(), 2);
});

test('identity fails closed without a trusted ID or with an explicit unauthenticated response', async (t) => {
  stubFetch(t, success({ loginName: 'not-an-id', orgId: 2 }), success({ isAuthenticated: false, studentInfoId: 42 }),
    success({ isAuthenticated: 'false', studentInfoId: 42 }), success({ studentInfoId: 0 }));
  for (let index = 0; index < 4; index++) await assert.rejects(getAccount(), hasCode('auth'));
});

test('HTTP authentication errors, login redirect, HTML login and business login are auth failures', async (t) => {
  const fetchMock = stubFetch(t,
    new Response('', { status: 401 }),
    new Response('', { status: 403 }),
    new Response('', { status: 302, headers: { location: '/login' } }),
    new Response('<html><form><input type="password"></form></html>'),
    Response.json({ state: -1, msgCN: '请重新登录' }),
    new Response('<html><title>502 Bad Gateway</title></html>'));
  await assert.rejects(getAssignments(), hasCode('auth')); // No fallback semester or additional request.
  await assert.rejects(getAccount(), hasCode('auth'));
  await assert.rejects(getAssignment('44'), hasCode('auth'));
  await assert.rejects(getAssignment('45'), hasCode('auth'));
  await assert.rejects(uploadAttachment(new Blob(['x'])), hasCode('auth'));
  await assert.rejects(getAssignments(), hasCode('format'));
  assert.equal(fetchMock.mock.callCount(), 6);
});

test('reads all declared list pages, even if backend caps the requested page size', async (t) => {
  const fetchMock = stubFetch(t, (url) => {
    assert.equal(url.pathname, '/api/School/GetSchoolSemesters');
    return success([semester]);
  }, ...[1, 2, 3].map((page) => (url, { method }) => {
    assert.equal(method, 'GET');
    assert.equal(url.pathname, '/api/LearningTask/GetList');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      semesterId: '123', subjectId: 'null', typeId: 'null', key: '', beginTime: '2026-08-01',
      endTime: '2027-01-31', mode: 'null', pageIndex: String(page), pageSize: '500'
    });
    return success({ totalCount: '3', list: [row(page)] });
  }));
  const start = Date.now();
  const data = await getAssignments();
  assert.deepEqual(data.semester, { id: '123', name: '示例学期', begin: '2026-08-01', end: '2027-01-31' });
  assert.deepEqual(data.items, [1, 2, 3].map((id) => ({ id: String(id), name: `Task ${id}`, subjectName: '数学', endTime: '2026-09-01', learningTaskState: 2 })));
  assert.ok(data.updatedAt >= start && data.updatedAt <= Date.now());
  assert.equal(fetchMock.mock.callCount(), 4);
});

test('can detect a semester by dates and return an empty list', async (t) => {
  stubFetch(t, success([{ ...semester, isNow: false, startDate: '2000-01-01', endDate: '2099-12-31' }]), success({ totalCount: 0, list: [] }));
  assert.deepEqual((await getAssignments()).items, []);
});

test('missing current semester and incomplete pagination do not look like a fresh empty list', async (t) => {
  const fetchMock = stubFetch(t, success([]), success([semester]), success({ totalCount: 3, list: [row(1)] }), success({ totalCount: 3, list: [] }));
  await assert.rejects(getAssignments(), hasCode('format'));
  await assert.rejects(getAssignments(), hasCode('format'));
  assert.equal(fetchMock.mock.callCount(), 4);
});

test('detail returns inert text and validated, typed attachment URLs', async (t) => {
  const description = '<img src=x onerror="throw 1">';
  stubFetch(t, (url) => {
    assert.equal(url.pathname, '/api/LearningTask/GetDetail');
    assert.deepEqual(Object.fromEntries(url.searchParams), { learningTaskId: '44' });
    return success({ learningTaskName: '示例', content: description,
      learningTaskDocuments: [
        { name: '<b>题目</b>', url: 'https://cdn.example.test/tasks/task.pdf' },
        { url: 'javascript:throw new Error()' }, { url: 'data:text/html,x' }, { url: 'http://example.test' },
        { url: '//example.test' }, { url: 'https://user:password@example.test' }, { url: '/\\example.test' }
      ],
      learningTaskStudentDocuments: [{ url: '/student/document.pdf' }],
      teacherCommentDocuments: [{ name: '评语', url: 'https://cdn.example.test/comment.pdf' }]
    });
  });
  assert.deepEqual(await getAssignment(44), { title: '示例', description, attachments: [
    { name: '<b>题目</b>', url: 'https://cdn.example.test/tasks/task.pdf', kind: '任务附件' },
    { name: '未命名附件', url: `${SITE}/student/document.pdf`, kind: '学生附件' },
    { name: '评语', url: 'https://cdn.example.test/comment.pdf', kind: '教师评语附件' }
  ] });
  await assert.rejects(getAssignment('44&other=3'), hasCode('input'));
});

const file = new File(['synthetic'], 'sample.txt', { type: 'text/plain' });

test('upload sends one multipart fileBase POST and returns the validated URL', async (t) => {
  const fetchMock = stubFetch(t, async (url, { method, body }) => {
    assert.equal(url.pathname, '/api/LearningTask/UploadDocument');
    assert.equal(method, 'POST');
    assert.ok(body instanceof FormData);
    assert.deepEqual([...body.keys()], ['fileBase']);
    assert.equal(body.get('fileBase').name, file.name);
    assert.equal(await body.get('fileBase').text(), 'synthetic');
    // Schema retained from the historical upload capture; values are synthetic.
    return success({ url: 'https://cdn.example.test/upload/sample.txt', pdfUrl: null });
  });
  const diagnostic = {};
  assert.deepEqual(await uploadAttachment(file, diagnostic), { url: 'https://cdn.example.test/upload/sample.txt' });
  assert.deepEqual(diagnostic, { http: 200, state: 0 });
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('upload rejects HTTP failure, nonzero business state, unknown state and unsafe URL without retry', async (t) => {
  const safeURL = 'https://cdn.example.test/upload/sample.txt';
  const fetchMock = stubFetch(t,
    Response.json({ state: 0, data: { url: safeURL } }, { status: 500 }),
    Response.json({ state: 1, msg: 'DO NOT SHOW', data: { url: safeURL } }),
    Response.json({ data: { url: safeURL } }),
    success({ url: 'javascript:alert(1)' }));
  await assert.rejects(uploadAttachment(file), hasCode('http'));
  await assert.rejects(uploadAttachment(file), (error) => hasCode('api')(error) && !error.message.includes('DO NOT SHOW'));
  await assert.rejects(uploadAttachment(file), hasCode('format'));
  await assert.rejects(uploadAttachment(file), hasCode('format'));
  assert.equal(fetchMock.mock.callCount(), 4);
});

test('request timeout covers reading the body and stays distinct from network failure', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let bodyStarted;
    const started = new Promise((resolve) => { bodyStarted = resolve; });
    stubFetch(t, (_url, { signal }) => ({ status: 200, ok: true, text: () => {
      bodyStarted();
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    } }), () => { throw new TypeError('failed to fetch'); });
    const pending = assert.rejects(getAccount(), hasCode('timeout'));
    await started;
    mock.timers.tick(15_000);
    await pending;
    await assert.rejects(getAccount(), hasCode('network'));
  } finally {
    mock.timers.reset();
  }
});

test('grouped by subject, then pending ascending and remaining descending by deadline', () => {
  const items = [
    { id: '1', subjectName: '数学 (A)', learningTaskState: 3, endTime: '2026-08-01' },
    { id: '2', subjectName: '数学（B）', learningTaskState: 2, endTime: '2026-08-03' },
    { id: '3', subjectName: '数学', learningTaskState: 3, endTime: '2026-08-04' },
    { id: '4', subjectName: '数学', learningTaskState: 2, endTime: '2026-08-02' },
    { id: '5', subjectName: '数学', learningTaskState: 2, endTime: '' },
    { id: '6', subjectName: '', learningTaskState: 2, endTime: '' }
  ];
  const groups = groupAssignments(items);
  assert.deepEqual(groups.map(({ name, items: entries }) => [name, entries.map(({ id }) => id)]), [
    ['数学', ['4', '2', '5', '3', '1']], ['未分科', ['6']]
  ]);
  const crossSubjectTask = { id: '7', subjectName: '英语', learningTaskState: 2, endTime: '2026-08-01' };
  assert.deepEqual([...items, crossSubjectTask].sort(compareAssignmentDeadlines).map(({ id }) => id), ['7', '4', '2', '5', '6', '3', '1']);
  assert.deepEqual(items.map(({ id }) => id), ['1', '2', '3', '4', '5', '6']);
});
