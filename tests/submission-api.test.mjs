import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SITE, getAccount, getSubmissionSnapshot, assertFirstSubmission,
  makeSubmissionPayload, submitAssignment, submissionMatches,
  MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES, UPLOAD_ACCEPT, UPLOAD_EXTENSIONS, uploadExtension, uploadTypeSupported
} from '../extension/school.mjs';

// Synthetic school responses only; every network-using test replaces fetch.
const attachment = (extra = {}) => ({ name: 'synthetic.pdf', size: 1234, url: '/synthetic/file.pdf', ...extra });
const snapshot = (extra = {}) => ({ state: 2, mode: 0, sourceType: 1, synced: 0, finishState: null, closed: false, remark: '', documents: [], ...extra });
const detail = (extra = {}) => ({ id: 123, learningTaskState: 2, mode: 0, sourceType: 1, isSynchroToMobiled: 0, finishState: null, isFirstSubmissionClosed: false, remark: '', learningTaskStudentDocuments: [], ...extra });
const hasCode = code => error => { assert.equal(error.code, code); return true; };
function mockFetch(t, data, extra = {}) {
  return t.mock.method(globalThis, 'fetch', async () => ({
    status: 200, ok: true, redirected: false, type: 'basic',
    text: async () => JSON.stringify({ state: 0, data, ...extra })
  }));
}

function confirmedSnapshot(payload, extra = {}) {
  return snapshot({ state: 3, remark: payload.remark,
    documents: payload.learningTaskStudentDocuments.map(({ name, url }) => ({ name, url })), ...extra });
}

test('Save uses exactly the real JSON fields, new attachment id=0 and extension-derived type', async t => {
  const fetch = mockFetch(t, true);
  const payload = makeSubmissionPayload('123', 'synthetic answer', [attachment()]);
  assert.deepEqual(payload, {
    learningTaskId: 123, remark: 'synthetic answer',
    learningTaskStudentDocuments: [{ id: 0, type: '.pdf', size: 1234, name: 'synthetic.pdf', url: `${SITE}/synthetic/file.pdf` }]
  });
  // Forged server IDs/type and unrelated client fields cannot enter the POST.
  const supplied = { ...payload, sort: 999, finaltype: 'forged',
    learningTaskStudentDocuments: [{ ...payload.learningTaskStudentDocuments[0], id: 999, type: 'forged', sort: 99, finaltype: 'forged' }] };
  await submitAssignment(supplied);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, `${SITE}/api/LearningTask/Save`);
  assert.equal(options.method, 'POST');
  assert.deepEqual(options.headers, { 'Content-Type': 'application/json' });
  assert.equal(options.credentials, 'include');
  assert.equal(options.redirect, 'manual');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.body, JSON.stringify(payload));
  assert.deepEqual(JSON.parse(options.body), payload);
  assert.doesNotMatch(options.body, /sort|finaltype|forged/);
});

test('text-only and attachment-only submissions are supported without inventing fields', async t => {
  const fetch = mockFetch(t, true);
  const textOnly = makeSubmissionPayload(123, 'only text', []);
  assert.deepEqual(textOnly, { learningTaskId: 123, remark: 'only text', learningTaskStudentDocuments: [] });
  await submitAssignment(textOnly);
  const fileOnly = makeSubmissionPayload(123, '', [attachment({ name: 'README' })]);
  assert.equal(fileOnly.learningTaskStudentDocuments[0].type, '');
  await submitAssignment(fileOnly);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(fetch.mock.calls[0].arguments[1].body, JSON.stringify(textOnly));
  assert.equal(fetch.mock.calls[1].arguments[1].body, JSON.stringify(fileOnly));
});

test('1000 characters and 10 valid attachments are accepted at their exact limits', () => {
  const payload = makeSubmissionPayload('123', 'x'.repeat(1000), Array.from({ length: 10 }, (_, index) => attachment({ name: `synthetic-${index}.pdf` })));
  assert.equal(payload.remark.length, 1000);
  assert.equal(payload.learningTaskStudentDocuments.length, 10);
});

