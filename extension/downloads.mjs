import { safeDownloadFilename } from './attachments.mjs';

export const DOWNLOAD_DB = 'assosar-downloads';
export const DOWNLOAD_STORE = 'handles';
export const DOWNLOAD_KEY = 'directory';
export const DOWNLOAD_JOB_PREFIX = 'assosarDownload:';
export const DEFAULT_LOCATION = '桌面（默认）';

export function canPickDirectory() {
  return typeof globalThis.showDirectoryPicker === 'function';
}

export function directoryLabel(handle) {
  if (!handle) return DEFAULT_LOCATION;
  const name = typeof handle.name === 'string' ? handle.name : '';
  if (!name || /^(?:desktop|桌面)$/i.test(name)) return '桌面';
  return name;
}

export function attachmentUrl(url) {
  try {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.username || target.password) return null;
    return target.href;
  } catch {
    return null;
  }
}

export function uniqueFilename(name, taken = new Set()) {
  const safe = safeDownloadFilename(name);
  const used = taken instanceof Set ? taken : new Set(taken || []);
  if (!used.has(safe)) return safe;
  const dot = safe.lastIndexOf('.');
  const extension = dot > 0 ? safe.slice(dot) : '';
  const stem = dot > 0 ? safe.slice(0, dot) : safe;
  for (let index = 1; index < 10000; index++) {
    const candidate = `${stem} (${index})${extension}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${safe} (${used.size + 1})`;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前浏览器不支持保存下载位置'));
      return;
    }
    const request = indexedDB.open(DOWNLOAD_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DOWNLOAD_STORE)) db.createObjectStore(DOWNLOAD_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('无法读取下载位置'));
  });
}

async function withStore(mode, action) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DOWNLOAD_STORE, mode);
      const request = action(tx.objectStore(DOWNLOAD_STORE));
      let result;
      request.onsuccess = () => { result = request.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || request.error || new Error('无法保存下载位置'));
      tx.onabort = () => reject(tx.error || new Error('无法保存下载位置'));
    });
  } finally {
    db.close();
  }
}

export async function getDownloadDirectory() {
  try {
    return (await withStore('readonly', store => store.get(DOWNLOAD_KEY))) || null;
  } catch {
    return null;
  }
}

export async function saveDownloadDirectory(handle) {
  await withStore('readwrite', store => store.put(handle, DOWNLOAD_KEY));
}

export async function clearDownloadDirectory() {
  await withStore('readwrite', store => store.delete(DOWNLOAD_KEY));
}

export async function hasDirectoryPermission(handle, { request = false } = {}) {
  if (!handle) return false;
  if (typeof handle.queryPermission !== 'function') return true;
  const options = { mode: 'readwrite' };
  if (await handle.queryPermission(options) === 'granted') return true;
  if (!request || typeof handle.requestPermission !== 'function') return false;
  return await handle.requestPermission(options) === 'granted';
}

export async function chooseDownloadDirectory(existing = null) {
  if (!canPickDirectory()) throw new Error('当前浏览器不支持选择文件夹，请使用新版 Chrome 或 Edge');
  const base = { id: 'assosar-downloads', mode: 'readwrite' };
  let handle;
  try {
    handle = await globalThis.showDirectoryPicker({ ...base, startIn: existing || 'desktop' });
  } catch (error) {
    if (!existing || error?.name === 'AbortError' || error?.name === 'NotAllowedError') throw error;
    handle = await globalThis.showDirectoryPicker({ ...base, startIn: 'desktop' });
  }
  await saveDownloadDirectory(handle);
  return handle;
}

async function usedNames(directory) {
  const names = new Set();
  if (typeof directory.keys !== 'function') return names;
  for await (const name of directory.keys()) names.add(name);
  return names;
}

function describeDownloadError(error) {
  if (error?.name === 'NotAllowedError') return '未授予文件夹写入权限';
  if (error?.name === 'SecurityError') return '无法访问该文件夹';
  if (error?.name === 'QuotaExceededError') return '磁盘空间不足';
  return error?.message || '下载失败';
}

export async function downloadToDirectory(directory, attachments, { onProgress, signal } = {}) {
  if (!directory) throw new Error('未选择下载文件夹');
  const used = await usedNames(directory);
  const results = [];
  for (let index = 0; index < attachments.length; index++) {
    const item = attachments[index];
    const name = uniqueFilename(item.name, used);
    used.add(name);
    let handle = null;
    let writable = null;
    try {
      const href = attachmentUrl(item.url);
      if (!href) throw new Error('附件链接无效');
      onProgress?.(`正在下载 ${index + 1}/${attachments.length}：${name}`);
      const response = await fetch(href, {
        credentials: new URL(href).origin === 'https://sendeltastudent.schoolis.cn' ? 'include' : 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal
      });
      if (!response.ok) throw new Error(`服务器返回 ${response.status}`);
      if (/text\/html/i.test(response.headers?.get?.('content-type') || '')) {
        throw new Error('附件链接返回了网页而不是文件，请刷新作业详情后重试');
      }
      handle = await directory.getFileHandle(name, { create: true });
      writable = await handle.createWritable();
      if (response.body && typeof response.body.pipeTo === 'function') {
        await response.body.pipeTo(writable);
      } else {
        await writable.write(await response.blob());
        await writable.close();
      }
      results.push({ name, ok: true });
      onProgress?.(`已保存 ${index + 1}/${attachments.length}：${name}`);
    } catch (error) {
      if (writable) { try { await writable.abort(); } catch { /* already closed */ } }
      if (handle) { try { await directory.removeEntry(name); } catch { /* file never created */ } }
      results.push({ name, ok: false, error });
      onProgress?.(`下载失败 ${index + 1}/${attachments.length}：${name}（${describeDownloadError(error)}）`);
      if (signal?.aborted) break;
    }
  }
  return results;
}

export async function saveDownloadJob(attachments, title, subject) {
  const storage = globalThis.chrome?.storage?.session;
  if (!storage) throw new Error('当前环境无法创建下载任务');
  const token = crypto.randomUUID();
  await storage.set({
    [DOWNLOAD_JOB_PREFIX + token]: {
      attachments: attachments.map(({ name, url }) => ({ name, url })),
      title: title || '作业附件',
      subject: subject || ''
    }
  });
  return token;
}

export async function readDownloadJob(token) {
  const storage = globalThis.chrome?.storage?.session;
  if (!storage || !token) return null;
  const key = DOWNLOAD_JOB_PREFIX + token;
  const result = await storage.get(key);
  try { await storage.remove(key); } catch { /* optional cleanup */ }
  return result?.[key] || null;
}

export async function openDownloadPage(attachments, title, subject) {
  const tabs = globalThis.chrome?.tabs;
  if (!tabs?.create) throw new Error('当前环境无法打开下载页');
  const token = await saveDownloadJob(attachments, title, subject);
  await tabs.create({ url: globalThis.chrome.runtime.getURL(`download.html?job=${encodeURIComponent(token)}`) });
}
