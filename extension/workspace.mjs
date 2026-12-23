import { SITE, getAccount, getAssignments, getAssignment, uploadAttachment, groupAssignments, compareAssignmentDeadlines, deadlineTime, getSubmissionSnapshot, assertSubmissionAttempt, makeSubmissionPayload, submitAssignment, submissionMatches, MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES, uploadTypeSupported, UPLOAD_ACCEPT } from './school.mjs';
import { submitOnce } from './submissions.mjs';
import { readCache, writeCache, readDraft, writeDraft, listUploads, putUpload, deleteUpload, clearAccount, readSubmission, writeSubmission } from './storage.mjs';
import { mountAttachments } from './attachments.mjs';
import { attachmentUrl, chooseDownloadDirectory, directoryLabel, downloadToDirectory, getDownloadDirectory, hasDirectoryPermission, openDownloadPage } from './downloads.mjs';
import { pendingUploads, uploadQueue } from './uploads.mjs';
import { readMarks, toggleMark, clearMarks, groupByDate, relativeDue, nextPending, schoolDay, ASSIGNMENT_STATUSES, assignmentStatus, filterAssignments } from './assignment.mjs';
import { mountShell } from './shell.mjs';

const $ = (id) => document.getElementById(id);
const inPanel = location.hash === '#panel' && window.parent !== window;
const inTakeover = location.hash === '#takeover' && window.parent !== window;
const inFrame = inPanel || inTakeover;
if (inFrame) {
  document.body.classList.add('embedded');
  if (inTakeover) document.body.classList.add('takeover');
  $('panel-close').hidden = false;
  $('panel-close').textContent = inTakeover ? '退出接管' : '收起';
  const close = () => window.parent.postMessage('sendelta:close-panel', SITE);
  $('panel-close').addEventListener('click', close);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]') && !busy) close(); });
}
const shell = mountShell();
const states = { 1: '未发布', 2: '未提交', 3: '已提交', 4: '已批改', 5: '批改中' };
const MAX_FILE = MAX_UPLOAD_BYTES;
const MAX_QUEUE = MAX_UPLOAD_FILES;
const shortDeadline = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const draftWrites = new Set();
const uploadLinks = new Map(); // 可能带临时签名的链接仅保留在本页内存
const submittedPayloads = new Map();
let submissionMarker = null, preparedSubmission = null, preparedClosed = null;
let account, cache, task, queue = [];
let busy = false, detailBusy = false, ready = false, localReady = false, epoch = 0;
let draftWrite = Promise.resolve();
let lockBlocked = false, lockPending = false;
let marks = readMarks(null), upcoming;
let statusFilter = 'pending';
let uploading = null;
let listDay, nextChange = Infinity, lastMinute;
const countdowns = [];
let reminderEnabled = false, reminderKnown = false, reminderBusy = false, reminderTicket = 0;
let detailAttachments = [], downloadDirectory = null, downloadDirLoaded = false, downloadBusy = false;
const resetAttachments = mountAttachments({ getItems: () => cache?.items ?? [], getAccount: () => account, verifyAccount, getTask: () => task });

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function say(id, text = '', error = false) {
  $(id).textContent = text;
  $(id).dataset.error = String(error);
}
function statusButtons() {
  return typeof document.querySelectorAll === 'function' ? [...document.querySelectorAll('.overview [data-status]')] : [];
}
function describe(error) {
  const message = error?.message || '';
  if (/extension context invalidated/i.test(message)) return '扩展刚刚重新载入，当前页面已与扩展断开。请关闭本页后重新从校宝打开学习空间。';
  return message || '发生未知错误，请重试。';
}
function syncFailure(error, cached) {
  const message = error?.code === 'auth'
    ? '未连接校宝。已保存的本机草稿、附件和设置仍可使用；连接后点「同步作业」即可更新。'
    : describe(error);
  return message + (cached ? ' 当前显示上次同步的缓存。' : '');
}
function descriptionText(value) {
  if (!/<\/?[a-z][\w-]*(?:\s[^>]*|\/?)>/i.test(value)) return value;
  // The fragment stays in an inert template. Never move its nodes into the live page.
  const template = document.createElement('template');
  template.innerHTML = value;
  template.content.querySelectorAll('script, style, template').forEach(node => node.remove());
  template.content.querySelectorAll('br, p, div, li, tr, h1, h2, h3, h4').forEach(node => node.after('\n'));
  return template.content.textContent.trim();
}
function statusFor(item) {
  const label = states[item.learningTaskState] || '未知状态';
  let due = '无截止时间';
  if (item.endTime) {
    const time = new Date(deadlineTime(item.endTime));
    if (Number.isFinite(+time)) due = `截止 ${time.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`;
    if (item.learningTaskState === 2 && +time < Date.now()) return `${label} · ${due} · 已逾期`;
  }
  return `${label} · ${due}`;
}
function linkTo(text, href) {
  try {
    const url = new URL(href);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const link = element('a', text);
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  } catch { return null; }
}
function reminderControls() {
  const button = $('reminder-toggle');
  button.disabled = !ready || busy || !account || reminderBusy || !reminderKnown;
  button.textContent = reminderEnabled ? '关闭提醒' : '开启提醒';
}
function showReminderState() {
  say('reminder-status', reminderEnabled ? '已开启。浏览器关闭或校宝未登录时不会检查。' : '提醒未开启。');
}
async function loadReminder() {
  const owner = account;
  const ticket = ++reminderTicket;
  reminderBusy = reminderKnown = reminderEnabled = false;
  reminderControls();
  if (!owner) { say('reminder-status', '未连接校宝。连接并同步作业后才能检查提醒。'); return; }
  say('reminder-status', '正在读取提醒设置…');
  try {
    const response = await chrome.runtime.sendMessage({ type: 'reminders:get', account: owner });
    if (ticket !== reminderTicket) return;
    if (!response || response.error) throw new Error(response?.error || '无法读取提醒设置。');
    reminderEnabled = response.enabled === true;
    reminderKnown = true;
    showReminderState();
  } catch (error) {
    if (ticket === reminderTicket) say('reminder-status', `${describe(error)} 请刷新后重试。`, true);
  } finally { if (ticket === reminderTicket) reminderControls(); }
}
$('reminder-toggle').addEventListener('click', async () => {
  if (!account || !reminderKnown || reminderBusy) return;
  const owner = account, ticket = ++reminderTicket, enabled = !reminderEnabled;
  reminderBusy = true;
  reminderControls();
  try {
    if (enabled) {
      let granted = false;
      try { granted = await chrome.permissions.request({ permissions: ['notifications'] }); }
      catch { /* The browser may block the permission prompt in an embedded panel. */ }
      if (!granted) {
        if (ticket === reminderTicket) say('reminder-status', inPanel
          ? '未获得系统通知权限。若没看到授权提示，请关闭这个校宝标签页，再点浏览器工具栏的助手图标开启。'
          : '未获得系统通知权限，提醒没有开启。', true);
        return;
      }
    }
    if (ticket !== reminderTicket) return;
    say('reminder-status', '正在保存提醒设置…');
    const response = await chrome.runtime.sendMessage({ type: 'reminders:set', account: owner, enabled });
    if (ticket !== reminderTicket) return;
    if (!response || response.error) throw new Error(response?.error || '无法保存提醒设置。');
    reminderEnabled = response.enabled === true;
    showReminderState();
  } catch (error) {
    if (ticket === reminderTicket) say('reminder-status', describe(error), true);
  } finally {
    if (ticket === reminderTicket) { reminderBusy = false; reminderControls(); }
  }
});
function finishAction() {
  busy = false;
  controls();
  // A session change can interrupt an upload or a review. Repaint once the
  // operation is over so the shell can offer a fresh login instead of a spinner.
  if (!account) shell.update?.();
}
function controls() {
  const blocked = !ready || busy;
  const writable = task?.learningTaskState === 2 && !submissionMarker;
  $('refresh').disabled = blocked || detailBusy;
  $('refresh').hidden = lockBlocked;
  $('retry-lock').hidden = !lockBlocked;
  $('retry-lock').disabled = lockPending;
  $('task-pin').disabled = $('task-done').disabled = blocked || !task;
  $('next-pending').disabled = blocked || !upcoming;
  $('search').disabled = blocked || !cache;
  for (const button of statusButtons()) button.disabled = blocked || !cache;
  $('sort-mode').disabled = blocked || !cache;
  reminderControls();
  $('clear').disabled = blocked || !account;
  $('run-probe').disabled = blocked || !account;
  $('clear-confirm').disabled = blocked || !account;
  $('reload-detail').disabled = blocked || !task || detailBusy;
  $('back-list').disabled = blocked;
  $('files').disabled = blocked || !localReady || !writable;
  const pendingCount = pendingUploads(queue).length;
  $('upload-pending').disabled = blocked || detailBusy || !localReady || !writable || !pendingCount;
  $('upload-pending').textContent = pendingCount ? `仅上传 ${pendingCount} 个附件，不交作业` : '仅上传附件，不交作业';
  $('draft').disabled = blocked || !localReady || !task;
  $('draft').readOnly = !writable;
  $('task-pane').dataset.readOnly = String(!writable);
  $('prepare-submit').disabled = blocked || detailBusy || !localReady || !writable;
  $('prepare-submit').hidden = !!preparedSubmission || !writable;
  $('verify-submit').hidden = !!preparedSubmission;
  $('prepare-submit').textContent = uploading ? '正在准备附件 ' + uploading.index + '/' + uploading.total : '交这份作业';
  $('draft-count').textContent = String($('draft').value.length);
  $('submit-confirm').textContent = preparedClosed === true ? '确认尝试截止后提交' : '确认交作业';
  $('verify-submit').disabled = blocked || detailBusy || !localReady || !task;
  $('submit-consent').disabled = blocked || !preparedSubmission;
  $('submit-confirm').disabled = blocked || detailBusy || !preparedSubmission || !$('submit-consent').checked;
  $('submit-cancel').disabled = blocked;
  $('list').querySelectorAll('button').forEach((button) => { button.disabled = blocked; });
  $('queue').querySelectorAll('button').forEach((button) => { button.disabled = blocked || !localReady || ((detailBusy || !writable) && button.hasAttribute('data-upload')); });
  paintDownloadControls();
}

