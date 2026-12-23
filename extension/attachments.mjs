import { getAssignment, groupAssignments } from './school.mjs';

const TASK_ATTACHMENT = '任务附件';
const FILENAME_BYTES = 200;
const encoder = new TextEncoder();
const windowsDevice = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)(?:\s*\.|$)/i;

export function safeDownloadFilename(name) {
  // chrome.downloads requires a path relative to Downloads. Always emit one path component.
  let filename = (typeof name === 'string' ? name : '').normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}<>:"/\\|?*]/gu, '_').trim().replace(/^[. ]+|[. ]+$/g, '');
  if (!filename) filename = '未命名附件';
  if (windowsDevice.test(filename)) filename = `_${filename}`;
  if (encoder.encode(filename).length <= FILENAME_BYTES) return filename;
  const extension = filename.match(/\.[a-z0-9]{1,16}$/i)?.[0] || '';
  let stem = '', budget = FILENAME_BYTES - extension.length;
  for (const char of filename.slice(0, filename.length - extension.length)) {
    budget -= encoder.encode(char).length;
    if (budget < 0) break;
    stem += char;
  }
  return stem.replace(/[. ]+$/g, '') + extension;
}

export function mountAttachments({ getItems, getAccount, verifyAccount, getTask }) {
  const $ = (id) => document.getElementById(`batch-${id}`);
  const subject = $('subject'), pending = $('pending-only'), others = $('include-others');
  const previewButton = $('preview'), cancelButton = $('cancel'), downloadButton = $('download'), selectAllButton = $('select-all');
  const results = $('results'), status = $('status'), selection = $('selection'), actions = $('actions');
  const downloads = globalThis.chrome?.downloads;
  const jobRows = new Map();
  let groups = [], rows = [], generation = 0, busy = '', paused = false, filtersOwner;
  let previewOwner, detailFailures = 0;

  const node = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const setStatus = (text, error = false) => {
    status.textContent = text;
    status.dataset.error = String(error);
  };
  const available = (row) => ['', 'rejected', 'interrupted'].includes(row.state);
  function updateControls() {
    const canPreview = !paused && !!getAccount() && groups.length > 0;
    subject.disabled = pending.disabled = others.disabled = !canPreview || busy === 'download';
    previewButton.disabled = !canPreview || !!busy;
    cancelButton.hidden = busy !== 'preview';
    const candidates = rows.filter(available);
    const selectedCount = candidates.filter(row => row.checkbox.checked).length;
    const blocked = !!busy || paused || !previewOwner || previewOwner !== getAccount() || !downloads?.download;
    selectAllButton.disabled = blocked || !candidates.length;
    selectAllButton.textContent = candidates.length && selectedCount === candidates.length ? '取消全选' : '全选可下载项';
    downloadButton.disabled = blocked || !selectedCount;
    selection.textContent = `已勾选 ${selectedCount} 项`;
    for (const row of rows) row.checkbox.disabled = blocked || !available(row);
  }

  function clearPreview() {
    generation++;
    busy = '';
    previewOwner = undefined;
    detailFailures = 0;
    rows = [];
    jobRows.clear();
    actions.hidden = results.hidden = true;
    results.replaceChildren();
  }

  function readyMessage() {
    if (paused) setStatus('正在刷新作业…');
    else if (!getAccount()) setStatus('请先登录校宝并同步作业。');
    else if (!groups.length) setStatus('没有可预览的作业。');
    else setStatus('请选择范围，然后预览附件。');
  }

  function reset({ disabled = false } = {}) {
    clearPreview();
    paused = disabled;
    const owner = getAccount();
    const previousSubject = filtersOwner === owner && subject.value !== '' ? groups[Number(subject.value)]?.name : undefined;
    if (filtersOwner !== owner) pending.checked = others.checked = false;
    filtersOwner = owner;
    groups = owner ? groupAssignments(getItems()) : [];
    subject.replaceChildren(node('option', '全部科目'));
    subject.firstElementChild.value = '';
    groups.forEach(({ name }, index) => {
      const option = node('option', name);
      option.value = String(index);
      subject.append(option);
    });
    // Keep the same subject by name, even if the ordered list has changed.
    subject.value = groups.some(group => group.name === previousSubject)
      ? String(groups.findIndex(group => group.name === previousSubject)) : '';
    readyMessage();
    updateControls();
  }

  function current(ticket, owner) {
    if (ticket !== generation) return false;
    if (owner === getAccount()) return true;
    reset();
    return false;
  }

  function addRow(item, subjectName, attachment) {
    const row = node('li', '', 'batch-attachments-row');
    const label = node('label', '', 'check');
    const checkbox = node('input');
    checkbox.type = 'checkbox';
    checkbox.addEventListener('change', updateControls);
    const filename = safeDownloadFilename(attachment.name);
    label.append(checkbox, node('span', filename));
    const state = node('p', '待勾选', 'muted batch-attachment-state');
    row.append(label, node('p', `${subjectName} · ${item.name || '未命名作业'} · ${attachment.kind}`, 'muted'), state);
    results.append(row);
    rows.push({ checkbox, stateNode: state, state: '', filename, url: attachment.url });
  }

  async function preview() {
    const owner = getAccount();
    if (!owner || busy || paused) return;
    clearPreview();
    const ticket = generation;
    busy = 'preview';
    const includeOther = others.checked;
    const pendingOnly = pending.checked;
    const chosen = subject.value === '' ? groups : [groups[Number(subject.value)]];
      const tasks = chosen.flatMap(group => (group?.items || [])
        .filter(item => !pendingOnly || item.learningTaskState === 2)
        .map(item => ({ item, subjectName: group.name })));
    const openTask = typeof getTask === 'function' ? getTask() : null;
    const openId = openTask?.id == null ? '' : String(openTask.id);
    const openSubject = openId
      ? (groups.find(group => group.items.some(item => String(item.id) === openId))?.name || '')
      : '';
    const order = ({ item, subjectName }) => {
      if (openId && String(item.id) === openId) return 0;
      if (openSubject && subjectName === openSubject) return 1;
      return 2;
    };
    updateControls();
    let failures = 0;
    const found = [];
    try {
      if (tasks.length) await verifyAccount(owner);
      // Never publish a detail until the session that supplied it has been verified.
      for (const [index, { item, subjectName }] of tasks.entries()) {
        if (!current(ticket, owner)) return;
        setStatus(`正在读取作业详情：${index + 1} / ${tasks.length}…`);
        let detail;
        try { detail = await getAssignment(item.id); }
        catch (error) {
          if (!current(ticket, owner)) return;
          if (error?.code === 'auth') {
            await verifyAccount(owner);
            throw error;
          }
          failures++;
        }
        if (!current(ticket, owner)) return;
        await verifyAccount(owner);
        if (!current(ticket, owner)) return;
        for (const attachment of detail?.attachments || []) {
          if (includeOther || attachment.kind === TASK_ATTACHMENT) found.push({ item, subjectName, attachment });
        }
      }
      if (!current(ticket, owner)) return;
      found.sort((a, b) => order(a) - order(b));
      for (const { item, subjectName, attachment } of found) addRow(item, subjectName, attachment);
      detailFailures = failures;
      previewOwner = owner;
      actions.hidden = results.hidden = !rows.length;
      setStatus((!tasks.length ? '没有符合筛选条件的作业。' : rows.length ? `找到 ${rows.length} 个附件，请勾选要下载的文件。` : '未找到可预览的附件。')
        + (failures ? ` 有 ${failures} 项作业详情读取失败，结果不完整；可重新预览。` : '')
        + (rows.length && !downloads?.download ? ' 当前浏览器的下载接口不可用。' : ''), !!failures);
    } catch {
      if (current(ticket, owner)) setStatus('无法确认当前校宝账号，预览已停止。请刷新作业后重试。', true);
    } finally {
      if (current(ticket, owner)) {
        busy = '';
        updateControls();
      }
    }
  }

  const labels = {
    handing: '正在交给浏览器…',
    accepted: '已交给浏览器，尚未确认完成',
    complete: '已完成（浏览器报告）',
    interrupted: '浏览器下载中断，可重新勾选',
    rejected: '未能交给浏览器下载，可重新勾选'
  };
  function setRowState(row, state) {
    row.state = state;
    row.stateNode.textContent = labels[state];
    row.stateNode.dataset.error = String(state === 'interrupted' || state === 'rejected');
  }

  function reportDownloads(note = '') {
    const count = (state) => rows.filter(row => row.state === state).length;
    const errors = count('rejected') + count('interrupted');
    setStatus(`已交浏览器、未确认完成 ${count('accepted')} 项 · 已完成 ${count('complete')} 项`
      + ` · 中断 ${count('interrupted')} 项 · 未交给浏览器 ${count('rejected')} 项。`
      + (note ? ` ${note}` : '') + (detailFailures ? ` 预览有 ${detailFailures} 项作业详情读取失败。` : ''), !!note || !!errors);
    updateControls();
  }

  let downloadNote = '';
  function settle(id, state) {
    const job = jobRows.get(id);
    if (!job || !current(job.ticket, job.owner) || !['complete', 'interrupted'].includes(state)) return;
    jobRows.delete(id);
    setRowState(job.row, state);
    reportDownloads(downloadNote);
  }

  downloads?.onChanged?.addListener(delta => settle(delta.id, delta.state?.current));

  async function downloadSelected() {
    const owner = getAccount();
    if (!owner || owner !== previewOwner || busy || paused || !downloads?.download) return;
    const picked = rows.filter(row => available(row) && row.checkbox.checked);
    if (!picked.length) return;
    const ticket = generation;
    busy = 'download';
    downloadNote = '';
    updateControls();
    try {
      for (const [index, row] of picked.entries()) {
        if (!current(ticket, owner)) return;
        setStatus(`正在确认登录并安排下载：${index + 1} / ${picked.length}…`);
        await verifyAccount(owner);
        if (!current(ticket, owner)) return;
        row.checkbox.checked = false;
        setRowState(row, 'handing');
        let id;
        try {
          id = await downloads.download({ url: row.url, filename: row.filename, conflictAction: 'uniquify', saveAs: false });
        } catch { /* Chrome errors may contain signed URLs; never render the raw message. */ }
        if (!current(ticket, owner)) return;
        if (!Number.isInteger(id) || id < 0) {
          setRowState(row, 'rejected');
          continue;
        }
        setRowState(row, 'accepted');
        jobRows.set(id, { row, ticket, owner });
        // Very small files can finish before the ID arrives. Reconcile without blocking the queue.
        void (async () => {
          try {
            const [item] = await downloads.search({ id });
            settle(id, item?.state);
          } catch { /* Keep accepted status when browser completion is unknown. */ }
        })();
      }
    } catch {
      if (current(ticket, owner)) downloadNote = '无法确认当前校宝账号，未继续安排剩余文件；请刷新作业后重试。';
    } finally {
      if (current(ticket, owner)) {
        busy = '';
        reportDownloads(downloadNote);
      }
    }
  }

  for (const input of [subject, pending, others]) input.addEventListener('change', () => {
    if (busy === 'download') return;
    clearPreview();
    readyMessage();
    updateControls();
  });
  selectAllButton.addEventListener('click', () => {
    const candidates = rows.filter(available);
    const checked = candidates.some(row => !row.checkbox.checked);
    for (const row of candidates) row.checkbox.checked = checked;
    updateControls();
  });
  cancelButton.addEventListener('click', () => {
    if (busy !== 'preview') return;
    clearPreview();
    setStatus('已停止预览，未启动任何下载。');
    updateControls();
    previewButton.focus();
  });
  previewButton.addEventListener('click', preview);
  downloadButton.addEventListener('click', downloadSelected);
  reset();
  return reset;
}
