import { FONT_SIZE_DEFAULT, fontFamily } from './features.mjs';
import {
  chooseDownloadDirectory, directoryLabel, downloadToDirectory, getDownloadDirectory,
  hasDirectoryPermission, readDownloadJob
} from './downloads.mjs';

const $ = id => document.getElementById(id);
let job = null, directory = null, busy = false, rows = [];

function applyAppearance() {
  try {
    const prefs = JSON.parse(localStorage.getItem('assosar-shell-prefs-v1') || '{}');
    if (!prefs || typeof prefs !== 'object') return;
    if (typeof prefs.skin === 'string') document.body.dataset.skin = prefs.skin;
    if (Number.isFinite(prefs.radius)) document.body.style.setProperty('--ui-radius', `${prefs.radius}px`);
    if (prefs.flat === true) document.body.dataset.flat = '';
    const size = Number.isFinite(prefs.fontSize) ? prefs.fontSize : FONT_SIZE_DEFAULT;
    document.body.style.setProperty('--ui-font-scale', String(size / FONT_SIZE_DEFAULT));
    if (prefs.font) document.body.style.setProperty('--ui-font', fontFamily(prefs.font));
    if (Number.isFinite(prefs.fontWeight)) document.body.style.setProperty('--ui-font-weight', String(prefs.fontWeight));
  } catch { /* appearance preferences are optional */ }
}

function say(text = '', error = false) {
  const status = $('download-status');
  status.textContent = text;
  status.dataset.error = String(Boolean(error));
}

function describe(error) {
  if (error?.name === 'AbortError') return '已取消';
  if (error?.name === 'NotAllowedError') return '未授予文件夹权限';
  if (error?.name === 'SecurityError') return '无法访问该文件夹';
  if (error?.name === 'QuotaExceededError') return '磁盘空间不足';
  return error?.message || '未知错误';
}

function paintLocation() {
  $('download-location').textContent = `下载位置：${directoryLabel(directory)}`;
}

function paintControls() {
  const has = Boolean(job?.attachments?.length);
  $('download-start').disabled = busy || !has;
  $('download-pick').disabled = busy || !has;
  $('download-start').textContent = busy ? '正在下载…' : directory ? '一键下载全部附件' : '选择文件夹并下载';
}

function renderRows() {
  $('download-list').replaceChildren();
  rows = job.attachments.map(item => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = item.name || '未命名附件';
    const state = document.createElement('span');
    state.className = 'state';
    state.textContent = '等待下载';
    li.dataset.state = 'pending';
    li.append(name, state);
    $('download-list').append(li);
    return { li, state };
  });
}

function setRow(index, status, label) {
  const row = rows[index];
  if (!row) return;
  row.li.dataset.state = status;
  row.state.textContent = label;
}

async function beginDownload() {
  if (busy || !job?.attachments?.length) return;
  busy = true;
  paintControls();
  try {
    if (!directory) {
      say('请在桌面选择要保存附件的文件夹…');
      directory = await chooseDownloadDirectory(null);
      paintLocation();
    } else if (!(await hasDirectoryPermission(directory, { request: true }))) {
      say('未授予文件夹写入权限，请重试或点击「更改位置」。', true);
      return;
    }
    say('准备下载…');
    renderRows();
    const results = await downloadToDirectory(directory, job.attachments, { onProgress: message => say(message) });
    const failed = [];
    let count = 0;
    results.forEach((result, index) => {
      if (result.ok) {
        count++;
        setRow(index, 'done', '已保存');
      } else {
        failed.push(result.name + '（' + describe(result.error) + '）');
        setRow(index, 'error', '失败');
      }
    });
    if (!failed.length) say(`已保存 ${count} 个附件到「${directoryLabel(directory)}」。`);
    else say(`已保存 ${count} 个，${failed.length} 个失败：${failed.join('、')}。可再次点击重试，或回到作业页手动打开附件链接。`, true);
  } catch (error) {
    if (error?.name === 'AbortError') say('已取消选择文件夹，未下载附件。', true);
    else say(`下载失败：${describe(error)}`, true);
  } finally {
    busy = false;
    paintControls();
  }
}

$('download-start').addEventListener('click', () => { void beginDownload(); });
$('download-pick').addEventListener('click', async () => {
  if (busy || !job?.attachments?.length) return;
  try {
    say('请选择新的保存位置…');
    directory = await chooseDownloadDirectory(directory);
    paintLocation();
    say(`下载位置已更改为「${directoryLabel(directory)}」。`);
  } catch (error) {
    if (error?.name === 'AbortError') say('已取消更改下载位置。');
    else say(`无法更改下载位置：${describe(error)}`, true);
  }
});
$('download-close').addEventListener('click', async () => {
  try {
    const tabs = globalThis.chrome?.tabs;
    if (tabs?.getCurrent && tabs?.remove) {
      const tab = await tabs.getCurrent();
      if (tab?.id != null) { await tabs.remove(tab.id); return; }
    }
  } catch { /* fall through to window.close */ }
  window.close();
});

async function init() {
  applyAppearance();
  const token = new URLSearchParams(location.search).get('job') || '';
  let loaded = null;
  try { loaded = await readDownloadJob(token); } catch { /* shown below */ }
  if (!loaded || !Array.isArray(loaded.attachments)) {
    $('download-start').disabled = $('download-pick').disabled = true;
    say('下载任务已失效，请回到作业页重新点击「一键下载附件」。', true);
    return;
  }
  job = loaded;
  $('download-title').textContent = job.title || '作业附件';
  $('download-subject').textContent = (job.subject ? job.subject + ' · ' : '') + `共 ${job.attachments.length} 个附件`;
  renderRows();
  directory = await getDownloadDirectory();
  paintLocation();
  paintControls();
  if (!job.attachments.length) {
    say('这个作业没有可下载的附件。');
    return;
  }
  if (directory && await hasDirectoryPermission(directory)) {
    await beginDownload();
    return;
  }
  say(directory ? '已保存下载位置，点击「一键下载全部附件」继续。' : '首次使用：点击按钮后，会在桌面打开文件夹选择窗口。');
}

void init();