function setDownloadStatus(text = '', error = false) {
  const node = $('download-status');
  node.textContent = text;
  node.dataset.error = String(Boolean(error));
}
function paintDownloadControls() {
  const has = Boolean(task && detailAttachments.length);
  $('download-box').hidden = !has;
  if (!has) return;
  $('download-location').textContent = `下载位置：${directoryLabel(downloadDirectory)}`;
  $('download-pick').hidden = inFrame;
  $('download-note').textContent = inFrame
    ? '会打开独立下载页选择保存位置（默认桌面），之后会记住这个位置。'
    : '首次下载会在桌面打开文件夹选择窗口，确认后会记住位置。';
  $('download-attachments').disabled = busy || downloadBusy;
  $('download-pick').disabled = busy || downloadBusy;
  $('download-attachments').textContent = downloadBusy ? '正在下载…' : (inFrame || downloadDirectory) ? '一键下载附件' : '选择文件夹并下载';
}
function downloadReason(error) {
  if (error?.name === 'AbortError') return '已取消';
  if (error?.name === 'NotAllowedError') return '未授予文件夹权限';
  if (error?.name === 'SecurityError') return '无法访问该文件夹';
  if (error?.name === 'QuotaExceededError') return '磁盘空间不足';
  return error?.message || '未知错误';
}
async function startDownloadFromWorkspace() {
  if (busy || downloadBusy || !task || !detailAttachments.length) return;
  if (inFrame) {
    try {
      await openDownloadPage(detailAttachments, task.name || '作业附件', task.subjectName || '');
    } catch (error) {
      setDownloadStatus(`无法打开下载页：${downloadReason(error)}`, true);
    }
    return;
  }
  downloadBusy = true;
  paintDownloadControls();
  try {
    if (!downloadDirectory) {
      setDownloadStatus('请在桌面选择要保存附件的文件夹…');
      downloadDirectory = await chooseDownloadDirectory(null);
    } else if (!(await hasDirectoryPermission(downloadDirectory, { request: true }))) {
      setDownloadStatus('未授予文件夹写入权限，请重试或点击「更改位置」。', true);
      return;
    }
    setDownloadStatus('准备下载…');
    const results = await downloadToDirectory(downloadDirectory, detailAttachments, { onProgress: message => setDownloadStatus(message) });
    const failed = results.filter(item => !item.ok);
    if (!failed.length) {
      setDownloadStatus(`已保存 ${results.length} 个附件到「${directoryLabel(downloadDirectory)}」。`);
    } else {
      setDownloadStatus(`已保存 ${results.length - failed.length} 个，${failed.length} 个失败：${failed.map(item => `${item.name}（${downloadReason(item.error)}）`).join('、')}。可再次点击重试。`, true);
    }
  } catch (error) {
    setDownloadStatus(error?.name === 'AbortError' ? '已取消选择文件夹，未下载附件。' : `下载失败：${downloadReason(error)}`, true);
  } finally {
    downloadBusy = false;
    paintDownloadControls();
  }
}
async function pickDownloadDirectoryFromWorkspace() {
  if (busy || downloadBusy || !detailAttachments.length) return;
  downloadBusy = true;
  paintDownloadControls();
  try {
    setDownloadStatus('请选择新的保存位置…');
    downloadDirectory = await chooseDownloadDirectory(downloadDirectory);
    setDownloadStatus(`下载位置已更改为「${directoryLabel(downloadDirectory)}」。`);
  } catch (error) {
    if (error?.name !== 'AbortError') setDownloadStatus(`无法更改下载位置：${downloadReason(error)}`, true);
    else setDownloadStatus('已取消更改下载位置。');
  } finally {
    downloadBusy = false;
    paintDownloadControls();
  }
}
function updateMarks() {
  if (!task) return;
  const pinned = marks.pinned.has(task.id), done = marks.done.has(task.id);
  $('task-pin').textContent = pinned ? '取消置顶' : '置顶';
  $('task-done').textContent = done ? '✓ 本地已完成' : '标为本地完成';
  $('task-pin').setAttribute('aria-pressed', String(pinned));
  $('task-done').setAttribute('aria-pressed', String(done));
  say('mark-info', done ? '本地完成仅作个人记录，校宝提交状态不变。' : '');
}

