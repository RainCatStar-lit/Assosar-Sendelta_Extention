export const SITE = 'https://sendeltastudent.schoolis.cn';

const PAGE_SIZE = 500;
const MAX_PAGES = 50;
const READ_TIMEOUT = 15_000;
const UPLOAD_TIMEOUT = 10 * 60_000;
const SAVE_TIMEOUT = 120_000;
const AUTH_MESSAGE = '无法确认校宝登录状态，请在校宝登录后重试。';
export const MAX_UPLOAD_FILES = 10;
export const MAX_UPLOAD_BYTES = 300 * 1024 * 1024;
// Formats accepted by the original school page's uploader dictionary.
export const UPLOAD_EXTENSIONS = Object.freeze([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'xlt', 'ppt', 'pptx', 'txt', 'csv', 'html', 'htm', 'xml', 'json', 'js', 'md', 'xmind',
  'jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg', 'webp', 'tiff', 'raw', 'psd', 'ai', 'eps',
  'mp4', 'avi', 'mov', 'mkv', 'wmv', 'flv', 'f4v', 'mpeg', 'mpg', 'vob', 'ts', 'm2ts', '3gp', 'rmvb', 'm4v',
  'mp3', 'wav', 'ogg', 'aac', 'flac', 'm4a', 'wma', 'ac3', 'dts', 'au', 'aiff', 'webm',
  'zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'z', 'tgz'
]);
const UPLOAD_EXTENSION_SET = new Set(UPLOAD_EXTENSIONS);
export const UPLOAD_ACCEPT = UPLOAD_EXTENSIONS.map(extension => `.${extension}`).join(',');

export function uploadExtension(name) {
  const base = text(name).trim();
  const dot = base.lastIndexOf('.');
  return dot > 0 && dot < base.length - 1 ? base.slice(dot + 1).toLowerCase() : '';
}

// Extensionless names keep working as before; named extensions must be on the school list.
export function uploadTypeSupported(name) {
  const extension = uploadExtension(name);
  return !extension || UPLOAD_EXTENSION_SET.has(extension);
}

export class SchoolError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SchoolError';
    this.code = code;
  }
}

const authError = () => new SchoolError('auth', AUTH_MESSAGE);
const formatError = () => new SchoolError('format', '校宝返回的数据格式不符合预期。');
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
// Server strings remain untrusted plain text: the UI must render them with textContent, not innerHTML.
const text = (value) => typeof value === 'string' ? value : '';

function identifier(value) {
  if (Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) return null;
  return /^(?:0+|-\d+|undefined|null|nan|false|unknown|anonymous)$/i.test(value) ? null : value;
}

function looksLikeLogin(value) {
  return /(?:请\s*(?:先|重新)?\s*登[录陆]|未\s*登[录陆]|登[录陆].{0,12}(?:失效|过期|超时)|会话.{0,12}(?:失效|过期|超时)|\b(?:unauthori[sz]ed|unauthenticated|not logged in|session expired|login required|sign[ -]?in|log[ -]?in)\b)/i.test(value);
}

