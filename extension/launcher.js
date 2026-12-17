import { registerReminders } from './reminders.mjs';
import { getAccount, getAssignments } from './school.mjs';
import { loadSchedule, loadScores } from './academic.mjs';

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('workspace.html') });
});

registerReminders(chrome, { getAccount, getAssignments, loadSchedule, loadScores });