function mark(field) {
  if (busy || !account || !task) return;
  try {
    marks = toggleMark(account, task.id, field);
  } catch {
    say('mark-info', '本地标记未保存，请检查浏览器存储设置。', true);
    return;
  }
  updateMarks();
  renderList();
  shell.update?.();
}
$('task-pin').addEventListener('click', () => mark('pinned'));
$('task-done').addEventListener('click', () => mark('done'));
$('next-pending').addEventListener('click', () => { if (upcoming) selectTask(upcoming); });

// Update only visible text while typing. Re-group the list at midnight or a deadline.
function tick(now = Date.now()) {
  if (task) {
    const due = deadlineTime(task.endTime);
    const message = task.learningTaskState === 2 ? relativeDue(due, now, true) : '';
    if ($('task-countdown').textContent !== message) $('task-countdown').textContent = message;
    $('task-countdown').dataset.urgent = String(due - now < 3600_000);
  }
  if (!cache) return;
  if (schoolDay(now) !== listDay || now > nextChange) {
    const focusTask = document.activeElement?.dataset?.task;
    renderList();
    if (focusTask) [...$('list').querySelectorAll('button')].find(el => el.dataset.task === focusTask)?.focus({ preventScroll: true });
    return;
  }
  if (lastMinute === Math.floor(now / 60_000)) return;
  lastMinute = Math.floor(now / 60_000);
  for (const { node, due } of countdowns) {
    node.textContent = relativeDue(due, now);
    node.dataset.urgent = String(due - now < 3600_000);
  }
}
window.setInterval?.(() => {
  if (!document.hidden && !$('shell-view-assignments').hidden) tick();
}, 1000);

