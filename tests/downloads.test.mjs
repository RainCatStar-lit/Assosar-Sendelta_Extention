import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LOCATION, attachmentUrl, canPickDirectory, directoryLabel, downloadToDirectory,
  hasDirectoryPermission, readDownloadJob, saveDownloadJob, uniqueFilename
} from '../extension/downloads.mjs';

test('download directory labels and attachment URL checks', () => {
  assert.equal(directoryLabel(null), DEFAULT_LOCATION);
  assert.equal(directoryLabel({ name: 'Desktop' }), '桌面');
  assert.equal(directoryLabel({ name: '桌面' }), '桌面');
  assert.equal(directoryLabel({ name: '作业附件' }), '作业附件');
  assert.equal(attachmentUrl('https://sendeltastudent.schoolis.cn/api/file/1'), 'https://sendeltastudent.schoolis.cn/api/file/1');
  assert.equal(attachmentUrl('http://example.com/a.pdf'), null);
  assert.equal(attachmentUrl('https://user:pass@example.com/a.pdf'), null);
  assert.equal(attachmentUrl('javascript:alert(1)'), null);
  assert.equal(canPickDirectory(), false);
});

test('duplicate attachment file names get numeric suffixes before the extension', () => {
  assert.equal(uniqueFilename('实验报告.pdf'), '实验报告.pdf');
  assert.equal(uniqueFilename('实验报告.pdf', new Set(['实验报告.pdf'])), '实验报告 (1).pdf');
  assert.equal(uniqueFilename('实验报告.pdf', new Set(['实验报告.pdf', '实验报告 (1).pdf'])), '实验报告 (2).pdf');
  assert.equal(uniqueFilename('README', new Set(['README'])), 'README (1)');
});

test('directory permission helper checks grants and can request readwrite access', async () => {
  assert.equal(await hasDirectoryPermission(null), false);
  assert.equal(await hasDirectoryPermission({}), true);
  const none = { queryPermission: async () => 'prompt', requestPermission: async () => 'denied' };
  assert.equal(await hasDirectoryPermission(none), false);
  assert.equal(await hasDirectoryPermission(none, { request: true }), false);
  let asked = false;
  const ask = { queryPermission: async () => 'prompt', requestPermission: async () => { asked = true; return 'granted'; } };
  assert.equal(await hasDirectoryPermission(ask, { request: true }), true);
  assert.equal(asked, true);
  assert.equal(await hasDirectoryPermission({ queryPermission: async () => 'granted' }), true);
});

test('downloads save files with deduplicated names and report failures', async () => {
  const files = new Map();
  const directory = {
    name: '作业附件',
    keys: async function* () { yield* files.keys(); },
    getFileHandle: async name => ({
      createWritable: async () => {
        let content = '';
        return {
          write: async data => { content += typeof data === 'string' ? data : await data.text(); },
          close: async () => { files.set(name, content); },
          abort: async () => {}
        };
      }
    }),
    removeEntry: async name => { files.delete(name); }
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).endsWith('/bad')) return { ok: true, status: 200, headers: { get: () => 'text/html; charset=utf-8' }, blob: async () => new Blob(['<html>']) };
    if (String(url).endsWith('/fail')) return { ok: false, status: 500, headers: { get: () => '' }, blob: async () => new Blob(['']) };
    return { ok: true, status: 200, headers: { get: () => 'application/pdf' }, blob: async () => new Blob([`PDF:${url}`]) };
  };
  try {
    const progress = [];
    const results = await downloadToDirectory(directory, [
      { name: 'report.pdf', url: 'https://example.com/a.pdf' },
      { name: 'report.pdf', url: 'https://example.com/b.pdf' },
      { name: 'bad.html', url: 'https://example.com/bad' },
      { name: 'fail.pdf', url: 'https://example.com/fail' },
      { name: 'unsafe.txt', url: 'http://example.com/x' }
    ], { onProgress: message => progress.push(message) });
    assert.deepEqual(results.map(item => [item.name, item.ok]), [
      ['report.pdf', true], ['report (1).pdf', true], ['bad.html', false], ['fail.pdf', false], ['unsafe.txt', false]
    ]);
    assert.equal(files.get('report.pdf'), 'PDF:https://example.com/a.pdf');
    assert.equal(files.get('report (1).pdf'), 'PDF:https://example.com/b.pdf');
    assert.equal(files.has('bad.html'), false);
    assert.equal(files.has('fail.pdf'), false);
    assert.ok(progress.some(message => message.includes('正在下载 1/5')));
    assert.ok(progress.some(message => message.includes('下载失败 3/5')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('download jobs are stored in session storage and consumed once', async () => {
  const store = new Map();
  globalThis.chrome = {
    storage: {
      session: {
        set: async values => { for (const [key, value] of Object.entries(values)) store.set(key, value); },
        get: async key => ({ [key]: store.get(key) }),
        remove: async key => { store.delete(key); }
      }
    }
  };
  try {
    const token = await saveDownloadJob([{ name: '资料.pdf', url: 'https://example.com/1', ignored: true }], '第一次作业', '物理');
    assert.match(token, /^[0-9a-f-]{36}$/);
    const job = await readDownloadJob(token);
    assert.deepEqual(job, { attachments: [{ name: '资料.pdf', url: 'https://example.com/1' }], title: '第一次作业', subject: '物理' });
    assert.equal(await readDownloadJob(token), null);
  } finally {
    delete globalThis.chrome;
  }
});