export async function request(path, { query, body, headers, timeout = READ_TIMEOUT, diagnostic } = {}) {
  const url = new URL(path, SITE);
  if (query) url.search = new URLSearchParams(query).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let response;
  let raw;
  try {
    response = await fetch(url.href, {
      method: body ? 'POST' : 'GET',
      credentials: 'include',
      // Do not forward cookies or a multipart body to any redirect destination.
      redirect: 'manual',
      cache: 'no-store',
      signal: controller.signal,
      headers,
      body
    });
    if (diagnostic) diagnostic.http = response.status;
    if (response.status === 401 || response.status === 403 || response.type === 'opaqueredirect' ||
        response.redirected || (response.status >= 300 && response.status < 400)) {
      throw authError();
    }
    if (!response.ok) throw new SchoolError('http', `校宝请求失败（HTTP ${response.status}）。`);
    raw = await response.text();
  } catch (error) {
    if (controller.signal.aborted) throw new SchoolError('timeout', '校宝请求超时。');
    if (error instanceof SchoolError) throw error;
    throw new SchoolError('network', '无法连接校宝，请检查网络后重试。');
  } finally {
    clearTimeout(timer);
  }

  let result;
  try {
    result = JSON.parse(raw);
  } catch {
    if (/^\s*</.test(raw) && (looksLikeLogin(raw.slice(0, 16_384)) || /\btype\s*=\s*["']?password\b/i.test(raw.slice(0, 16_384)))) {
      throw authError();
    }
    throw formatError();
  }
  if (!isObject(result)) throw formatError();
  if (diagnostic && /^-?\d{1,6}$/.test(String(result.state))) diagnostic.state = Number(result.state);
  if ([401, '401', 403, '403'].includes(result.state) ||
      (result.state !== 0 && result.state !== '0' && [result.msg, result.msgCN, result.msgEN].some((msg) => looksLikeLogin(text(msg))))) {
    throw authError();
  }
  if (result.state !== 0 && result.state !== '0') {
    if (!Object.hasOwn(result, 'state')) throw formatError();
    throw new SchoolError('api', body ? '校宝拒绝了本次操作。' : '校宝未能处理该请求。');
  }
  return result.data;
}

export async function getAccount() {
  const data = await request('/api/MemberShip/GetCurrentStudentInfo');
  // A student-specific ID from the session endpoint; never fall back to a login/display name.
  const id = isObject(data) &&
    (!Object.hasOwn(data, 'isAuthenticated') || [true, 1, '1', 'true'].includes(data.isAuthenticated)) &&
    identifier(data.studentInfoId);
  if (!id) throw authError();
  return id;
}

function dateOnly(value) {
  const day = text(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const time = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day ? day : '';
}

export async function currentSemester() {
  const data = await request('/api/School/GetSchoolSemesters');
  if (!Array.isArray(data)) throw formatError();
  // The school's calendar dates are in China Standard Time (UTC+8), not the client time zone.
  const today = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const current = data.find((semester) => semester?.isNow === true || semester?.isNow === 1) ??
    data.find((semester) => {
      const begin = dateOnly(semester?.startDate);
      const end = dateOnly(semester?.endDate);
      return begin && end && begin <= today && today <= end;
    });
  if (!current) throw new SchoolError('format', '校宝没有返回当前学期。');
  const id = identifier(current.id);
  const begin = dateOnly(current.startDate);
  const end = dateOnly(current.endDate);
  if (!id || !begin || !end || begin > end || !text(current.name).trim()) throw formatError();
  return { id, name: current.name, begin, end };
}

export async function getAssignments() {
  const { id, name, begin, end } = await currentSemester();
  const items = [];
  const seen = new Set();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = await request('/api/LearningTask/GetList', { query: {
      semesterId: id, subjectId: 'null', typeId: 'null', key: '', beginTime: begin,
      endTime: end, mode: 'null', pageIndex: page, pageSize: PAGE_SIZE
    } });
    if (!isObject(data) || !Array.isArray(data.list)) throw formatError();
    const total = typeof data.totalCount === 'string' && /^\d+$/.test(data.totalCount) ? Number(data.totalCount) : data.totalCount;
    if (total != null && (!Number.isSafeInteger(total) || total < 0)) throw formatError();
    const seenBefore = seen.size;
    for (const row of data.list) {
      const rowId = identifier(row?.id);
      const state = typeof row?.learningTaskState === 'string' && /^\d+$/.test(row.learningTaskState)
        ? Number(row.learningTaskState) : row?.learningTaskState;
      if (!rowId || !Number.isSafeInteger(state)) throw formatError();
      if (seen.has(rowId)) continue;
      seen.add(rowId);
      items.push({ id: rowId, name: text(row.name), subjectName: text(row.subjectName), endTime: text(row.endTime), learningTaskState: state });
    }
    if (total != null) {
      if (items.length === total) return { semester: { id, name, begin, end }, items, updatedAt: Date.now() };
      if (items.length > total || seen.size === seenBefore) throw formatError();
    } else if (data.list.length < PAGE_SIZE) {
      return { semester: { id, name, begin, end }, items, updatedAt: Date.now() };
    } else if (seen.size === seenBefore) {
      throw formatError();
    }
  }
  throw new SchoolError('format', '校宝作业列表未能完整读取。');
}

function safeAttachmentURL(value) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f\\]/.test(value)) return null;
  const raw = value.trim();
  if (!/^https:\/\//i.test(raw) && !/^\/(?!\/)/.test(raw)) return null;
  try {
    const url = new URL(raw, SITE);
    if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) return url.href;
  } catch { /* Malformed URLs are unusable. */ }
  return null;
}