function renderList() {
  const list = $('list');
  const oldTop = list.scrollTop;
  list.replaceChildren();
  countdowns.length = 0;
  upcoming = null;
  $('next-pending').hidden = true;
  const now = Date.now();
  listDay = schoolDay(now);
  lastMinute = -1;
  nextChange = Infinity;
  const itemsForStats = cache?.items;
  for (const item of itemsForStats ?? []) {
    if (item.learningTaskState !== 2) continue;
    const due = deadlineTime(item.endTime);
    if (due >= now) nextChange = Math.min(nextChange, due);
  }
  const counts = itemsForStats ? [
    itemsForStats.length,
    itemsForStats.filter(item => assignmentStatus(item, now) === 'pending').length,
    itemsForStats.filter(item => assignmentStatus(item, now) === 'overdue').length,
    itemsForStats.filter(item => assignmentStatus(item, now) === 'submitted').length
  ] : ['—', '—', '—', '—'];
  ['stat-total', 'stat-pending', 'stat-overdue', 'stat-submitted'].forEach((id, index) => { $(id).textContent = String(counts[index]); });
  for (const button of statusButtons()) {
    button.setAttribute('aria-pressed', String(button.dataset.status === statusFilter));
  }
  $('list-count').textContent = '等待同步';
  if (!cache) {
    $('summary').textContent = '尚未加载作业';
    list.append(element('p', '暂未加载列表。', 'muted'));
  } else {
    const { semester, items, updatedAt } = cache;
    $('summary').textContent = (semester.name || '本学期') + ' · ' + new Date(updatedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) + ' 更新';
    const search = $('search').value.trim().toLocaleLowerCase('zh-CN');
    const matches = filterAssignments(items, statusFilter, now)
      .filter(item => !search || `${item.name} ${item.subjectName}`.toLocaleLowerCase('zh-CN').includes(search));
    $('list-count').textContent = `${matches.length} / ${items.length} 项`;
    if (!matches.length) list.append(element('p', items.length ? '没有符合当前筛选条件的作业。' : '本学期暂无作业。', 'muted'));
    const frag = document.createDocumentFragment();
    upcoming = nextPending(matches, marks.done, now);
    $('next-pending').hidden = !upcoming;
    const mode = $('sort-mode').value;
    const groups = [];
    if (mode === 'deadline' || mode === 'subject') {
      const pinned = matches.filter(item => marks.pinned.has(item.id));
      const rest = matches.filter(item => !marks.pinned.has(item.id));
      if (pinned.length) groups.push({ name: '置顶', items: pinned.sort(compareAssignmentDeadlines) });
      if (mode === 'subject') groups.push(...groupAssignments(rest));
      else if (rest.length) groups.push({ name: '按截止时间 · 未提交优先', items: rest.sort(compareAssignmentDeadlines) });
    } else groups.push(...groupByDate(matches, marks.pinned, now));
    for (const group of groups) {
      const section = element('section', '', 'subject');
      section.append(element('h3', `${group.name} · ${group.items.length} 项`));
      const rows = element('ul', '', 'task-list');
      for (const item of group.items) {
        const row = element('li');
        const button = element('button', '', 'task-row');
        button.type = 'button';
        button.dataset.task = String(item.id);
        const name = element('span', item.name || '未命名作业', 'task-name');
        name.title = name.textContent;
        const state = element('span', states[item.learningTaskState] || '未知状态', 'task-state');
        state.dataset.state = String(item.learningTaskState);
        const due = deadlineTime(item.endTime);
        const time = element('span', Number.isFinite(due) ? shortDeadline.format(due) : '无截止时间', 'task-time');
        time.title = statusFor(item);
        const meta = element('span', '', 'task-row-meta');
        meta.append(state, time);
        if (item.learningTaskState === 2 && Number.isFinite(due)) {
          const node = element('span', '', 'task-remaining');
          countdowns.push({ node, due });
          meta.append(node);
        }
        const subject = element('span', '', 'task-subject');
        if (marks.pinned.has(item.id)) subject.append(element('span', '置顶', 'pin-label'));
        subject.append(element('span', item.subjectName || '未分科'));
        if (marks.done.has(item.id)) subject.append(element('span', '✓ 本地完成', 'done-label'));
        button.append(subject, name, meta);
        if (item.id === task?.id) button.setAttribute('aria-current', 'true');
        button.addEventListener('click', () => selectTask(item));
        row.append(button);
        rows.append(row);
      }
      section.append(rows);
      frag.append(section);
    }
    list.append(frag);
    list.scrollTop = oldTop;
  }
  tick(now);
  controls();
}
function invalidateSubmission() {
  preparedSubmission = null;
  preparedClosed = null;
  $('submit-review').hidden = true;
  $('submit-consent').checked = false;
}
function resetDetail() {
  epoch++;
  submissionMarker = null;
  invalidateSubmission();
  say('submit-status', '下一步核对答案，确认后才会提交。');
  $('submit-summary').textContent = $('submit-answer').textContent = '';
  $('submit-files').replaceChildren();
  $('task-countdown').textContent = '';
  $('queue-progress').hidden = true;
  for (const id of ['detail-status','mark-info','draft-status','queue-status']) say(id);
  resetFeedback();
  task = null;
  detailBusy = localReady = false;
  queue = [];
  $('task-pane').hidden = true;
  $('detail-empty').hidden = false;
  document.body.classList.remove('task-open');
  $('draft').value = '';
  $('files').value = '';
  $('queue').replaceChildren();
  $('attachments').replaceChildren();
  detailAttachments = [];
  downloadDirectory = null;
  downloadDirLoaded = false;
  setDownloadStatus();
  paintDownloadControls();
  $('description').textContent = '';
  $('detail-title').textContent = '从一份作业开始';
  $('detail-meta').textContent = '从清单选择作业，在这里查看要求、写答案或添加附件。';
  controls();
}
function switchAccount(next) {
  if (account === next) return;
  account = next;
  cache = null;
  marks = readMarks(account);
  resetAttachments({ disabled: busy });
  uploadLinks.clear();
  submittedPayloads.clear();
  $('search').value = '';
  $('clear-panel').hidden = true;
  void loadReminder();
  resetDetail();
  renderList();
  shell.update?.();
}
async function verifyAccount(expected) {
  let current;
  try { current = await getAccount(); }
  catch (error) {
    if (error.code === 'auth' && account === expected) switchAccount(null);
    throw error;
  }
  if (account !== expected) throw new Error('校宝账号已切换，请刷新作业后再继续。');
  if (expected !== current) {
    switchAccount(null);
    throw new Error('校宝账号已切换，请刷新作业后再继续。');
  }
}
async function refresh() {
  if (!ready || busy) return;
  busy = true;
  controls();
  resetAttachments({ disabled: true });
  say('sync-status', '正在连接校宝并同步作业…');
  let verified = false;
  try {
    const current = await getAccount();
    verified = true;
    if (account === current) {
      if (!reminderKnown && !reminderBusy) void loadReminder();
    } else switchAccount(current);
    let storageWarning = '';
    if (!cache) {
      try { cache = await readCache(current); }
      catch (error) { storageWarning = `本地缓存不可用：${describe(error)}`; }
      renderList();
      if (cache) shell.update?.();
    }
    const fresh = await getAssignments();
    await verifyAccount(current);
    cache = fresh;
    if (task) {
      const updated = fresh.items.find(item => item.id === task.id);
      if (!updated) resetDetail();
      else {
        if (task.learningTaskState !== updated.learningTaskState) {
          invalidateSubmission();
          say('submit-status', '同步后作业状态已变化，请重新核对校宝记录。');
        }
        task = updated;
        $('detail-meta').textContent = `${updated.subjectName || '未分科'} · ${statusFor(updated)}`;
      }
    }
    try { await writeCache(current, fresh); }
    catch (error) { storageWarning = `本地缓存未保存：${describe(error)}`; }
    renderList();
    const total = Array.isArray(fresh.items) ? fresh.items.length : 0;
    const pending = Array.isArray(fresh.items) ? fresh.items.filter(item => assignmentStatus(item) === 'pending').length : 0;
    say('sync-status', storageWarning || `已连接校宝 · 已同步 ${total} 份作业，其中 ${pending} 份待提交。`, !!storageWarning);
  } catch (error) {
    if (error.code === 'auth' || !verified) switchAccount(null);
    say('sync-status', syncFailure(error, !!cache), true);
  } finally {
    busy = false;
    resetAttachments();
    controls();
    shell.update?.();
  }
}
function selectTask(item) {
  if (busy || !account) return;
  if (task?.id === item.id && localReady) { $('detail-title').focus(); return; }
  resetDetail();
  task = item;
  if (task.learningTaskState !== 2) say('submit-status', '校宝状态为「' + (states[task.learningTaskState] || '未知') + '」，当前不可提交；你仍可查看要求，也可以在本机填写草稿（不会上传）。');
  updateMarks();
  const ticket = epoch;
  const owner = account;
  $('detail-title').textContent = item.name;
  $('detail-meta').textContent = `${item.subjectName || '未分科'} · ${statusFor(item)}`;
  $('task-pane').hidden = false;
  $('detail-empty').hidden = true;
  document.body.classList.add('task-open');
  $('description').hidden = $('attachments').hidden = true;
  $('draft-status').textContent = '正在读取本地草稿…';
  say('queue-status', '正在读取本地队列…');
  renderList();
  $('detail').scrollTop = 0;
  if ($('back-list').offsetWidth) $('detail').scrollIntoView({ block: 'start' });
  $('detail-title').focus({ preventScroll: true });
  void loadDetail();
  void (async () => {
    try {
      await draftWrite;
      const [text, records, marker] = await Promise.all([readDraft(owner, item.id), listUploads(owner, item.id), readSubmission(owner, item.id)]);
      if (ticket !== epoch) return;
      $('draft').value = text;
      queue = records;
      submissionMarker = marker;
      if (marker) say('submit-status', marker.status === 'verified' ? '已有核验成功的提交记录，不会重复提交。可再次只读核验。' : '上次提交结果未确认。请核验提交结果；不会自动重发。', marker.status !== 'verified');
      localReady = true;
  say('draft-status', text ? '已读取本机草稿（不会自动提交）。' : '输入后自动保存在此浏览器，需点击「交这份作业」才会提交。');
      say('queue-status');
      renderQueue();
    } catch (error) {
      if (ticket !== epoch) return;
      say('draft-status', describe(error), true);
      say('queue-status', '无法读取本地队列。请重新打开作业后再试。', true);
    } finally { if (ticket === epoch) controls(); }
  })();
}
function resetFeedback() {
  $('teacher-feedback').hidden = $('task-grade').hidden = $('teacher-comment').hidden = true;
  $('task-grade').textContent = $('teacher-comment').textContent = '';
}
async function loadDetail() {
  if (busy || detailBusy || !task || !account) return;
  const ticket = epoch;
  const owner = account;
  const id = task.id;
  detailBusy = true;
  controls();
  $('description').hidden = $('attachments').hidden = true;
  $('description').textContent = '';
  $('attachments').replaceChildren();
  resetFeedback();
  detailAttachments = [];
  setDownloadStatus();
  paintDownloadControls();
  say('detail-status', '正在读取详情…');
  try {
    await verifyAccount(owner);
    if (ticket !== epoch) return;
    const result = await getAssignment(id);
    if (ticket !== epoch) return;
    await verifyAccount(owner);
    if (ticket !== epoch) return;
    const description = descriptionText(result.description);
    if (description) {
      $('description').textContent = description;
      $('description').hidden = false;
    }
    if (result.score != null && String(result.score).trim()) {
      $('task-grade').textContent = '得分 ' + result.score + (Number.isFinite(result.totalScore) && result.totalScore > 0 ? ' / ' + result.totalScore : '');
      $('task-grade').hidden = false;
    }
    if (result.teacherComment?.trim()) {
      $('teacher-comment').textContent = descriptionText(result.teacherComment);
      $('teacher-comment').hidden = false;
    }
    $('teacher-feedback').hidden = $('task-grade').hidden && $('teacher-comment').hidden;
    for (const item of result.attachments) {
      const a = linkTo(item.name, item.url);
      if (!a) continue;
      a.dataset.preview = item.name;
      const row = element('li');
      row.append(a, element('span', ` · ${item.kind}`, 'muted'));
      $('attachments').append(row);
    }
    const count = $('attachments').childElementCount;
    $('attachments').hidden = !count;
    detailAttachments = result.attachments.filter(item => attachmentUrl(item.url));
    if (detailAttachments.length && !downloadDirLoaded) {
      downloadDirLoaded = true;
      try { downloadDirectory = await getDownloadDirectory(); } catch { downloadDirectory = null; }
      if (ticket !== epoch) return;
      setDownloadStatus();
    }
    paintDownloadControls();
    say('detail-status', count ? `共 ${count} 个附件。` : '没有可打开的附件。');
  } catch (error) {
    if (error.code === 'auth') switchAccount(null);
    if (ticket === epoch) say('detail-status', describe(error), true);
    else if (!account) say('sync-status', syncFailure(error, false), true);
  } finally {
    if (ticket === epoch) { detailBusy = false; controls(); }
  }
}