test('upload limits and the original school format dictionary are exposed', () => {
  assert.equal(MAX_UPLOAD_FILES, 10);
  assert.equal(MAX_UPLOAD_BYTES, 300 * 1024 * 1024);
  for (const extension of ['pdf', 'docx', 'xlsx', 'pptx', 'txt', 'jpg', 'png', 'mp3', 'm4a', 'wav', 'mp4', 'mov', 'zip', 'rar', '7z']) {
    assert.ok(UPLOAD_EXTENSIONS.includes(extension), extension);
    assert.ok(UPLOAD_ACCEPT.split(',').includes(`.${extension}`), extension);
  }
  assert.equal(uploadExtension(' RECORDING.M4A '), 'm4a');
  assert.equal(uploadExtension('README'), '');
  assert.equal(uploadTypeSupported('recording.m4a'), true);
  assert.equal(uploadTypeSupported('VIDEO.MOV'), true);
  assert.equal(uploadTypeSupported('archive.tar.gz'), true);
  assert.equal(uploadTypeSupported('README'), true);
  assert.equal(uploadTypeSupported('setup.exe'), false);
  const payload = makeSubmissionPayload(123, '', [
    attachment({ name: 'recording.m4a' }), attachment({ name: 'video.mov' }),
    attachment({ name: 'deck.pptx' }), attachment({ name: 'archive.7z' })
  ]);
  assert.deepEqual(payload.learningTaskStudentDocuments.map(doc => doc.type), ['.m4a', '.mov', '.pptx', '.7z']);
});

test('300 MiB attachment boundary is accepted and one byte over is rejected', async t => {
  const fetch = mockFetch(t, true);
  const atLimit = makeSubmissionPayload(123, '', [attachment({ size: MAX_UPLOAD_BYTES })]);
  assert.equal(atLimit.learningTaskStudentDocuments[0].size, MAX_UPLOAD_BYTES);
  assert.throws(() => makeSubmissionPayload(123, '', [attachment({ size: MAX_UPLOAD_BYTES + 1 })]), hasCode('input'));
  assert.equal(fetch.mock.callCount(), 0);
});

for (const [name, id, remark, files] of [
  ['answer over 1000 characters', 123, 'x'.repeat(1001), []],
  ['over 10 attachments', 123, '', Array.from({ length: 11 }, () => attachment())],
  ['empty content', 123, '', []],
  ['whitespace-only content', 123, ' \n\t ', []],
  ['non-string remark', 123, null, []],
  ['non-array attachments', 123, 'answer', null],
  ...[0, -1, '0', '-1', 'abc', '1.5', '1e2', '1/2', '1?x', null, undefined, Number.MAX_SAFE_INTEGER + 1].map(id => [`invalid ID ${String(id)}`, id, 'answer', []]),
  ...['javascript:alert(1)', 'http://example.test/a', '//example.test/a', 'https://user:pass@example.test/a', '/bad\\path', '/bad\npath', 'not-a-url'].map(url => [`invalid URL ${JSON.stringify(url)}`, 123, '', [attachment({ url })]]),
  ...['setup.exe', 'program.apk', 'disk.iso', 'script.ps1'].map(name => [`unsupported attachment format ${name}`, 123, '', [attachment({ name })]]),
  ['empty attachment name', 123, '', [attachment({ name: ' ' })]],
  ['zero attachment size', 123, '', [attachment({ size: 0 })]],
  ['fractional attachment size', 123, '', [attachment({ size: 1.5 })]],
  ['oversized attachment', 123, '', [attachment({ size: 300 * 1024 * 1024 + 1 })]]
]) {
  test(`payload rejects ${name} before any fetch`, async t => {
    const fetch = mockFetch(t, true);
    assert.throws(() => makeSubmissionPayload(id, remark, files), hasCode('input'));
    await assert.rejects(submitAssignment({ learningTaskId: id, remark, learningTaskStudentDocuments: files }), hasCode('input'));
    assert.equal(fetch.mock.callCount(), 0);
  });
}

