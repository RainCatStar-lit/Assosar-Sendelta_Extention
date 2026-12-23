// Shell registry and local display preferences.
// Only presentation is customisable: module visibility/order, skin, corner radius, font, clock and background.
// No submission safety rule reads from this module.

export const STORAGE_KEY = 'assosar-shell-prefs-v1';

export const MODULES = [
  { id: 'assignments', name: '作业', en: 'ASSIGNMENTS', description: '找作业、写答案、核对后交给学校。', status: 'ready', route: '#!/task/list', externalUrl: 'https://sendeltastudent.schoolis.cn/Home#!/task/list' },
  { id: 'schedule', name: '课表', en: 'SCHEDULE', description: '课程表与校历，按周查看课程、活动与日常安排。', status: 'ready', route: '#!/schedule', externalUrl: 'https://sendeltastudent.schoolis.cn/Home#!/schedule' },
  { id: 'scores', name: '成绩', en: 'SCORES', description: '动态成绩、学期科目表现与 GPA 设置。', status: 'ready', route: '#!/realtime/list', externalUrl: 'https://sendeltastudent.schoolis.cn/Home#!/realtime/list' },
  { id: 'attendance', name: '考勤', en: 'ATTENDANCE', description: '出勤率、迟到早退与课程考勤明细。', status: 'ready', route: '#!/attendance', externalUrl: 'https://sendeltastudent.schoolis.cn/Home#!/attendance' },
  { id: 'cloud', name: '资料库', en: 'LIBRARY', description: '老师分享与自己的学习资料。', status: 'ready', route: '/newstu/disk/share-with-me/all', externalUrl: 'https://sendeltastudent.schoolis.cn/newstu/disk/share-with-me/all' },
  { id: 'assistant', name: '学习助手', status: 'ready', description: '拆解任务与翻译' },
  { id: 'exam', name: '考试', en: 'EXAMS', description: '考试列表与成绩统计。', status: 'external', route: '#!/exam/list', externalUrl: 'https://sendeltastudent.schoolis.cn/Home#!/exam/list' },
  { id: 'assessment', name: '测评', en: 'ASSESSMENTS', description: '生涯测评与相关任务。', status: 'external', route: '/newstu/assessment/list', externalUrl: 'https://sendeltastudent.schoolis.cn/newstu/assessment/list' },
  { id: 'questionnaire', name: '问卷', en: 'QUESTIONNAIRES', description: '跳转校宝问卷页，保留原站点处理。', status: 'external', route: '', externalUrl: 'https://sendeltastaff.schoolis.cn/Questionnaire/StudentQuestionnaire' }
];

export const SKINS = [
  { id: 'system', name: '跟随系统主题', note: '随系统明暗切换' },
  { id: 'midnight', name: '深色', note: '低亮度深色' },
  { id: 'paper', name: '浅色', note: '暖白纸感' },
  { id: 'pine', name: '松间', note: '低饱和绿灰' },
  { id: 'cream', name: '暖白', note: '高对比浅色' }
];

export const FONT_PRESETS = [
  { id: 'system', name: '系统默认', value: '' },
  { id: 'sans', name: '思源黑体', value: '"Noto Sans SC", "Source Han Sans SC", "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei UI", sans-serif' },
  { id: 'serif', name: '思源宋体', value: '"Noto Serif SC", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", SimSun, serif' },
  { id: 'wenkai', name: '文楷', value: '"LXGW WenKai", "LXGW WenKai Screen", STKaiti, KaiTi, "Kaiti SC", serif' },
  { id: 'round', name: '圆体', value: '"Yuanti SC", YouYuan, "PingFang SC", "Microsoft YaHei UI", sans-serif' },
  { id: 'fangsong', name: '仿宋', value: 'FangSong, STFangsong, "FangSong_GB2312", serif' },
  { id: 'mono', name: '等宽', value: '"Cascadia Code", "JetBrains Mono", Consolas, "SFMono-Regular", "Noto Sans SC", monospace' }
];

export const FONT_SIZE_MIN = 12;
export const FONT_SIZE_MAX = 20;
export const FONT_SIZE_DEFAULT = 14;
export const FONT_WEIGHT_MIN = 400;
export const FONT_WEIGHT_MAX = 700;
export const FONT_WEIGHT_DEFAULT = 500;
export const DENSITIES = [
  { id: 'normal', name: '标准', note: '默认间距' },
  { id: 'compact', name: '紧凑', note: '更紧凑的列表与卡片' }
];
export const CLOCK_OPACITY_MIN = 0.2;
export const CLOCK_OPACITY_MAX = 1;
export const CLOCK_OPACITY_DEFAULT = 1;

export const BUILTIN_WALLPAPERS = [
  { id: 'yuxiachengqi', name: '余霞成绮', note: '极光夜空与落日海滩', file: 'wallpaper-yuxia.jpg', thumb: 'wallpaper-yuxia-thumb.jpg' },
  { id: 'morningforest', name: 'In the Morning Forest', note: '清晨薄雾里的秋色森林', file: 'wallpaper-forest.jpg', thumb: 'wallpaper-forest-thumb.jpg' },
  { id: 'witcherlandscape', name: 'The Witcher Landscape', note: '群山、城堡与谷地', file: 'wallpaper-witcher.jpg', thumb: 'wallpaper-witcher-thumb.jpg' },
  { id: 'himalaya', name: '云上喜马拉雅', note: '云海之上的雪山主峰', file: 'wallpaper-himalaya.jpg', thumb: 'wallpaper-himalaya-thumb.jpg' },
  { id: 'countryside', name: 'Countryside', note: '山谷草地与白色教堂', file: 'wallpaper-countryside.jpg', thumb: 'wallpaper-countryside-thumb.jpg' }
];

