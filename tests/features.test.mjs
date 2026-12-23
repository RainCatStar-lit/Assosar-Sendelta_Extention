import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODULES, SKINS, FONT_PRESETS, FONT_SIZE_MIN, FONT_SIZE_MAX, FONT_SIZE_DEFAULT, FONT_WEIGHT_MIN, FONT_WEIGHT_MAX, FONT_WEIGHT_DEFAULT, DENSITIES, CLOCK_OPACITY_MIN, CLOCK_OPACITY_MAX, CLOCK_OPACITY_DEFAULT, BUILTIN_WALLPAPERS, STORAGE_KEY, defaultPrefs, normalizePrefs, normalizeFont, fontFamily, loadPrefs, savePrefs,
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
  assert.deepEqual(defaultPrefs().clock,{show:true,format:'hm',opacity:CLOCK_OPACITY_DEFAULT});
  assert.deepEqual(normalizePrefs({clock:{show:false,format:'hms',opacity:0.5}}).clock,{show:false,format:'hms',opacity:0.5});
  assert.deepEqual(normalizePrefs({clock:{show:false,format:'unknown'}}).clock,{show:false,format:'hm',opacity:1});
  assert.deepEqual(normalizePrefs({clock:{show:'false'}}).clock,{show:true,format:'hm',opacity:1});
  assert.deepEqual(normalizePrefs({}).clock,{show:true,format:'hm',opacity:1});
  assert.equal(normalizePrefs({clock:{opacity:0}}).clock.opacity,CLOCK_OPACITY_MIN);
  assert.equal(normalizePrefs({clock:{opacity:9}}).clock.opacity,CLOCK_OPACITY_MAX);
  assert.equal(normalizePrefs({clock:{opacity:0.333}}).clock.opacity,0.35);
  const prefs=defaultPrefs();prefs.clock={show:true,format:'hms',opacity:0.6};
  savePrefs(prefs,store);
  assert.deepEqual(loadPrefs(store).clock,{show:true,format:'hms',opacity:0.6});
});

test('interface density defaults to normal and validates against the known presets', () => {
  assert.deepEqual(DENSITIES.map(item => item.id), ['normal', 'compact']);
  assert.equal(defaultPrefs().density, 'normal');
  assert.equal(normalizePrefs({}).density, 'normal');
  assert.equal(normalizePrefs({ density: 'compact' }).density, 'compact');
  assert.equal(normalizePrefs({ density: 'ultra' }).density, 'normal');
  assert.equal(normalizePrefs({ density: null }).density, 'normal');
});

test('custom font setting sanitizes, validates and persists with preferences', () => {
  const store=memoryStorage();
  assert.equal(defaultPrefs().font,'');
  assert.equal(normalizePrefs({}).font,'');
  assert.equal(normalizePrefs({font:'  霞鹜文楷  '}).font,'霞鹜文楷');
  assert.equal(normalizePrefs({font:42}).font,'');
  assert.equal(normalizePrefs({font:'A'.repeat(200)}).font.length,120);
  const cleaned=normalizePrefs({font:'霞鹜文楷; color:red'}).font;
  assert.equal(cleaned,'霞鹜文楷 colorred');
  assert.equal(/[;{}()]/.test(cleaned),false);
  assert.equal(normalizeFont('微软雅黑'),'微软雅黑');
  assert.equal(fontFamily(''),'');
  assert.equal(fontFamily('霞鹜文楷, "Microsoft YaHei", sans-serif'),'"霞鹜文楷", "Microsoft YaHei", sans-serif');
  assert.equal(fontFamily('serif'),'serif');
  const prefs=defaultPrefs();prefs.font='霞鹜文楷';
  savePrefs(prefs,store);
  assert.equal(loadPrefs(store).font,'霞鹜文楷');
  savePrefs({font:''},store);
  assert.equal(loadPrefs(store).font,'');
});

test('built-in font presets are clean, named and resolve to CSS stacks', () => {
  assert.ok(FONT_PRESETS.length>=5);
  assert.equal(FONT_PRESETS[0].value,'');
  assert.ok(FONT_PRESETS.every(preset=>preset.id&&preset.name&&typeof preset.value==='string'));
  assert.ok(FONT_PRESETS.every(preset=>normalizeFont(preset.value)===preset.value));
  const wenkai=FONT_PRESETS.find(preset=>preset.id==='wenkai');
  assert.equal(fontFamily(wenkai.value),'"LXGW WenKai", "LXGW WenKai Screen", "STKaiti", "KaiTi", "Kaiti SC", serif');
  assert.equal(fontFamily(FONT_PRESETS.find(preset=>preset.id==='mono').value).endsWith('monospace'),true);
});