test('snapshot reads GetDetail with GET only and normalizes real school fields', async t => {
  const fetch = mockFetch(t, detail({ learningTaskState: '3', remark: 'synthetic answer',
    learningTaskStudentDocuments: [{ id: 456, name: 'synthetic.pdf', url: '/synthetic/file.pdf' }] }));
  const actual = await getSubmissionSnapshot('123');
  assert.deepEqual(actual, snapshot({ state: 3, remark: 'synthetic answer', documents: [{ name: 'synthetic.pdf', url: `${SITE}/synthetic/file.pdf` }] }));
  assert.equal(fetch.mock.callCount(), 1);
  const [rawURL, options] = fetch.mock.calls[0].arguments;
  const url = new URL(rawURL);
  assert.equal(url.origin, SITE);
  assert.equal(url.pathname, '/api/LearningTask/GetDetail');
  assert.deepEqual([...url.searchParams], [['learningTaskId', '123']]);
  assert.equal(options.method, 'GET');
  assert.equal(options.body, undefined);
  assert.doesNotMatch(rawURL, /ContinueAnswer|Save/);
});

for (const [name, data] of [
  ['mismatched task ID', detail({ id: 456 })],
  ['missing task ID', detail({ id: undefined })],
  ['unknown state', detail({ learningTaskState: 99 })],
  ['missing student documents', detail({ learningTaskStudentDocuments: undefined })],
  ['non-string answer', detail({ remark: {} })],
  ['unsafe student URL', detail({ learningTaskStudentDocuments: [{ name: 'x', url: 'javascript:x' }] })],
  ['missing student filename', detail({ learningTaskStudentDocuments: [{ url: '/synthetic/file' }] })]
]) {
  test(`snapshot rejects ${name}`, async t => {
    const fetch = mockFetch(t, data);
    await assert.rejects(getSubmissionSnapshot(123), hasCode('format'));
    assert.equal(fetch.mock.callCount(), 1);
  });
}

test('snapshot rejects invalid task ID without making a request', async t => {
  const fetch = mockFetch(t, detail());
  await assert.rejects(getSubmissionSnapshot('../Save'), hasCode('input'));
  assert.equal(fetch.mock.callCount(), 0);
});

test('only untouched mode=0 open pending work passes first-submission preflight', () => {
  assert.doesNotThrow(() => assertFirstSubmission(snapshot()));
  assert.doesNotThrow(() => assertFirstSubmission(snapshot({ remark: ' \r\n ' })));
  for (const changed of [
    ...[3, 4, 5, 0, '2'].map(state => ({ state })),
    ...[1, 2, '0', null, undefined].map(mode => ({ mode })),
    ...[true, 0, 'false', null, undefined].map(closed => ({ closed })),
    { remark: 'existing answer' }, { documents: [{ name: 'existing.pdf', url: `${SITE}/existing.pdf` }] }
  ]) assert.throws(() => assertFirstSubmission(snapshot(changed)), hasCode('input'));
});

for (const [name, changed] of [
  ['LMS task', { sourceType: 2 }],
  ['fractional sourceType', { sourceType: 1.5 }],
  ['string sourceType', { sourceType: '1' }],
  ['missing sourceType', { sourceType: undefined }],
  ['null sourceType', { sourceType: null }],
  ['synchronized task', { synced: 1 }],
  ['string synchronization flag', { synced: '0' }],
  ['missing synchronization flag', { synced: undefined }],
  ['null synchronization flag', { synced: null }],
  ['boolean synchronization flag', { synced: false }],
  ['exempted task', { finishState: 6 }],
  ['string finishState', { finishState: '0' }],
  ['fractional finishState', { finishState: 1.5 }],
  ['missing finishState', { finishState: undefined }]
]) {
  test(`first-submission preflight rejects ${name}`, () => {
    assert.throws(() => assertFirstSubmission(snapshot(changed)), hasCode('input'));
  });
}