export async function getAssignment(id) {
  const taskId = identifier(id);
  if (!taskId) throw new SchoolError('input', '无效的作业编号。');
  const data = await request('/api/LearningTask/GetDetail', { query: { learningTaskId: taskId } });
  if (!isObject(data)) throw formatError();
  const title = text(data.learningTaskName) || text(data.name);
  if (!title.trim()) throw formatError();
  const attachments = [];
  for (const [field, kind] of [
    ['learningTaskDocuments', '任务附件'],
    ['learningTaskStudentDocuments', '学生附件'],
    ['teacherCommentDocuments', '教师评语附件']
  ]) {
    if (data[field] == null) continue;
    if (!Array.isArray(data[field])) throw formatError();
    for (const doc of data[field]) {
      const url = safeAttachmentURL(doc?.url);
      if (url) attachments.push({ name: text(doc.name).trim() || '未命名附件', url, kind });
    }
  }
  return { title, description: text(data.content ?? data.description), attachments,
    ...(text(data.comment) && { teacherComment: text(data.comment) }),
    ...(+data.learningTaskState === 4 && Number.isFinite(data.score) && { score: data.score, totalScore: data.totalScore })
  };
}

export async function uploadAttachment(file, diagnostic) {
  if (!(file instanceof Blob)) throw new SchoolError('input', '请选择有效的附件文件。');
  const body = new FormData();
  body.append('fileBase', file, text(file.name).trim() || 'attachment');
  const data = await request('/api/LearningTask/UploadDocument', { body, timeout: UPLOAD_TIMEOUT, diagnostic });
  const url = safeAttachmentURL(data?.url);
  if (!url) throw new SchoolError('format', '校宝未返回有效的附件地址。');
  return { url };
}

// Read-only submission snapshot. Never call ContinueAnswerForLearningtask here:
// its name alone does not establish that it is free of write side effects.
export async function getSubmissionSnapshot(id, { includeTask = false } = {}) {
  const taskId = identifier(id);
  if (!taskId) throw new SchoolError('input', '无效的作业编号。');
  const data = await request('/api/LearningTask/GetDetail', { query: { learningTaskId: taskId } });
  if (!isObject(data) || ![2, 3, 4, 5].includes(Number(data.learningTaskState)) ||
      (data.remark != null && typeof data.remark !== 'string') ||
      !Array.isArray(data.learningTaskStudentDocuments)) throw formatError();
  const documents = data.learningTaskStudentDocuments.map(doc => {
    const url = safeAttachmentURL(doc?.url);
    if (!url || typeof doc.name !== 'string') throw formatError();
    return { name: doc.name, url };
  });
  if (String(data.id) !== String(taskId)) throw new SchoolError('format', '学校返回了不匹配的作业编号，已停止操作。');
  const snapshot = { state: Number(data.learningTaskState), mode: data.mode,
    sourceType: data.sourceType, synced: data.isSynchroToMobiled, finishState: data.finishState,
    closed: data.isFirstSubmissionClosed, remark: data.remark ?? '', documents };
  if (includeTask) {
    // Probe scope must come from this exact task response, never a cached list.
    snapshot.subjectName = text(data.subjectName);
    snapshot.title = text(data.learningTaskName) || text(data.name);
  }
  return snapshot;
}

export function makeSubmissionPayload(id, remark, files) {
  if (!/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0 ||
      typeof remark !== 'string' || remark.length > 1000 || !Array.isArray(files) || files.length > MAX_UPLOAD_FILES) {
    throw new SchoolError('input', '提交参数无效，答案最多 1000 字、附件最多 10 个。');
  }
  const documents = files.map(file => {
    const url = safeAttachmentURL(file?.url);
    if (!url || typeof file.name !== 'string' || !file.name.trim() ||
        !Number.isSafeInteger(file.size) || file.size <= 0) {
      throw new SchoolError('input', '附件信息不完整或链接已丢失，请重新上传后提交。');
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new SchoolError('input', '单个文件不能超过 300 MiB，请压缩或拆分后再上传。');
    }
    const extension = uploadExtension(file.name);
    if (extension && !UPLOAD_EXTENSION_SET.has(extension)) {
      throw new SchoolError('input', '该文件格式不支持上传，请查看支持的文档、图片、音视频和压缩包格式。');
    }
    const type = extension ? `.${extension}` : '';
    return { id: 0, type, size: file.size, name: file.name, url };
  });
  if (!remark.trim() && !documents.length) throw new SchoolError('input', '请填写答案或上传至少一个附件。');
  return { learningTaskId: Number(id), remark, learningTaskStudentDocuments: documents };
}

