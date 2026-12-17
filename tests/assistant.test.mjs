import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planStudy, organizeText, askDeepSeek } from '../extension/assistant.mjs';

const now = Date.parse('2026-12-16T08:00:00+08:00');
const task = (id, endTime, learningTaskState = 2) => ({ id, endTime, learningTaskState });
test('focus blocks prioritize unsubmitted work with real deadlines and leave breaks', () => {
  const items = [task('c'), task('b', '2026-12-16 10:00'), task('a', '2026-12-16 08:12'),
    task('late', '2026-12-15'), task('local', '2026-12-16', 2), task('submitted', '2026-12-17', 3)];
  const { blocks, skipped } = planStudy(items, 60, now, new Set(['local']));
  assert.deepEqual(blocks.map(b => [b.task.id, b.minutes]), [['a', 12], ['b', 25], ['c', 8]]);
  assert.equal(blocks[1].start - blocks[0].finish, 5 * 60_000);
  assert.equal(blocks.at(-1).finish, now + 55 * 60_000);
  assert.deepEqual(skipped.map(s => s.task.id), ['late', 'local']);
  assert.equal(items[0].id, 'c');
});
test('focus never gives an expired slot or fills more than the selected budget', () => {
  const { blocks, skipped } = planStudy([task('first', '2026-12-16 08:25'), task('second', '2026-12-16 08:28'), task('third')], 30, now);
  assert.equal(blocks.length, 1);
  assert.match(skipped[0].reason, /立即/);
  assert.match(skipped[1].reason, /下次/);
});
test('local processing extracts Chinese and English requirements, de-duplicates and splits steps', () => {
  const text = '阅读第三章。请于明天 12:00 前提交。Upload one PDF. Upload one PDF.';
  const output = organizeText(text);
  assert.match(output, /时间\n• 请于明天/);
  assert.match(output, /任务\n• 阅读第三章/);
  assert.equal(output.match(/Upload/g).length, 1);
  assert.match(organizeText('1）查资料，然后整理文献；2）复习课堂讲义', true), /^1\. 查资料\n2\. 整理文献\n3\. 复习课堂讲义/);
  assert.equal(organizeText('  '), '');
});

const request = { key: 'test-secret-placeholder', mode: 'summary', text: '仅发送这一段。', consent: true };
test('explicit consent and optional permission are required before any request', async () => {
  let prompts = 0, posts = 0;
  const io = { grant: async () => { prompts++; return false; }, post: () => { posts++; } };
  for (const input of [{ consent: false }, { consent: undefined }, { mode: 'custom' }, { text: request.key }, { text: 'a'.repeat(10001) }, { key: 'invalid\r\nheader' }]) {
    await assert.rejects(askDeepSeek({ ...request, ...input }, io));
  }
  assert.equal(prompts, 0);
  await assert.rejects(askDeepSeek(request, io), /未获得/);
  assert.equal(prompts, 1);
  assert.equal(posts, 0);
});
test('simulated DeepSeek call contains only a fixed instruction and reviewed text, with no redirects, referrer, or cookies', async () => {
  for (const mode of ['summary', 'zh', 'en', 'steps', 'schedule', 'grades']) {
    let sent;
    const answer = await askDeepSeek({ ...request, mode, account: 'Private', items: ['Private'], history: 'Private' }, {
      grant: async () => true, post: async (url, init) => {
        sent = { url, init };
        return { ok: true, json: async () => ({ choices: [{ message: { content: '<b>Plain text</b>' } }] }) };
      }
    });
    assert.equal(answer, '<b>Plain text</b>');
    assert.equal(sent.url, 'https://api.deepseek.com/chat/completions');
    assert.equal(sent.init.method, 'POST');
    assert.equal(sent.init.headers.Authorization, 'Bearer ' + request.key);
    assert.equal(sent.init.credentials, 'omit');
    assert.equal(sent.init.redirect, 'error');
    assert.equal(sent.init.referrerPolicy, 'no-referrer');
    assert.equal(sent.init.cache, 'no-store');
    assert.doesNotMatch(sent.init.body, /Private|test-secret-placeholder/);
    const data = JSON.parse(sent.init.body);
    assert.deepEqual(data.messages.map(m => m.role), ['system', 'user']);
    assert.equal(data.messages[1].content, request.text);
    assert.equal(data.model, 'deepseek-flash');
    assert.deepEqual(data.thinking, { type: 'disabled' });
  }
});
test('closing the view during an optional-permission prompt cancels before dispatch', async () => {
  const controller = new AbortController();
  let sent = false;
  await assert.rejects(askDeepSeek({ ...request, signal: controller.signal }, {
    grant: async () => { controller.abort(); return true; },
    post: async () => { sent = true; }
  }), /停止/);
  assert.equal(sent, false);
});
test('API errors never echo provider messages or trigger automatic retries', async () => {
  for (const status of [401, 402, 429, 502, null]) {
    let calls = 0;
    await assert.rejects(askDeepSeek(request, {
      grant: async () => true,
      post: async () => {
        calls++;
        if (!status) throw new Error('Private network details');
        return { ok: false, status, json: async () => ({ error: 'Private' }) };
      }
    }), error => !error.message.includes('Private'));
    assert.equal(calls, 1);
  }
});