function renderQueue() {
  const list = $('queue');
  list.replaceChildren();
  if (!queue.length) list.append(element('li', '暂无待上传文件。', 'muted'));
  for (const record of [...queue].sort((a, b) => a.createdAt - b.createdAt)) {
    const row = element('li');
    const actions = element('div', '', 'heading-row');
    const size = `${Math.max(1, Math.ceil(record.size / 1024))} KiB`;
    row.append(element('p', `${record.name} · ${size}`));
    const active = uploading?.id === record.id;
    row.dataset.state = active ? 'uploading' : record.status;
    const label = active ? '正在上传，等待校宝确认…' : record.status === 'done' ? (uploadLinks.has(record.id) ? '附件已就绪（不等于已交作业）' : '附件链接已丢失；请移除记录并重新选择文件') : record.status === 'failed' ? (record.error || '附件准备失败，请手动重试或移除') : '已添加 · 交作业时会自动准备';
    row.append(element('p', label, 'muted'));
    if (record.status !== 'done' && record.file && !active) {
      const upload = element('button', record.status === 'failed' ? '手动重试附件' : '仅提前准备附件');
      upload.type = 'button';
      upload.dataset.upload = '';
      upload.addEventListener('click', () => sendFiles([record]));
      actions.append(upload);
    }
    const link = linkTo('打开上传结果', uploadLinks.get(record.id));
    if (link) { link.dataset.preview = record.name; actions.append(link); }
    const remove = element('button', record.status === 'done' ? '移除本地记录' : '移除本地文件');
    remove.type = 'button';
    remove.addEventListener('click', () => updateQueue(async (owner, id) => {
      await deleteUpload(owner, id, record.id);
      uploadLinks.delete(record.id);
      say('queue-status', '已移除本地记录，不影响校宝。');
    }));
    actions.append(remove);
    row.append(actions);
    list.append(row);
  }
  controls();
}
async function updateQueue(action) {
  if (busy || !localReady || !task || !account) return;
  const owner = account;
  const id = task.id;
  const ticket = epoch;
  invalidateSubmission();
  busy = true;
  controls();
  try { await action(owner, id); }
  catch (error) {
    if (error.code === 'auth') switchAccount(null);
    if (ticket === epoch) say('queue-status', describe(error), true);
    else if (!account) say('sync-status', syncFailure(error, false), true);
  } finally {
    try {
      if (ticket === epoch) {
        const records = await listUploads(owner, id);
        if (ticket === epoch) {
          queue = records;
          renderQueue();
        }
      }
    } catch (error) { say('queue-status', `无法重读本地队列：${describe(error)}`, true); }
    finishAction();
  }
}
function addFiles(files) {
  if (submissionMarker || task?.learningTaskState !== 2) return;
  const selection = Array.from(files);
  if (!selection.length) return;
  void updateQueue(async (owner, id) => {
    let added = 0, ignored = 0, unsupported = 0;
    const input = $('files');
    if (input) input.accept = UPLOAD_ACCEPT;
    for (const file of selection) {
      if (queue.length + added >= MAX_QUEUE) { ignored++; continue; }
      if (!uploadTypeSupported(file.name)) { unsupported++; continue; }
      if (!file.size || file.size > MAX_FILE) { ignored++; continue; }
      await putUpload(owner, id, { id: crypto.randomUUID(), name: file.name, size: file.size, file, status: 'pending', createdAt: Date.now() });
      added++;
    }
    const reasons = [];
    if (unsupported) reasons.push(`${unsupported} 个格式不支持`);
    if (ignored) reasons.push(`${ignored} 个超出大小限制或队列已满`);
    say('queue-status', `已加入 ${added} 个文件。${reasons.length ? `未加入：${reasons.join('，')}。` : '尚未上传。'}`, !!reasons.length);
  });
}
async function uploadFilesForTask(owner, id, ticket, records) {
  const checkCurrent = () => submissionContext(owner, id, ticket);
  const meter = $('queue-progress');
  try {
    const result = await uploadQueue(records, {
      verify: async () => { checkCurrent(); await verifyAccount(owner); checkCurrent(); },
      checkCurrent,
      save: record => putUpload(owner, id, record),
      upload: uploadAttachment,
      progress(record, index, total) {
        checkCurrent();
        uploading = { id: record.id, index, total };
        // Count whole files, not bytes. The production Fetch uploader has no byte progress.
        meter.max = total;
        meter.value = index - 1;
        meter.hidden = false;
        meter.setAttribute('aria-valuetext', '正在上传第 ' + index + ' 个，共 ' + total + ' 个附件');
        say('queue-status', '正在准备附件 ' + index + '/' + total + ' · ' + record.name + '，请保持页面打开。');
        renderQueue();
      },
      uploaded: (recordId, url) => { checkCurrent(); uploadLinks.set(recordId, url); },
      settled(record) {
        checkCurrent();
        meter.value = uploading.index;
        uploading = null;
        queue = queue.map(item => item.id === record.id ? record : item);
        renderQueue();
      }
    });
    checkCurrent();
    return result;
  } finally {
    uploading = null;
    meter.hidden = true;
    if (ticket === epoch) {
      say('queue-status', '附件准备已结束，提交前请核对清单。');
      controls();
    }
  }
}
function sendFiles(records) {
  if (!records.length || detailBusy || submissionMarker || task?.learningTaskState !== 2) return;
  return updateQueue(async (owner, id) => {
    const { complete, failed } = await uploadFilesForTask(owner, id, epoch, records);
    say('queue-status', `附件就绪 ${complete} 个，未确认 ${failed} 个。${failed ? '请查看文件状态，按需单独重试。' : ''}尚未交作业，请点击“交这份作业”。`, !!failed);
  });
}
$('upload-pending').addEventListener('click', () => sendFiles(pendingUploads(queue)));