export async function submitAssignment(payload, diagnostic) {
  // Rebuild an allowlisted body: new attachment IDs are always zero;
  // untrusted extra fields are discarded.
  const body = makeSubmissionPayload(payload?.learningTaskId, payload?.remark, payload?.learningTaskStudentDocuments);
  const data = await request('/api/LearningTask/Save', {
    body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, timeout: SAVE_TIMEOUT, diagnostic
  });
  if (data !== true) throw formatError();
}

export function submissionMatches(snapshot, payload) {
  // The school trims outer whitespace (e.g. a trailing newline left in the
  // textarea) and may normalize line endings. Compare the visible answer text
  // without treating those presentation-only differences as a mismatch.
  const answer = value => value.replace(/\r\n?/g, '\n').trim();
  if (![3, 4, 5].includes(snapshot.state) || answer(snapshot.remark) !== answer(payload.remark)) return false;
  const expected = payload.learningTaskStudentDocuments;
  if (snapshot.documents.length !== expected.length) return false;
  const remaining = [...snapshot.documents];
  for (const doc of expected) {
    const index = remaining.findIndex(item => item.name === doc.name && item.url === doc.url);
    if (index < 0) return false;
    remaining.splice(index, 1);
  }
  return true;
}

export function assertFirstSubmission(snapshot) {
  if (snapshot.state !== 2) throw new SchoolError('input', '作业不再是未提交状态；请核验结果，本助手不会覆盖或重交。');
  if (snapshot.closed === true) throw new SchoolError('input', '尚未交上：学校已关闭这份作业的首次提交。附件上传成功不代表已交作业；请联系老师重新开放提交。');
  if (snapshot.mode !== 0 || snapshot.closed !== false ||
      !Number.isInteger(snapshot.sourceType) || snapshot.sourceType === 2 ||
      snapshot.synced !== 0 || (snapshot.finishState !== null && !Number.isInteger(snapshot.finishState)) || snapshot.finishState === 6) {
    throw new SchoolError('input', '此作业类型或提交开放状态不支持安全提交。');
  }
  if (snapshot.remark.trim() || snapshot.documents.length) {
    throw new SchoolError('input', '学校已有答案或学生附件，为避免覆盖，已停止首次提交。');
  }
}

// A submission attempt may bypass only a known boolean deadline-closure flag.
// Every other safety restriction remains owned by the strict first-submission gate.
export function assertSubmissionAttempt(snapshot) {
  if (snapshot?.closed !== false && snapshot?.closed !== true) {
    throw new SchoolError('input', '无法确认首次提交关闭状态，已停止提交。');
  }
  assertFirstSubmission({ ...snapshot, closed: false });
}

// Legacy, user-triggered 班会 probe: retain its subject scope and error behavior.
export function assertClassMeetingProbe(snapshot) {
  const subject = text(snapshot?.subjectName).replace(/(?:\([^()]*\)|（[^（）]*）)\s*$/, '').trim();
  if (subject !== '班会') throw new SchoolError('input', '本次提交探测仅限班会作业。');
  if (snapshot.closed !== false && snapshot.closed !== true) {
    throw new SchoolError('input', '无法确认首次提交关闭状态，已停止班会提交探测。');
  }
  // Preserve the legacy probe's known-boolean bypass independently;
  // every other existing first-submission restriction still applies.
  assertFirstSubmission({ ...snapshot, closed: false });
}

export function groupAssignments(items) {
  const groups = new Map();
  for (const item of items) {
    const name = text(item.subjectName).replace(/(?:\([^()]*\)|（[^（）]*）)\s*$/, '').trim() || '未分科';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, 'zh-Hans-CN'))
    .map(([name, entries]) => ({ name, items: entries.sort(compareAssignmentDeadlines) }));
}

export function deadlineTime(value) {
  // School dates without an explicit zone belong to China Standard Time.
  const match = typeof value === 'string' && /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,7})?)?)(Z|[+-]\d{2}:?\d{2})?)?$/.exec(value.trim());
  if (!match) return NaN;
  const [, day, time = '23:59:59.999', zone = '+08:00'] = match;
  const date = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== day || time.startsWith('24:')) return NaN;
  return Date.parse(`${day}T${time}${zone}`);
}

export function compareAssignmentDeadlines(a, b) {
  const pendingA = a.learningTaskState === 2;
  const pendingB = b.learningTaskState === 2;
  if (pendingA !== pendingB) return pendingA ? -1 : 1;
  const da = deadlineTime(a.endTime);
  const db = deadlineTime(b.endTime);
  if (!Number.isFinite(da)) return Number.isFinite(db) ? 1 : 0;
  if (!Number.isFinite(db)) return -1;
  return pendingA ? da - db : db - da;
}
