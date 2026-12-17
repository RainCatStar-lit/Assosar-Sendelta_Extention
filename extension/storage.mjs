// This module accepts only a stable, non-secret account ID. Credentials must
// never be passed to this module, including inside free text, files, or URLs.
const DB_NAME = 'task-extension-local-storage';
const DB_VERSION = 2;
const CACHE = 'cache';
const DRAFTS = 'drafts';
const UPLOADS = 'uploads';
const SUBMISSIONS = 'submissions';
const STORE_NAMES = [CACHE, DRAFTS, UPLOADS, SUBMISSIONS];
const UPLOAD_STATES = new Set(['pending', 'failed', 'done']);

function requireAccount(account) {
  if (typeof account !== 'string' || !account.trim()) {
    throw new TypeError('账号必须是非空的稳定标识，不能使用登录凭据。');
  }
  return account;
}

function requireId(id, label) {
  if ((typeof id === 'string' && id.trim()) || Number.isFinite(id)) return id;
  throw new TypeError(`${label}必须是非空字符串或有限数字。`);
}

function storageError(action, cause, fallback = '事务已中止，未保存任何更改。') {
  const detail = cause ? [cause.name, cause.message].filter(Boolean).join(': ') : fallback;
  return new Error(`${action}失败：${detail}`, cause ? { cause } : undefined);
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    let request;
    try {
      if (!globalThis.indexedDB) throw new Error('当前环境不支持 IndexedDB。');
      request = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
    } catch (cause) {
      reject(storageError('打开本地存储', cause));
      return;
    }

    let abandoned = false;
    let upgradeError;
    request.onupgradeneeded = () => {
      if (abandoned) {
        request.transaction.abort();
        return;
      }
      try {
        for (const name of STORE_NAMES) {
          if (!request.result.objectStoreNames.contains(name)) {
            request.result.createObjectStore(name);
          }
        }
      } catch (cause) {
        upgradeError = cause;
        request.transaction.abort();
      }
    };
    request.onblocked = () => {
      abandoned = true;
      reject(storageError('打开本地存储', null, '请关闭占用旧版本存储的其他扩展页面后重试。'));
    };
    request.onerror = () => reject(storageError('打开本地存储', upgradeError ?? request.error));
    request.onsuccess = () => {
      const db = request.result;
      if (abandoned) {
        db.close();
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

// Queue all requests synchronously. Request success alone does not mean that
// a write committed: only the transaction's complete event resolves a call.
async function runTransaction(stores, mode, action, queue) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      let transaction;
      try {
        transaction = db.transaction(stores, mode);
      } catch (cause) {
        reject(storageError(action, cause));
        return;
      }

      let request;
      let failure;
      transaction.oncomplete = () => {
        if (failure) reject(storageError(action, failure));
        else resolve(request?.result);
      };
      transaction.onerror = (event) => {
        // Do not prevent the default abort; this rolls back the full transaction.
        failure ??= event.target.error ?? transaction.error;
      };
      transaction.onabort = () => reject(storageError(action, failure ?? transaction.error));
      try {
        request = queue(transaction);
      } catch (cause) {
        failure = cause;
        transaction.abort();
      }
    });
  } finally {
    db.close();
  }
}

function prefixRange(prefix) {
  // Keys appended to these prefixes are strings or numbers, both of which
  // sort before an array key. The open upper bound excludes other scopes.
  return globalThis.IDBKeyRange.bound(prefix, [...prefix, []], false, true);
}

function copyCacheFields(source, fields, label) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new TypeError(`${label}必须是对象。`);
  }
  const result = {};
  for (const field of fields) {
    if (!Object.hasOwn(source, field)) continue;
    const value = source[field];
    if (value === null || value === undefined || typeof value === 'string' ||
        typeof value === 'boolean' || Number.isFinite(value)) {
      result[field] = value;
    } else {
      throw new TypeError(`${label}的 ${field} 字段必须是普通数据值。`);
    }
  }
  return result;
}

export async function readCache(account) {
  const key = requireAccount(account);
  return (await runTransaction([CACHE], 'readonly', '读取任务缓存',
    (tx) => tx.objectStore(CACHE).get(key))) ?? null;
}