function submissionContext(owner, id, ticket) {
  if (account !== owner || task?.id !== id || epoch !== ticket) throw new Error('作业或账号已切换，操作已停止。');
}
function currentPayload() {
  if (queue.some(record => record.status !== 'done')) throw new Error('尚未交上：有附件准备失败或未完成。请在附件列表手动重试，或移除不打算交的文件；不会自动重试失败附件。');
  return makeSubmissionPayload(task.id, $('draft').value, queue.map(record => ({
    name: record.name, size: record.size, url: uploadLinks.get(record.id)
  })));
}
async function applySubmissionState(owner, id, snapshot) {
  if (!cache) return;
  cache = { ...cache, updatedAt: Date.now(), items: cache.items.map(item => item.id === id ? { ...item, learningTaskState: snapshot.state } : item) };
  task = cache.items.find(item => item.id === id) || task;
  $('detail-meta').textContent = `${task.subjectName || '未分科'} · ${statusFor(task)}`;
  renderList();
  shell.update?.();
  try { await writeCache(owner, cache); }
  catch { say('sync-status', '学校状态已读取，但本地列表缓存未保存，请稍后刷新。', true); }
}
async function prepareSubmission() {
  if (busy || detailBusy || !localReady || task?.learningTaskState !== 2 || !account || submissionMarker) return;
  const owner = account, id = task.id, ticket = epoch;
  invalidateSubmission();
  busy = true;
  controls();
  say('submit-status', '正在核对登录和学校作业状态…');
  try {
    await draftWrite;
    await verifyAccount(owner);
    submissionContext(owner, id, ticket);
    if (await readSubmission(owner, id)) throw new Error('已有提交记录，请先核验结果。');
    const snapshot = await getSubmissionSnapshot(id, { includeTask: true });
    await verifyAccount(owner);
    submissionContext(owner, id, ticket);
    assertSubmissionAttempt(snapshot);
    const pending = pendingUploads(queue);
    if (pending.length) {
      say('submit-status', '尚未交上：正在准备附件，完成后请确认交作业。');
      try { await uploadFilesForTask(owner, id, ticket, pending); }
      finally {
        if (ticket === epoch) {
          const records = await listUploads(owner, id);
          submissionContext(owner, id, ticket);
          queue = records;
          renderQueue();
        }
      }
      submissionContext(owner, id, ticket);
    }
    const payload = currentPayload();
    await writeDraft(owner, id, payload.remark);
    submissionContext(owner, id, ticket);
    preparedSubmission = payload;
    preparedClosed = snapshot.closed;
    const lateWarning = preparedClosed ? '学校首次提交已关闭：仍将尝试一次普通提交，学校可能拒绝。这是真实提交，成功后会交给老师；不会自动重试，也不会修改截止或提交时间。\n' : '';
    $('submit-summary').textContent = `${lateWarning}作业：${snapshot.title || task.name}\n科目：${snapshot.subjectName || task.subjectName || '未分科'}\n作业编号：${id}\n答案 ${payload.remark.length} 字，附件 ${payload.learningTaskStudentDocuments.length} 个。`;
    $('submit-answer').textContent = payload.remark || '（无文字答案，仅提交附件）';
    $('submit-files').replaceChildren(...payload.learningTaskStudentDocuments.map(doc => element('li', `${doc.name} · ${doc.size} B`)));
    $('submit-review').hidden = false;
    $('review-title').focus();
    say('submit-status', preparedClosed ? '尚未交上：学校首次提交已关闭，学校可能拒绝。仍可尝试一次真实提交；核对下方内容、勾选确认，再点“确认尝试截止后提交”。不会自动重试。' : '尚未交上：答案和附件已就绪。核对下方内容、勾选确认，再点“确认交作业”。');
  } catch (error) {
    if (ticket === epoch) say('submit-status', describe(error), true);
    else say('sync-status', syncFailure(error, false), true);
  } finally { finishAction(); }
}
$('prepare-submit').addEventListener('click', () => prepareSubmission());
$('submit-consent').addEventListener('change', controls);
$('submit-cancel').addEventListener('click', () => { if (!busy) { invalidateSubmission(); say('submit-status', '已返回修改，尚未发出交作业请求。'); controls(); $('prepare-submit').focus(); } });
$('submit-confirm').addEventListener('click', async () => {
  if (busy || detailBusy || !preparedSubmission || !$('submit-consent').checked || !task || !account) return;
  const owner = account, id = task.id, ticket = epoch, payload = preparedSubmission, closed = preparedClosed;
  const diagnostic = {};
  let attempted = false;
  const submissionTrace = () => attempted ? `\n提交诊断：HTTP ${diagnostic.http ?? '未取得'} · state ${diagnostic.state ?? '未取得'} · 提交前关闭标记 ${closed}。` : '';
  busy = true;
  controls();
  say('submit-status', '正在交给学校并查询结果，请勿关闭页面或重复操作…');
  try {
    if (JSON.stringify(currentPayload()) !== JSON.stringify(payload)) throw new Error('答案或附件已变化，请重新检查后确认。');
    submittedPayloads.set(id, payload);
    const result = await submitOnce({
      payload,
      checkCurrent: () => submissionContext(owner, id, ticket),
      verifyAccount: () => verifyAccount(owner),
      readMarker: () => readSubmission(owner, id),
      writeMarker: async record => { await writeSubmission(owner, id, record); submissionContext(owner, id, ticket); submissionMarker = record; },
      preflight: async () => {
        const snapshot = await getSubmissionSnapshot(id);
        assertSubmissionAttempt(snapshot);
        if (snapshot.closed !== closed) throw new Error('学校的首次提交关闭标记已变化，请重新检查并确认是否尝试截止后提交。尚未发出提交请求。');
      },
      send: value => { attempted = true; return submitAssignment(value, diagnostic); },
      reconcile: async expected => { const snapshot = await getSubmissionSnapshot(id); return { confirmed: submissionMatches(snapshot, expected), snapshot }; }
    });
    await applySubmissionState(owner, id, result.snapshot);
    say('submit-status', `${closed ? '截止后提交已收下。' : ''}已交上（正式提交成功）：学校已确认收到，答案和附件清单均匹配。${submissionTrace()}`);
  } catch (error) {
    if (ticket === epoch) say('submit-status', `${describe(error)}${submissionTrace()}`, true);
    else say('sync-status', syncFailure(error, false), true);
  } finally { invalidateSubmission(); finishAction(); }
});
$('verify-submit').addEventListener('click', async () => {
  if (busy || detailBusy || !localReady || !task || !account) return;
  const owner = account, id = task.id, ticket = epoch;
  invalidateSubmission();
  busy = true;
  controls();
  say('submit-status', '正在只读核验学校记录，不会重发提交…');
  try {
    await verifyAccount(owner);
    submissionContext(owner, id, ticket);
    const snapshot = await getSubmissionSnapshot(id);
    await verifyAccount(owner);
    submissionContext(owner, id, ticket);
    const expected = submittedPayloads.get(id);
    const submitted = [3, 4, 5].includes(snapshot.state);
    if (submitted && expected && !submissionMatches(snapshot, expected)) {
      throw new Error('学校显示已提交，但答案或附件与本次提交内容不匹配。请重读详情检查，不会覆盖或重交。');
    }
    if (submitted) {
      const marker = { status: 'verified', at: Date.now() };
      await writeSubmission(owner, id, marker);
      submissionMarker = marker;
    }
    await applySubmissionState(owner, id, snapshot);
    say('submit-status', submitted
      ? (expected ? '核验成功：学校记录与本次答案和附件一致。' : '学校当前显示已提交；本页没有原提交快照，无法逐项比对。不会重复提交。')
      : `学校当前显示${snapshot.state === 2 ? '未提交（尚未交上）' : (states[snapshot.state] || '未知状态')}。${snapshot.closed === true ? '学校首次提交已关闭，截止后提交可能被学校拒绝。' : ''}${submissionMarker ? '上次请求可能仍在处理中，防重锁保留；请稍后再次查询，不会自动重发。' : snapshot.closed === true ? '仍可点击“交这份作业”，核对后确认尝试一次；附件上传成功不代表已交作业。' : '可点击“交这份作业”；附件上传成功不代表已交作业。'}`, !submitted);
  } catch (error) {
    if (ticket === epoch) say('submit-status', describe(error), true);
    else say('sync-status', syncFailure(error, false), true);
  } finally { finishAction(); }
});

