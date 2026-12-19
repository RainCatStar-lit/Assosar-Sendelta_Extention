import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODULES, SKINS, STORAGE_KEY, defaultPrefs, normalizePrefs, loadPrefs, savePrefs,
  orderedModules, visibleModules, viewableModules, toggleModule, moveModule
} from '../extension/features.mjs';

function memoryStorage() {
  const map = new Map();
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)) };
}

test('default preferences list every module in order', () => {
  const prefs = defaultPrefs();
  assert.deepEqual(prefs.order, MODULES.map(module => module.id));
  assert.ok(MODULES.every(module => prefs.enabled[module.id] === true));
  assert.equal(prefs.skin, 'system');
  assert.deepEqual(visibleModules(prefs).map(module => module.id), MODULES.map(module => module.id));
  assert.equal(viewableModules(prefs).some(module => module.status === 'external'), false);
});

test('normalizePrefs repairs order, duplicates, unknown modules, skin and scrim', () => {
  const prefs = normalizePrefs({
    order: ['scores', 'scores', 'unknown', 'assignments'],
    enabled: { assignments: false, scores: false },
    skin: 'not-a-skin',
    background: { scrim: 99, label: 'x'.repeat(200) }
  });
  assert.deepEqual(prefs.order.slice(0, 2), ['scores', 'assignments']);
  assert.equal(new Set(prefs.order).size, MODULES.length);
  assert.deepEqual(new Set(prefs.order), new Set(MODULES.map(module => module.id)));
  assert.equal(prefs.enabled.assignments, false);
  assert.equal(prefs.enabled.scores, false);
  assert.equal(prefs.enabled.schedule, true);
  assert.equal(prefs.skin, 'system');
  assert.equal(prefs.background.scrim, 0.9);
  assert.equal(prefs.background.label.length, 120);
  assert.equal(normalizePrefs(null).skin, 'system');
  assert.equal(normalizePrefs({ background: { scrim: -2 } }).background.scrim, 0);
});

test('preferences round-trip through local storage and tolerate corrupt values', () => {
  const storage = memoryStorage();
  const prefs = defaultPrefs();
  prefs.skin = 'midnight';
  prefs.order = ['assignments', 'schedule'];
  savePrefs(prefs, storage);
  const loaded = loadPrefs(storage);
  assert.equal(loaded.skin, 'midnight');
  assert.equal(loaded.order[0], 'assignments');
  assert.equal(loaded.order[1], 'schedule');
  assert.ok(loaded.order.includes('questionnaire'));
  storage.setItem(STORAGE_KEY, '{bad json');
  assert.equal(loadPrefs(storage).skin, 'system');
  assert.doesNotThrow(() => savePrefs(defaultPrefs(), { setItem() { throw new Error('quota'); } }));
});

test('module toggles keep at least one viewable module', () => {
  let prefs = defaultPrefs();
  for (const module of MODULES) {
    if (module.status === 'external') continue;
    if (module.id === 'assignments') continue;
    prefs = toggleModule(prefs, module.id, false);
  }
  prefs = toggleModule(prefs, 'questionnaire', false);
  assert.deepEqual(viewableModules(prefs).map(module => module.id), ['assignments']);
  const lastAttempt = toggleModule(prefs, 'assignments', false);
  assert.equal(lastAttempt.enabled.assignments, true);
  prefs = toggleModule(prefs, 'schedule', true);
  assert.equal(prefs.enabled.schedule, true);
  prefs = toggleModule(prefs, 'questionnaire', true);
  assert.equal(visibleModules(prefs).some(module => module.id === 'questionnaire'), true);
});

test('module order changes swap neighbours and ignore boundaries', () => {
  const prefs = defaultPrefs();
  const moved = moveModule(prefs, 'schedule', -1);
  assert.deepEqual(moved.order.slice(0, 2), ['schedule', 'assignments']);
  assert.deepEqual(moveModule(prefs, 'assignments', -1).order, prefs.order);
  assert.deepEqual(moveModule(prefs, 'questionnaire', 1).order, prefs.order);
  assert.deepEqual(orderedModules(moved).slice(0, 2).map(module => module.id), ['schedule', 'assignments']);
  assert.ok(SKINS.some(skin => skin.id === 'midnight'));
});

test('wallpaper mask and card opacity persist independently, including zero', () => {
  const store=memoryStorage();
  savePrefs({background:{glass:0,scrim:.75}},store);
  assert.equal(loadPrefs(store).background.glass,0);
  assert.equal(loadPrefs(store).background.scrim,.75);
  assert.equal(normalizePrefs({background:{scrim:0}}).background.glass,.30);
  assert.equal(normalizePrefs({background:{glass:-1}}).background.glass,0);
  assert.equal(normalizePrefs({background:{glass:1.5}}).background.glass,1);
});

test('custom corner radius defaults, clamps and persists with preferences', () => {
  const store=memoryStorage();
  assert.equal(defaultPrefs().radius,21);
  assert.equal(normalizePrefs({radius:8}).radius,8);
  assert.equal(normalizePrefs({radius:-2}).radius,0);
  assert.equal(normalizePrefs({radius:99}).radius,40);
  assert.equal(normalizePrefs({radius:'12'}).radius,21);
  assert.equal(normalizePrefs({}).radius,21);
  const prefs=defaultPrefs();prefs.radius=7;
  savePrefs(prefs,store);
  assert.equal(loadPrefs(store).radius,7);
  savePrefs({radius:0},store);
  assert.equal(loadPrefs(store).radius,0);
});

test('home clock settings default, validate and persist with preferences', () => {
  const store=memoryStorage();
  assert.deepEqual(defaultPrefs().clock,{show:true,format:'hm'});
  assert.deepEqual(normalizePrefs({clock:{show:false,format:'hms'}}).clock,{show:false,format:'hms'});
  assert.deepEqual(normalizePrefs({clock:{show:false,format:'unknown'}}).clock,{show:false,format:'hm'});
  assert.deepEqual(normalizePrefs({clock:{show:'false'}}).clock,{show:true,format:'hm'});
  assert.deepEqual(normalizePrefs({}).clock,{show:true,format:'hm'});
  const prefs=defaultPrefs();prefs.clock={show:true,format:'hms'};
  savePrefs(prefs,store);
  assert.deepEqual(loadPrefs(store).clock,{show:true,format:'hms'});
});