const GENERIC_FONTS = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui',
  'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong'
]);

export function normalizeFont(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[^\p{L}\p{N}\p{M} ,'"_.\-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function fontFamily(value) {
  const clean = normalizeFont(value);
  if (!clean) return '';
  const names = [];
  for (const part of clean.split(',')) {
    let name = part.trim();
    if (name.length >= 2 && ((name[0] === '"' && name.endsWith('"')) || (name[0] === "'" && name.endsWith("'")))) {
      name = name.slice(1, -1).trim();
    }
    if (!name) continue;
    const lower = name.toLowerCase();
    if (GENERIC_FONTS.has(lower)) names.push(lower);
    else names.push('"' + name.replace(/["']/g, '') + '"');
  }
  return names.join(', ');
}

export function defaultPrefs() {
  return {
    order: MODULES.map(module => module.id),
    enabled: Object.fromEntries(MODULES.map(module => [module.id, true])),
    skin: 'system',
    radius: 21,
    flat: false,
    font: '',
    fontSize: FONT_SIZE_DEFAULT,
    fontWeight: FONT_WEIGHT_DEFAULT,
    density: 'normal',
    clock: { show: true, format: 'hm', opacity: CLOCK_OPACITY_DEFAULT },
    background: { scrim: 0.55, glass: 0.30, label: '', builtin: '' }
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function normalizePrefs(value) {
  const base = defaultPrefs();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return base;
  const known = new Set(MODULES.map(module => module.id));
  const order = [];
  if (Array.isArray(value.order)) {
    for (const id of value.order) {
      if (typeof id === 'string' && known.has(id) && !order.includes(id)) order.push(id);
    }
  }
  for (const id of base.order) if (!order.includes(id)) order.push(id);
  const enabled = {};
  for (const module of MODULES) enabled[module.id] = value.enabled?.[module.id] !== false;
  const skin = SKINS.some(item => item.id === value.skin) ? value.skin : 'system';
  const radius = Number.isFinite(value.radius) ? clamp(value.radius, 0, 40) : base.radius;
  const flat = value.flat === true;
  const font = normalizeFont(value.font);
  const fontSize = Number.isFinite(value.fontSize) ? clamp(Math.round(value.fontSize), FONT_SIZE_MIN, FONT_SIZE_MAX) : base.fontSize;
  const fontWeight = Number.isFinite(value.fontWeight) ? clamp(Math.round(value.fontWeight / 50) * 50, FONT_WEIGHT_MIN, FONT_WEIGHT_MAX) : base.fontWeight;
  const density = DENSITIES.some(item => item.id === value.density) ? value.density : base.density;
  const clock = {
    show: value.clock?.show !== false,
    format: value.clock?.format === 'hms' ? 'hms' : 'hm',
    opacity: Number.isFinite(value.clock?.opacity)
      ? Math.round(clamp(value.clock.opacity, CLOCK_OPACITY_MIN, CLOCK_OPACITY_MAX) * 20) / 20
      : base.clock.opacity
  };
  const scrim = Number.isFinite(value.background?.scrim) ? clamp(value.background.scrim, 0, 0.9) : base.background.scrim;
  const glass = Number.isFinite(value.background?.glass) ? clamp(value.background.glass, 0, 1) : base.background.glass;
  const builtin = BUILTIN_WALLPAPERS.some(item => item.id === value.background?.builtin) ? value.background.builtin : '';
  return { order, enabled, skin, radius, flat, font, fontSize, fontWeight, density, clock, background: { scrim, glass, label: typeof value.background?.label === 'string' ? value.background.label.slice(0, 120) : '', builtin } };
}

export function loadPrefs(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    return raw ? normalizePrefs(JSON.parse(raw)) : defaultPrefs();
  } catch {
    return defaultPrefs();
  }
}

export function savePrefs(prefs, storage = globalThis.localStorage) {
  try { storage?.setItem(STORAGE_KEY, JSON.stringify(normalizePrefs(prefs))); } catch { /* Preferences are optional. */ }
}

export function orderedModules(prefs) {
  return normalizePrefs(prefs).order.map(id => MODULES.find(module => module.id === id)).filter(Boolean);
}

export function visibleModules(prefs) {
  const normalized = normalizePrefs(prefs);
  return orderedModules(normalized).filter(module => normalized.enabled[module.id]);
}

export function viewableModules(prefs) {
  return visibleModules(prefs).filter(module => module.status !== 'external');
}

export function toggleModule(prefs, id, enabled) {
  const normalized = normalizePrefs(prefs);
  if (!MODULES.some(module => module.id === id)) return normalized;
  if (!enabled) {
    const wouldRemain = viewableModules(normalized).some(module => module.id !== id);
    if (!wouldRemain) return normalized; // Keep at least one viewable module.
  }
  normalized.enabled[id] = Boolean(enabled);
  return normalized;
}

export function moveModule(prefs, id, direction) {
  const normalized = normalizePrefs(prefs);
  const index = normalized.order.indexOf(id);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= normalized.order.length) return normalized;
  const [item] = normalized.order.splice(index, 1);
  normalized.order.splice(next, 0, item);
  return normalized;
}

export function firstVisibleModule(prefs) {
  return visibleModules(prefs)[0] || null;
}