$('back-list').addEventListener('click', () => {
  if (busy) return;
  const id = task?.id;
  resetDetail();
  renderList();
  const row = Array.from($('list').querySelectorAll('button')).find(button => button.dataset.task === String(id));
  (row || $('search')).focus();
});
$('run-probe').addEventListener('click', async () => {
  if (!account || busy || detailBusy) return;
  const owner = account;
  busy = true;
  controls();
  say('probe-status', '正在确认登录…');
  const diagnostic = {};
  let start;
  try {
    await verifyAccount(owner);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    context.fillStyle = '#254bb0';
    context.fillRect(0, 0, 64, 64);
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('无法生成测试 PNG。');
    say('probe-status', `正在发送 ${png.size} B 测试 PNG…`);
    start = performance.now();
    await uploadAttachment(new File([png], `sendelta-probe-${Date.now()}.png`, { type: 'image/png' }), diagnostic);
    say('probe-status', `上传通过：HTTP ${diagnostic.http} · state ${diagnostic.state} · ${Math.round(performance.now() - start)} ms · 已收到有效附件地址，未提交作业。`);
  } catch (error) {
    if (error.code === 'auth') switchAccount(null);
    const outcome = start == null ? '未发送' : `HTTP ${diagnostic.http ?? '无响应'} · state ${diagnostic.state ?? '未知'} · ${Math.round(performance.now() - start)} ms`;
    say('probe-status', `${outcome}：${describe(error)}`, true);
  } finally { finishAction(); }
});
$('refresh').addEventListener('click', refresh);
$('search').addEventListener('input', renderList);
  for (const button of statusButtons()) {
  button.addEventListener('click', () => {
    if (!ASSIGNMENT_STATUSES.includes(button.dataset.status)) return;
    statusFilter = button.dataset.status;
    renderList();
  });
}
// Remember the chosen sort order so reopening the workspace keeps the user's view.
{
  const SORT_KEY = 'assosar-a-sort-v1';
  const allowed = ['agenda', 'subject', 'deadline'];
  try {
    const saved = localStorage.getItem(SORT_KEY);
    if (allowed.includes(saved)) $('sort-mode').value = saved;
  } catch { /* Storage may be blocked; the default still works. */ }
  $('sort-mode').addEventListener('change', () => {
    try { localStorage.setItem(SORT_KEY, $('sort-mode').value); } catch { /* optional */ }
    renderList();
  });
}
$('reload-detail').addEventListener('click', loadDetail);
$('download-attachments').addEventListener('click', () => { void startDownloadFromWorkspace(); });
$('download-pick').addEventListener('click', () => { void pickDownloadDirectoryFromWorkspace(); });
$('files').addEventListener('change', (event) => {
  addFiles(event.currentTarget.files);
  event.currentTarget.value = '';
});
$('drop').addEventListener('dragover', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = $('files').disabled ? 'none' : 'copy';
  if (!$('files').disabled) $('drop').dataset.active = 'true';
});
$('drop').addEventListener('dragleave', () => { delete $('drop').dataset.active; });
$('drop').addEventListener('drop', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  delete $('drop').dataset.active;
  if (!$('files').disabled) addFiles(event.dataTransfer.files);
});
$('draft').addEventListener('input', () => {
  if (!localReady || !task || !account || busy) return;
  invalidateSubmission();
  controls();
  const owner = account, id = task.id, ticket = epoch, text = $('draft').value;
  say('draft-status', '正在保存…');
  let write;
  write = draftWrite.then(() => writeDraft(owner, id, text)).then(() => {
  if (ticket === epoch && draftWrite === write) say('draft-status', '草稿已保存在此浏览器，尚未提交到学校。');
  }).catch(error => {
    if (ticket === epoch && draftWrite === write) say('draft-status', `草稿未保存：${describe(error)} 请复制到安全位置。`, true);
  }).finally(() => draftWrites.delete(write));
  draftWrites.add(write);
  draftWrite = write;
});
window.addEventListener('beforeunload', (event) => {
  if (!draftWrites.size && !busy) return;
  event.preventDefault();
  event.returnValue = '';
});
$('clear').addEventListener('click', () => {
  $('clear-panel').hidden = false;
  $('clear-cancel').focus();
});
$('clear-cancel').addEventListener('click', () => {
  $('clear-panel').hidden = true;
  $('clear').focus();
});
$('clear-confirm').addEventListener('click', async () => {
  if (busy || !account) return;
  busy = true;
  controls();
  const owner = account;
  try {
    await draftWrite;
    await clearAccount(owner);
    try {
      clearMarks(owner);
      await shell.clear?.(owner);
    } finally { switchAccount(null); }
    say('sync-status', '已清除当前账号的本地数据。按「刷新作业」可重新同步。');
    $('clear-panel').hidden = true;
  } catch (error) { say('sync-status', syncFailure(error, false), true); }
  finally { finishAction(); if (!account) $('refresh').focus(); }
});

