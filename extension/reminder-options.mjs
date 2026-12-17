import { LEAD_HOURS, normalizeNoticeOptions } from './reminders.mjs';

function node(tag, text = '', className = '') {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}

export async function mountReminderOptions(root, ctx) {
  const { account } = ctx;
  const panel = node('section', '', 'notice-options');
  const head = node('div', '', 'notice-row');
  const status = node('p', '', 'notice-caption');
  status.setAttribute('role', 'status');
  head.append(node('h2', '学习提醒'));
  panel.append(head, status);
  root.replaceChildren(panel);
  if (!account) {
    status.textContent = '同步作业后可为当前账号设置提醒。';
    return;
  }
  const jump = node('button', '管理通知');
  jump.type = 'button';
  jump.addEventListener('click', () => ctx.openReminders());
  head.append(jump);
  const send = async (type, data = {}) => {
    const result = await chrome.runtime.sendMessage({ type: 'reminders:' + type, account, ...data });
    if (result?.error || !result?.options) throw new Error('unavailable');
    return result;
  };
  let initial;
  status.textContent = '正在读取提醒偏好…';
  try { initial = await send('options'); }
  catch {
    status.textContent = '提醒设置暂时不可用，请重新加载扩展。';
    return;
  }
  if (panel.parentNode !== root) return;
  let saved = normalizeNoticeOptions(initial.options);
  const fields = {}, hours = new Map();
  const base = initial.enabled ? '系统通知已开启' : '系统通知已关闭，可先设置偏好';
  status.textContent = base;
  jump.textContent = initial.enabled ? '管理通知' : '去开启通知';

  function toggle(key, label, caption) {
    const row = node('label', '', 'notice-row');
    const text = node('span');
    text.append(node('strong', label));
    if (caption) text.append(node('small', caption, 'notice-caption'));
    const input = node('input', '', 'notice-toggle');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.setAttribute('aria-label', label);
    input.name = key;
    fields[key] = input;
    row.append(text, input);
    panel.append(row);
  }
  function time(key, label) {
    const input = node('input');
    input.type = 'time';
    input.name = key;
    input.setAttribute('aria-label', label);
    input.required = true;
    fields[key] = input;
    return input;
  }

  toggle('badge', '扩展图标角标', '显示待交数量，随作业同步更新。无需开启系统通知。');
  toggle('fresh', '新作业', '首次检查只记录已有作业。');
  toggle('graded', '作业批改完成');
  const deadlines = node('div', '', 'notice-deadlines');
  deadlines.append(node('strong', '截止前提醒'), node('small', '可多选，全部取消即关闭截止提醒。', 'notice-caption'));
  const chips = node('div', '', 'notice-chips');
  for (const hour of LEAD_HOURS) {
    const label = node('label');
    const input = node('input');
    input.type = 'checkbox';
    input.value = String(hour);
    input.name = 'lead-hour';
    label.append(input, node('span', hour < 24 ? hour + ' 小时' : hour / 24 + ' 天'));
    chips.append(label);
    hours.set(hour, input);
  }
  deadlines.append(chips);
  panel.append(deadlines);
  toggle('scores', '成绩更新', '开启后会额外查询本学期成绩，通知不显示分数。');
  toggle('schedule', '本周课表变更', '开启后会额外查询本周课表，首次检查不提醒。');
  toggle('digest', '每日作业摘要', '汇总待交、即将到期与逾期的作业数量。');
  const dailyTime = node('div', '', 'notice-times');
  dailyTime.append('发送时间', time('digestAt', '每日摘要开始时间'));
  panel.append(dailyTime);
  toggle('quiet', '免打扰', '暂停后台检查，结束后只提醒仍需处理的事项。');
  const quietTimes = node('div', '', 'notice-times');
  quietTimes.append(time('quietFrom', '免打扰开始时间'), '至', time('quietTo', '免打扰结束时间'));
  panel.append(quietTimes);
  panel.append(node('p', '按北京时间计算。开启系统通知后，浏览器运行时约每 30 分钟检查一次，可能延迟。', 'notice-caption'));

  function showTimePickers() {
    dailyTime.hidden = !fields.digest.checked;
    quietTimes.hidden = !fields.quiet.checked;
  }
  function populate() {
    for (const [key, input] of Object.entries(fields)) {
      if (input.type === 'time') input.value = saved[key];
      else input.checked = saved[key];
    }
    for (const [hour, input] of hours) input.checked = saved.hours.includes(hour);
    showTimePickers();
  }
  populate();
  let last = 0;
  panel.addEventListener('change', async () => {
    showTimePickers();
    const options = { hours: LEAD_HOURS.filter(hour => hours.get(hour).checked) };
    for (const [key, input] of Object.entries(fields)) {
      if (input.type === 'time' && !input.validity.valid) {
        status.textContent = '请填写完整时间。';
        return;
      }
      options[key] = input.type === 'time' ? input.value : input.checked;
    }
    if (options.quiet && options.quietFrom === options.quietTo) {
      status.textContent = '免打扰的开始与结束时间需要不同。';
      return;
    }
    const version = ++last;
    status.textContent = '正在保存…';
    try {
      const count = ctx.items?.filter(item => item.learningTaskState === 2).length || 0;
      const result = await send('configure', { options, count });
      saved = normalizeNoticeOptions(result.options);
      if (version === last) status.textContent = base + ' · 已保存';
    } catch {
      if (version !== last) return;
      populate();
      status.textContent = '保存失败，已恢复上一次设置。';
    }
  });
}