test('interface font size defaults, clamps and persists with preferences', () => {
  const store=memoryStorage();
  assert.equal(FONT_SIZE_MIN,12);
  assert.equal(FONT_SIZE_MAX,20);
  assert.equal(FONT_SIZE_DEFAULT,14);
  assert.equal(defaultPrefs().fontSize,14);
  assert.equal(normalizePrefs({}).fontSize,14);
  assert.equal(normalizePrefs({fontSize:16}).fontSize,16);
  assert.equal(normalizePrefs({fontSize:99}).fontSize,20);
  assert.equal(normalizePrefs({fontSize:1}).fontSize,12);
  assert.equal(normalizePrefs({fontSize:15.6}).fontSize,16);
  assert.equal(normalizePrefs({fontSize:'16'}).fontSize,14);
  const prefs=defaultPrefs();prefs.fontSize=18;
  savePrefs(prefs,store);
  assert.equal(loadPrefs(store).fontSize,18);
});

test('interface font weight defaults to medium, clamps and snaps to 50s', () => {
  const store=memoryStorage();
  assert.equal(FONT_WEIGHT_MIN,400);
  assert.equal(FONT_WEIGHT_MAX,700);
  assert.equal(FONT_WEIGHT_DEFAULT,500);
  assert.equal(defaultPrefs().fontWeight,500);
  assert.equal(normalizePrefs({}).fontWeight,500);
  assert.equal(normalizePrefs({fontWeight:620}).fontWeight,600);
  assert.equal(normalizePrefs({fontWeight:675}).fontWeight,700);
  assert.equal(normalizePrefs({fontWeight:10}).fontWeight,400);
  assert.equal(normalizePrefs({fontWeight:999}).fontWeight,700);
  assert.equal(normalizePrefs({fontWeight:'600'}).fontWeight,500);
  const prefs=defaultPrefs();prefs.fontWeight=600;
  savePrefs(prefs,store);
  assert.equal(loadPrefs(store).fontWeight,600);
});

test('built-in wallpapers validate and persist independently from local uploads', () => {
  const store=memoryStorage();
  assert.ok(BUILTIN_WALLPAPERS.some(item=>item.id==='yuxiachengqi'&&item.name==='余霞成绮'));
  for (const [id, name] of [['morningforest', 'In the Morning Forest'], ['witcherlandscape', 'The Witcher Landscape'], ['himalaya', '云上喜马拉雅'], ['countryside', 'Countryside']]) {
    assert.ok(BUILTIN_WALLPAPERS.some(item => item.id === id && item.name === name), id);
  }
  assert.equal(new Set(BUILTIN_WALLPAPERS.map(item => item.id)).size, BUILTIN_WALLPAPERS.length);
  assert.equal(defaultPrefs().background.builtin,'');
  assert.equal(normalizePrefs({}).background.builtin,'');
  assert.equal(normalizePrefs({background:{builtin:'yuxiachengqi'}}).background.builtin,'yuxiachengqi');
  assert.equal(normalizePrefs({background:{builtin:'himalaya'}}).background.builtin,'himalaya');
  assert.equal(normalizePrefs({background:{builtin:'../../x'}}).background.builtin,'');
  assert.equal(normalizePrefs({background:{builtin:'yuxiachengqi',glass:0}}).background.glass,0);
  const prefs=defaultPrefs();prefs.background.builtin='yuxiachengqi';prefs.background.glass=0;
  savePrefs(prefs,store);
  const loaded=loadPrefs(store);
  assert.equal(loaded.background.builtin,'yuxiachengqi');
  assert.equal(loaded.background.glass,0);
});

test('flat buttons preference defaults off, normalizes strictly and persists', () => {
  const store=memoryStorage();
  assert.equal(defaultPrefs().flat,false);
  assert.equal(normalizePrefs({}).flat,false);
  assert.equal(normalizePrefs({flat:true}).flat,true);
  assert.equal(normalizePrefs({flat:'true'}).flat,false);
  assert.equal(normalizePrefs({flat:1}).flat,false);
  const prefs=defaultPrefs();prefs.flat=true;
  savePrefs(prefs,store);
  assert.equal(loadPrefs(store).flat,true);
});