function openTask(id) {
  const entry = cache?.items.find(item => item.id === String(id));
  if (!entry || busy || !account) return false;
  $('search').value = '';
  if (task?.id === entry.id) renderList();
  selectTask(entry);
  $('list').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  return true;
}

function retryLock() {
  if (ready || lockPending) return;
  if (!navigator.locks) {
    say('sync-status', '浏览器不支持工作页锁，请使用近期版本的 Chrome 或 Edge。', true);
    shell.update?.();
    return;
  }
  lockPending = true;
  controls();
  const blocked = message => {
    lockPending = false;
    lockBlocked = true;
    say('sync-status', message, true);
    controls();
    shell.update?.();
  };
  navigator.locks.request('sendelta-workspace', { ifAvailable: true }, async lock => {
    if (!lock) {
      blocked('其他标签页正在使用作业工作台。请先关闭该标签页，再点「重新连接」。');
      return;
    }
    lockPending = lockBlocked = false;
    ready = true;
    await refresh();
    await new Promise(() => {}); // The browser releases this exclusive lock on page close.
  }).catch(() => {
    ready = false;
    if (account) switchAccount(null);
    blocked('未能取得作业工作页锁，请重新连接。');
  });
}
$('retry-lock').addEventListener('click', retryLock);
shell.bind?.({
  state: () => ({ account, cache, busy, ready, task, lockBlocked }),
  verify: () => verifyAccount(account),
  openTask, refresh, retryLock
});
controls();
retryLock();