test('first-submission preflight permits null or non-exempt integer finishState', () => {
  for (const finishState of [null, 0, 1, 5]) {
    assert.doesNotThrow(() => assertFirstSubmission(snapshot({ finishState })));
  }
});

test('matching requires submitted state, exact answer, and all attachment names and URLs', () => {
  const payload = makeSubmissionPayload(123, 'line one\r\nline two', [attachment(), attachment({ name: 'second.txt', url: '/synthetic/second.txt' })]);
  for (const state of [3, 4, 5]) {
    assert.equal(submissionMatches(confirmedSnapshot(payload, { state }), payload), true);
  }
  const normalized = confirmedSnapshot(payload, { remark: 'line one\nline two' });
  normalized.documents.reverse();
  assert.equal(submissionMatches(normalized, payload), true);
  const trimmed = confirmedSnapshot(payload, { remark: '  line one\rline two\r\n' });
  assert.equal(submissionMatches(trimmed, payload), true);
  for (const changed of [
    { state: 2 }, { state: '3' }, { state: 99 }, { remark: 'different answer' },
    { remark: 'line one line two' },
    { documents: [] },
    { documents: [...normalized.documents, { name: 'extra.txt', url: `${SITE}/extra.txt` }] },
    { documents: normalized.documents.map((doc, index) => index ? doc : { ...doc, name: 'wrong.pdf' }) },
    { documents: normalized.documents.map((doc, index) => index ? doc : { ...doc, url: `${SITE}/wrong.pdf` }) },
    { documents: [normalized.documents[0], normalized.documents[0]] }
  ]) assert.equal(submissionMatches(confirmedSnapshot(payload, changed), payload), false);
});

test('submitted state alone cannot confirm text-only or attachment-only payloads', () => {
  const textOnly = makeSubmissionPayload(123, 'expected answer', []);
  assert.equal(submissionMatches(snapshot({ state: 3 }), textOnly), false);
  assert.equal(submissionMatches(confirmedSnapshot(textOnly), textOnly), true);
  const fileOnly = makeSubmissionPayload(123, '', [attachment()]);
  assert.equal(submissionMatches(snapshot({ state: 3 }), fileOnly), false);
  assert.equal(submissionMatches(confirmedSnapshot(fileOnly), fileOnly), true);
});

for (const data of [false, null, 1, 'true', {}, []]) {
  test(`Save rejects non-true data ${JSON.stringify(data)} without retry`, async t => {
    const fetch = mockFetch(t, data);
    await assert.rejects(submitAssignment(makeSubmissionPayload(123, 'synthetic answer', [])), hasCode('format'));
    assert.equal(fetch.mock.callCount(), 1);
  });
}

for (const data of [{ studentInfoId: 123, isAuthenticated: false }, { studentInfoId: 'unknown' }, { studentInfoId: null }]) {
  test(`invalid account identity is rejected: ${JSON.stringify(data)}`, async t => {
    mockFetch(t, data);
    await assert.rejects(getAccount(), hasCode('auth'));
  });
}

for (const operation of ['snapshot', 'save']) {
  test(`${operation} rejects an authentication failure without another request`, async t => {
    const fetch = mockFetch(t, null, { state: 401, msg: 'synthetic session expired' });
    if (operation === 'snapshot') await assert.rejects(getSubmissionSnapshot(123), hasCode('auth'));
    else await assert.rejects(submitAssignment(makeSubmissionPayload(123, 'synthetic answer', [])), hasCode('auth'));
    assert.equal(fetch.mock.callCount(), 1);
  });
}