export async function writeCache(account, cache) {
  const key = requireAccount(account);
  if (!cache || !Array.isArray(cache.items) || !Number.isFinite(cache.updatedAt)) {
    throw new TypeError('任务缓存必须包含任务数组和有效的更新时间。');
  }
  // Persist an allowlist of task fields, never raw authentication/API objects.
  const data = {
    semester: copyCacheFields(cache.semester, ['id', 'name', 'begin', 'end'], '学期'),
    items: cache.items.map((item) => copyCacheFields(
      item, ['id', 'name', 'subjectName', 'endTime', 'learningTaskState'], '任务',
    )),
    updatedAt: cache.updatedAt,
  };
  await runTransaction([CACHE], 'readwrite', '保存任务缓存',
    (tx) => tx.objectStore(CACHE).put(data, key));
}

export async function readDraft(account, taskId) {
  const key = [requireAccount(account), requireId(taskId, '任务 ID')];
  const text = await runTransaction([DRAFTS], 'readonly', '读取草稿',
    (tx) => tx.objectStore(DRAFTS).get(key));
  return typeof text === 'string' ? text : '';
}

export async function writeDraft(account, taskId, text) {
  const key = [requireAccount(account), requireId(taskId, '任务 ID')];
  if (typeof text !== 'string') throw new TypeError('草稿必须是字符串。');
  await runTransaction([DRAFTS], 'readwrite', '保存草稿',
    (tx) => tx.objectStore(DRAFTS).put(text, key));
}

export async function listUploads(account, taskId) {
  const scope = [requireAccount(account), requireId(taskId, '任务 ID')];
  return runTransaction([UPLOADS], 'readonly', '读取上传队列',
    (tx) => tx.objectStore(UPLOADS).getAll(prefixRange(scope)));
}

export async function putUpload(account, taskId, record) {
  if (!record || typeof record !== 'object') throw new TypeError('上传记录必须是对象。');
  const { id, name, size, file, status, error, createdAt } = record;
  const key = [requireAccount(account), requireId(taskId, '任务 ID'), requireId(id, '上传 ID')];
  if (typeof name !== 'string' || !Number.isFinite(size) || size < 0 ||
      !UPLOAD_STATES.has(status) || !Number.isFinite(createdAt)) {
    throw new TypeError('上传记录的名称、大小、状态或创建时间无效。');
  }
  if (error !== undefined && typeof error !== 'string') {
    throw new TypeError('上传记录的错误信息必须是字符串。');
  }
  const data = { id, name, size, status, createdAt };
  if (error !== undefined) data.error = error;
  if (status !== 'done' && file !== undefined) {
    if (typeof globalThis.File !== 'function' || !(file instanceof globalThis.File)) {
      throw new TypeError('上传记录的 file 必须是 File 对象。');
    }
    data.file = file;
  }
  // Replacing, not merging, releases the saved File after a successful upload.
  await runTransaction([UPLOADS], 'readwrite', '保存上传记录',
    (tx) => tx.objectStore(UPLOADS).put(data, key));
}

export async function deleteUpload(account, taskId, id) {
  const key = [requireAccount(account), requireId(taskId, '任务 ID'), requireId(id, '上传 ID')];
  await runTransaction([UPLOADS], 'readwrite', '删除上传记录',
    (tx) => tx.objectStore(UPLOADS).delete(key));
}

// A durable write-ahead marker survives reloads after an ambiguous POST.
// No answer text, credentials or attachment URLs are stored here.
export async function readSubmission(account, taskId) {
  const key = [requireAccount(account), requireId(taskId, '任务 ID')];
  return (await runTransaction([SUBMISSIONS], 'readonly', '读取提交状态',
    tx => tx.objectStore(SUBMISSIONS).get(key))) ?? null;
}

export async function writeSubmission(account, taskId, record) {
  const key = [requireAccount(account), requireId(taskId, '任务 ID')];
  if (!record || !['uncertain', 'verified'].includes(record.status) || !Number.isFinite(record.at)) {
    throw new TypeError('提交状态无效。');
  }
  await runTransaction([SUBMISSIONS], 'readwrite', '保存提交状态',
    tx => tx.objectStore(SUBMISSIONS).put({ status: record.status, at: record.at }, key));
}

export async function clearAccount(account) {
  const key = requireAccount(account);
  await runTransaction(STORE_NAMES, 'readwrite', '清除账号本地数据', (tx) => {
    const scope = prefixRange([key]);
    tx.objectStore(CACHE).delete(key);
    tx.objectStore(DRAFTS).delete(scope);
    tx.objectStore(UPLOADS).delete(scope);
    tx.objectStore(SUBMISSIONS).delete(scope);
  });
}
