import {
  MODULES, SKINS, DENSITIES, FONT_PRESETS, FONT_SIZE_MIN, FONT_SIZE_MAX, FONT_SIZE_DEFAULT, FONT_WEIGHT_MIN, FONT_WEIGHT_MAX, FONT_WEIGHT_DEFAULT, CLOCK_OPACITY_MIN, CLOCK_OPACITY_MAX, CLOCK_OPACITY_DEFAULT, BUILTIN_WALLPAPERS, normalizePrefs, normalizeFont, fontFamily, loadPrefs, savePrefs, defaultPrefs, orderedModules,
  visibleModules, toggleModule, moveModule
} from './features.mjs';

import { $,el,btn,icon,schoolURL,link,toast,weekStart,time,read,save,download,option,check } from './ui.mjs';
import { SITE } from './school.mjs';
import { mountHome,layout,widgets } from './dashboard.mjs';
import { loadSchedule,loadScores,mountAcademic,clearAcademic } from './academic.mjs';
import { mountReminderOptions } from './reminder-options.mjs';
import { mountLibrary, openPreview, clearLibrary } from './library.mjs';
import { mountAssistant } from './assistant.mjs';
import { mountWallpaperTone } from './wallpaper-tone.mjs';
import { mountRefraction } from './refraction.mjs';
import { mountControls } from './controls.mjs';
const BG_DB = 'assosar-appearance';
const BG_STORE = 'files';
const BG_KEY = 'background';
const MAX_BG_BYTES = 8 * 1024 * 1024;

let prefs = loadPrefs();
let activeView = 'home';

let backgroundUrl = '';
let backgroundRequest = 0;
let tones;

function openAppearanceDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('IndexedDB unavailable'));
    const request = indexedDB.open(BG_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(BG_STORE)) request.result.createObjectStore(BG_STORE);
    };
    request.onerror = () => reject(request.error || new Error('无法打开外观存储'));
    request.onsuccess = () => resolve(request.result);
  });
}

async function appearanceRequest(mode, action) {
  const db = await openAppearanceDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(BG_STORE, mode);
      let request;
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      request = action(tx.objectStore(BG_STORE));
    });
  } finally { db.close(); }
}

async function readBackgroundBlob() {
  return (await appearanceRequest('readonly', store => store.get(BG_KEY))) || null;
}
async function writeBackgroundBlob(blob) {
  await appearanceRequest('readwrite', store => store.put(blob, BG_KEY));
}
async function deleteBackgroundBlob() {
  await appearanceRequest('readwrite', store => store.delete(BG_KEY));
}

function applyScrim() {
  const glass = prefs.background.glass;
  document.body.toggleAttribute('data-clear-cards', glass === 0);
  document.body.style.setProperty('--glass-opacity', (glass * 100) + '%');
  document.body.style.setProperty('--glass-filter', glass > 0 && glass < 1
    ? 'blur(' + Math.min(18, glass * 50) + 'px) saturate(135%)' : 'none');
  const alpha = Math.max(0, Math.min(0.9, Number(prefs.background?.scrim) || 0));
  document.body.style.setProperty('--bg-scrim-color','color-mix(in srgb,var(--bg) '+(alpha*100)+'%, transparent)');
  document.body.style.setProperty('--wall-mask',String(alpha));
  document.body.style.setProperty('--card-mask',String(glass));
  tones?.refresh();
}

function applyRadius() {
  document.body.style.setProperty('--ui-radius', (Number.isFinite(prefs.radius) ? prefs.radius : 21) + 'px');
}

function applyFont() {
  const stack = fontFamily(prefs.font);
  if (stack) document.body.style.setProperty('--ui-font', stack + ', var(--ui-font-default)');
  else document.body.style.removeProperty('--ui-font');
}

function applyFontSize() {
  const size = Number.isFinite(prefs.fontSize) ? prefs.fontSize : FONT_SIZE_DEFAULT;
  document.documentElement.style.setProperty('--ui-font-scale', String(size / FONT_SIZE_DEFAULT));
}

function applyFontWeight() {
  const weight = Number.isFinite(prefs.fontWeight) ? prefs.fontWeight : FONT_WEIGHT_DEFAULT;
  document.body.style.setProperty('--ui-font-weight', String(weight));
}

function applyDensity() {
  if (!document.body?.dataset) return;
  if (prefs.density === 'compact') document.body.dataset.density = 'compact';
  else delete document.body.dataset.density;
}

function applyClock() {
  const opacity = Number.isFinite(prefs.clock?.opacity) ? prefs.clock.opacity : CLOCK_OPACITY_DEFAULT;
  document.body.style.setProperty('--a-clock-opacity', String(opacity));
}

function applySkin() {
  if (document.body?.dataset) {
    if (prefs.skin === 'system') delete document.body.dataset.skin;
    else document.body.dataset.skin = prefs.skin;
  }
  applyFlat();
  applyRadius();
  applyFont();
  applyFontSize();
  applyFontWeight();
  applyDensity();
  applyClock();
  applyScrim();
}

function applyFlat() {
  if (!document.body?.toggleAttribute) return;
  document.body.toggleAttribute('data-flat', prefs.flat === true);
}

function setBackgroundUrl(url) {
  if (backgroundUrl && backgroundUrl !== url && backgroundUrl.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(backgroundUrl);
  backgroundUrl = url || '';
  const body = document.body;
  if (!body) return;
  if (backgroundUrl) {
    body.classList?.add('has-bg');
    body.style?.setProperty?.('--bg-image', `url("${backgroundUrl}")`);
  } else {
    body.classList?.remove('has-bg');
    body.style?.removeProperty?.('--bg-image');
  }
  tones?.set(backgroundUrl);
  applyScrim();
}

async function loadSavedBackground() {
  const request = ++backgroundRequest;
  const builtin = BUILTIN_WALLPAPERS.find(item => item.id === prefs.background.builtin);
  if (builtin) {
    const url = globalThis.chrome?.runtime?.getURL?.(builtin.file) || builtin.file;
    setBackgroundUrl(url);
    return;
  }
  try {
    const blob = await readBackgroundBlob();
    if (request === backgroundRequest) setBackgroundUrl(blob ? URL.createObjectURL(blob) : '');
  } catch {
    if (request === backgroundRequest) setBackgroundUrl('');
  }
}

const home={id:'home',name:'今天'}, settings={id:'settings',name:'设置'};
const cardsKey='assosar-a-cards';
let cards=layout(read(cardsKey,{}));
function customize(root, ctx, repaint){
  const foldKey='assosar-settings-fold',savedFolds=read(foldKey,{});
  function settingsFold(id,title,desc,children){
    const block=el('details','a-block settings-fold');
    block.dataset.fold=id;
    block.open=!savedFolds||typeof savedFolds[id]!=='boolean'?true:savedFolds[id];
    const summary=el('summary','settings-summary'),text=el('span','settings-summary-text');
    text.append(el('strong','',title));if(desc)text.append(el('small','',desc));
    const chevron=el('span','settings-chevron');chevron.append(icon('right',16));
    summary.append(text,chevron);
    const body=el('div','settings-body');body.append(...children);
    block.append(summary,body);
    block.addEventListener('toggle',()=>{savedFolds[id]=block.open;save(foldKey,savedFolds)});
    return block;
  }
  const opt=el('div','a-flex');
  for(const skin of SKINS){
    const b=btn(skin.name,()=>{prefs.skin=skin.id;savePrefs(prefs);applySkin();opt.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))},'chip');
    b.setAttribute('aria-pressed',String(prefs.skin===skin.id));opt.append(b);
  }
  const radiusBox=el('div','range-options radius-options');
  const radiusLabel=el('label','','圆角');
  const radiusRange=el('input');radiusRange.type='range';radiusRange.min=0;radiusRange.max=40;radiusRange.step=1;
  radiusRange.value=String(Number.isFinite(prefs.radius)?prefs.radius:21);radiusRange.setAttribute('aria-label','圆角');
  const radiusValue=el('output');
  const preview=el('div','radius-preview'),previewClip=el('div','radius-preview-clip'),previewCard=el('div','radius-preview-card');
  const previewValue=el('span');
  previewCard.append(el('strong','','圆角预览'),previewValue);
  previewClip.append(previewCard);preview.append(previewClip);
  preview.setAttribute('aria-hidden','true');
  let previewTimer=0;
  function paintRadius(){
    radiusValue.textContent=radiusRange.value+' px';
    radiusRange.setAttribute('aria-valuetext',radiusValue.textContent);
    radiusRange.style.setProperty('--filled',(Number(radiusRange.value)/Number(radiusRange.max)*100)+'%');
    previewValue.textContent=radiusValue.textContent;
  }
  function showPreview(){
    preview.classList.add('is-open');preview.setAttribute('aria-hidden','false');
    clearTimeout(previewTimer);
    previewTimer=setTimeout(()=>{preview.classList.remove('is-open');preview.setAttribute('aria-hidden','true')},3000);
  }
  radiusRange.oninput=()=>{
    prefs.radius=Number(radiusRange.value);
    paintRadius();applyRadius();savePrefs(prefs);showPreview();
  };
  paintRadius();radiusLabel.append(radiusRange,radiusValue);radiusBox.append(radiusLabel);
  const fontBox=el('div','font-options');
  const fontPresets=el('div','a-flex font-presets');
  const fontList=el('datalist');fontList.id='font-presets';
  for(const name of ['微软雅黑','苹方','宋体','等线','楷体','仿宋','幼圆','霞鹜文楷','Noto Sans SC','Noto Serif SC','Microsoft YaHei','PingFang SC','Cascadia Code','Consolas','sans-serif','serif','monospace']){
    const item=el('option');item.value=name;fontList.append(item);
  }
  const fontInput=el('input','font-input');fontInput.type='text';fontInput.maxLength=120;fontInput.autocomplete='off';
  fontInput.placeholder='自定义字体：输入已安装的字体名称';fontInput.value=FONT_PRESETS.some(preset=>normalizeFont(preset.value)===normalizeFont(prefs.font))?'':(prefs.font||'');
  fontInput.spellcheck=false;fontInput.setAttribute('aria-label','自定义字体');fontInput.setAttribute('list','font-presets');
  const fontChips=FONT_PRESETS.map(preset=>{
    const b=btn(preset.name,()=>{
      fontInput.value='';prefs.font=normalizeFont(preset.value);applyFont();savePrefs(prefs);paintFont();
    },'chip');
    b.title=preset.value||'使用系统默认字体';
    fontPresets.append(b);
    return {b,preset};
  });
  function paintFont(){
    const active=normalizeFont(prefs.font);
    fontChips.forEach(({b,preset})=>b.setAttribute('aria-pressed',String(normalizeFont(preset.value)===active)));
  }
  fontInput.oninput=()=>{
    prefs.font=normalizeFont(fontInput.value);applyFont();savePrefs(prefs);paintFont();
  };
  fontInput.onchange=()=>{fontInput.value=prefs.font||''};
  const fontRow=el('div','font-row');fontRow.append(fontInput);
  paintFont();
  const sizeBox=el('div','range-options font-size-options');
  const sizeLabel=el('label','','字号'),sizeRange=el('input'),sizeValue=el('output');
  sizeRange.type='range';sizeRange.min=String(FONT_SIZE_MIN);sizeRange.max=String(FONT_SIZE_MAX);sizeRange.step=1;
  sizeRange.value=String(Number.isFinite(prefs.fontSize)?prefs.fontSize:FONT_SIZE_DEFAULT);
  sizeRange.setAttribute('aria-label','字号');
  function paintFontSize(){
    sizeValue.textContent=prefs.fontSize+'px';
    sizeRange.setAttribute('aria-valuetext',prefs.fontSize+' 像素');
    sizeRange.style.setProperty('--filled',((prefs.fontSize-FONT_SIZE_MIN)*100/(FONT_SIZE_MAX-FONT_SIZE_MIN))+'%');
  }
  sizeRange.oninput=()=>{
    prefs.fontSize=Math.min(FONT_SIZE_MAX,Math.max(FONT_SIZE_MIN,Math.round(Number(sizeRange.value))));
    applyFontSize();savePrefs(prefs);paintFontSize();
  };
  paintFontSize();sizeLabel.append(sizeRange,sizeValue);sizeBox.append(sizeLabel);
  const weightBox=el('div','range-options font-weight-options');
  const weightLabel=el('label','字重'),weightRange=el('input'),weightValue=el('output');
  weightRange.type='range';weightRange.min=String(FONT_WEIGHT_MIN);weightRange.max=String(FONT_WEIGHT_MAX);weightRange.step=50;
  weightRange.value=String(Number.isFinite(prefs.fontWeight)?prefs.fontWeight:FONT_WEIGHT_DEFAULT);
  weightRange.setAttribute('aria-label','字重');
  function weightName(weight){
    if(weight<=450)return '标准';
    if(weight<=550)return '适中';
    if(weight<=650)return '较粗';
    return '加粗';
  }
  function paintFontWeight(){
    weightValue.textContent=weightName(prefs.fontWeight)+' '+prefs.fontWeight;
    weightRange.setAttribute('aria-valuetext',weightValue.textContent);
    weightRange.style.setProperty('--filled',((prefs.fontWeight-FONT_WEIGHT_MIN)*100/(FONT_WEIGHT_MAX-FONT_WEIGHT_MIN))+'%');
  }
  weightRange.oninput=()=>{
    prefs.fontWeight=Math.min(FONT_WEIGHT_MAX,Math.max(FONT_WEIGHT_MIN,Math.round(Number(weightRange.value)/50)*50));
    applyFontWeight();savePrefs(prefs);paintFontWeight();
  };
  paintFontWeight();weightLabel.append(weightRange,weightValue);weightBox.append(weightLabel);
  fontBox.append(fontPresets,fontRow,el('p','muted','点击预设即可即时预览；也可以填写本机已安装的字体名称，多个候选字体用英文逗号分隔。留空或选择「系统默认」时跟随系统字体；本机缺少所选字体时，浏览器会自动回退到下一个候选或系统字体。'),fontList,sizeBox,weightBox,el('p','muted','部分字体只有常规和加粗两档；如果文字仍然偏细，可以把字重调到「较粗」或「加粗」。'));
  const file=el('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';file.hidden=true;
  const bg=el('div','a-flex bg-actions'),bgBox=el('div','background-options'),bgPresets=el('div','bg-presets'),sliders=el('div','range-options glass-options');
  const bgCards=BUILTIN_WALLPAPERS.map(item=>{
    const b=btn('',()=>{
      prefs.background.builtin=item.id;savePrefs(prefs);paintBackground();void loadSavedBackground();
    },'bg-preset');
    const img=el('img');img.src=item.thumb;img.alt='';img.width=240;img.height=138;img.loading='lazy';
    const copy=el('span','bg-preset-copy');copy.append(el('strong','',item.name),el('span','',item.note));
    b.append(img,copy);b.title='使用内置壁纸：'+item.name;bgPresets.append(b);
    return {b,item};
  });
  function paintBackground(){
    bgCards.forEach(({b,item})=>b.setAttribute('aria-pressed',String(prefs.background.builtin===item.id)));
  }
  function slider(key,name,max) {
    const label=el('label','',name),range=el('input'),value=el('output');
    range.type='range';range.min=0;range.max=max;range.step=5;
    range.value=Math.round(prefs.background[key]*100);range.setAttribute('aria-label',name);
    function show(){
      value.textContent=range.value+'%';
      range.setAttribute('aria-valuetext',value.textContent);
      range.style.setProperty('--filled',Number(range.value)*100/max+'%');
    }
    range.oninput=()=>{prefs.background[key]=Number(range.value)/100;show();applyScrim();savePrefs(prefs)};
    show();label.append(range,value);sliders.append(label);
  }
  slider('scrim','背景遮罩',90);
  slider('glass','卡片不透明度',100);
  const clockBox=el('div','clock-options'),clockRow=el('div','clock-row');
  const clockToggle=check('在「下一节课」卡片右侧显示当前时间',prefs.clock.show,v=>{
    prefs.clock.show=v;clockFormat.disabled=!v;savePrefs(prefs);
  });
  const clockFormatLabel=el('label','','时间格式');
  const clockFormat=el('select');
  clockFormat.append(option('时:分','hm'),option('时:分:秒','hms'));
  clockFormat.value=prefs.clock.format==='hms'?'hms':'hm';
  clockFormat.setAttribute('aria-label','时间格式');clockFormat.disabled=!prefs.clock.show;
  clockFormat.onchange=()=>{prefs.clock.format=clockFormat.value==='hms'?'hms':'hm';savePrefs(prefs)};
  clockFormatLabel.append(clockFormat);
  clockRow.append(clockToggle,clockFormatLabel);
  const clockOpacityBox=el('div','range-options clock-opacity'),clockOpacityLabel=el('label','','时钟不透明度');
  const clockOpacityRange=el('input'),clockOpacityValue=el('output');
  clockOpacityRange.type='range';clockOpacityRange.min=String(CLOCK_OPACITY_MIN*100);clockOpacityRange.max=String(CLOCK_OPACITY_MAX*100);clockOpacityRange.step='5';
  clockOpacityRange.value=String(Math.round((Number.isFinite(prefs.clock.opacity)?prefs.clock.opacity:CLOCK_OPACITY_DEFAULT)*100));
  clockOpacityRange.setAttribute('aria-label','时钟不透明度');
  function paintClockOpacity(){
    const value=Number(clockOpacityRange.value);
    clockOpacityValue.textContent=value+'%';
    clockOpacityRange.setAttribute('aria-valuetext',value+'%');
    clockOpacityRange.style.setProperty('--filled',((value-CLOCK_OPACITY_MIN*100)/((CLOCK_OPACITY_MAX-CLOCK_OPACITY_MIN)*100)*100)+'%');
  }
  clockOpacityRange.oninput=()=>{
    prefs.clock.opacity=Number(clockOpacityRange.value)/100;
    paintClockOpacity();applyClock();savePrefs(prefs);
  };
  paintClockOpacity();clockOpacityLabel.append(clockOpacityRange,clockOpacityValue);clockOpacityBox.append(clockOpacityLabel);
  clockBox.append(clockRow,clockOpacityBox);
  file.onchange=async()=>{
    const img=file.files[0];if(!img)return;
    if(!/^image\/(jpeg|png|webp)$/.test(img.type)||img.size>MAX_BG_BYTES)return toast('请用不超过 8 MB 的 JPG、PNG 或 WebP。');
    try{
      backgroundRequest++;
      prefs.background.builtin='';savePrefs(prefs);paintBackground();
      await writeBackgroundBlob(img);
      setBackgroundUrl(URL.createObjectURL(img));
      toast('背景已保存在本机。');
    }catch{toast('无法保存背景。')}
  };
  bg.append(file,btn('选择本机图片',()=>file.click()),btn('移除',async()=>{
    backgroundRequest++;
    try{await deleteBackgroundBlob()}catch{toast('无法清除本机背景缓存')}
    prefs.background.builtin='';savePrefs(prefs);file.value='';setBackgroundUrl('');paintBackground();
  }));
  bgBox.append(bgPresets,bg,el('p','muted','内置壁纸随扩展打包，无需联网；本地背景仅保存在本机浏览器，不上传、不打包。'),sliders);
  paintBackground();
  const flatRow=el('div','a-flex appearance-flat');
  flatRow.append(check('扁平化按钮',!!prefs.flat,v=>{prefs.flat=!!v;savePrefs(prefs);applySkin();}),el('span','muted','关闭时使用默认的半透明效果'));
  const densityBox=el('div','appearance-block'),densityRow=el('div','a-flex');
  const densityChips=DENSITIES.map(item=>{
    const b=btn(item.name,()=>{
      prefs.density=item.id;savePrefs(prefs);applyDensity();
      densityChips.forEach(({b,item})=>b.setAttribute('aria-pressed',String(prefs.density===item.id)));
    },'chip');
    b.title=item.note;b.setAttribute('aria-pressed',String(prefs.density===item.id));densityRow.append(b);
    return {b,item};
  });
  densityBox.append(el('span','appearance-label','界面密度'),densityRow,el('p','muted','紧凑模式会缩小列表行、卡片和折叠面板的间距。'));
  const appearanceFold=settingsFold('appearance','外观','皮肤、按钮风格、密度与圆角',[opt,densityBox,flatRow,radiusBox,preview]);
  const fontFold=settingsFold('font','字体','字体预设、字号、字重与自定义字体',[fontBox]);
  const bgFold=settingsFold('background','背景','壁纸、遮罩与卡片不透明度',[bgBox]);
  const clockFold=settingsFold('clock','时间显示','「下一节课」卡片上的当前时间',[clockBox]);
  function sortable(foldId,name,desc,rows,onMove,onToggle){
    const list=el('div','sort-list');
    rows.forEach(({id,label,on},i)=>{
      const row=el('div','sort-row');
      const up=btn('',()=>onMove(id,-1)),down=btn('',()=>onMove(id,1));
      up.append(icon('right',15));down.append(icon('right',15));
      up.disabled=!i;down.disabled=i===rows.length-1;
      up.setAttribute('aria-label','上移'+label);down.setAttribute('aria-label','下移'+label);
      row.append(check(label,on,v=>onToggle(id,v)),up,down);list.append(row);
    });
    return settingsFold(foldId,name,desc,[list]);
  }
  function commit(){savePrefs(prefs);save(cardsKey,cards);repaint()}
  const homeFold=sortable('home','首页组件','首页显示哪些组件与顺序',cards.order.map(id=>({id,label:widgets[id],on:!cards.off.includes(id)})),(id,d)=>{
    const i=cards.order.indexOf(id);cards.order.splice(i,1);cards.order.splice(i+d,0,id);commit();
  },(id,on)=>{if(!on&&cards.off.length===cards.order.length-1)toast('请保留一个组件。');
    else cards.off=on?cards.off.filter(v=>v!==id):[...cards.off,id];commit()});
  const sideFold=sortable('sidebar','侧边栏','侧边栏模块的显示与顺序',orderedModules(prefs).map(m=>({id:m.id,label:m.name,on:prefs.enabled[m.id]})),(id,d)=>{
    prefs=moveModule(prefs,id,d);commit();
  },(id,on)=>{prefs=toggleModule(prefs,id,on);if(prefs.enabled[id]!==on)toast('请保留一个可用模块。');commit()});
  const reminderBody=el('div');
  const notifyFold=settingsFold('reminders','作业提醒','在本机通知里提醒待交作业',[reminderBody]);
  if(ctx.account)mountReminderOptions(reminderBody,ctx);
  else reminderBody.append(el('p','muted','登录校宝并同步后可设置提醒。'));
  const tools=el('div','a-flex');
  const input=el('input');input.type='file';input.accept='.json';input.hidden=true;
  input.onchange=async()=>{
    try{
      const file=input.files[0];if(!file||file.size>65536)throw Error();
      const v=JSON.parse(await file.text());if(v.version!=='assosar-a-1'||!Array.isArray(v.prefs?.order)||!Array.isArray(v.cards?.order))throw Error();
      prefs=normalizePrefs(v.prefs);cards=layout(v.cards);applySkin();commit();void loadSavedBackground();toast('布局已导入。')
    }catch{toast('请选择由 Assosar A 导出的布局文件。')}
  };
  tools.append(input,btn('导出布局',()=>download('Assosar-A.json',new Blob([JSON.stringify({version:'assosar-a-1',prefs,cards})],{type:'application/json'}))),
    btn('导入布局',()=>input.click()),btn('恢复默认布局',()=>{prefs=defaultPrefs();cards=layout();applySkin();commit();void loadSavedBackground()}));
  const dataFold=settingsFold('data','个性化设置','导出、导入或恢复默认布局',[tools,el('p','muted','仅包含外观、组件与导航布局。背景图片和学习数据留在本机。')]);
  root.append(appearanceFold,fontFold,bgFold,clockFold,homeFold,sideFold,notifyFold,dataFold,el('p','muted','Assosar A  ·  0.8.4-beta-2  ·  基于 RaincatSky 的 Assosar 独立改编，非校方产品。'));
}

export function mountShell(){
  if(!document.createElementNS)return {};
  tones=mountWallpaperTone();
  mountControls();
  mountRefraction();
  const all=[home,...MODULES,settings],lookup=id=>all.find(m=>m.id===id);
  let bridge,cleanup,owner,hiddenScores=read('assosar-a-privacy',false)===true;
  let loaded=new Map(),library=[],generation=0;
  let selected=0,results=[],enterDir=0;
  const nav=$('shell-nav'),content=$('content'),panel=$('shell-view-assignments'),dialog=$('spotlight');
  if(location.hash==='#panel')activeView='assignments';
  const phone=matchMedia('(max-width: 800px)');
  function menu(show){
    document.body.classList.toggle('show-menu',show);$('scrim').hidden=!show;
    $('sidebar').inert=!show&&phone.matches;$('canvas').inert=show;
    if(show)$('find').focus();
  }
  phone.addEventListener('change',()=>menu(false));menu(false);
  $('scrim').onclick=()=>menu(false);$('nav-show').onclick=()=>menu(true);
  $('brand').onclick=()=>go('home');$('shell-settings').onclick=()=>go('settings');
  $('customize').onclick=()=>go('settings');$('sync-all').onclick=sync;
  document.querySelectorAll('[data-icon]').forEach(n=>n.prepend(icon(n.dataset.icon,19)));
  $('native').href=schoolURL();applySkin();void loadSavedBackground();
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change',applyScrim);
  function setPrivacy(value){
    hiddenScores=value;save('assosar-a-privacy',value);
    document.body.dataset.hiddenScores=String(value);$('privacy').replaceChildren(icon(value?'hidden':'eye',19));
    const text=value?'显示成绩':'隐藏成绩';$('privacy').title=text;$('privacy').setAttribute('aria-label',text);
    $('privacy').setAttribute('aria-pressed',String(value));
  }
  setPrivacy(hiddenScores);$('privacy').onclick=()=>{setPrivacy(!hiddenScores);if(['scores','home'].includes(activeView))paint();toast(hiddenScores?'成绩已隐藏':'成绩已显示')};
  function renderNav(){
    nav.replaceChildren();const modules=visibleModules(prefs);
    for(const group of [[home,...modules.filter(m=>m.status!=='external')],modules.filter(m=>m.status==='external')]){
      if(group.length&&group[0]!==home)nav.append(el('p','side-caption','校宝原页'));
      for(const m of group){
        const row=m.status==='external'?link(m.name,schoolURL(m.externalUrl),'nav-item'):btn(m.name,()=>go(m.id),'nav-item');
        row.prepend(icon(m.id));row.dataset.module=m.id;
        if(m.status==='external')row.append(icon('external',13));
        if(m.id===activeView)row.setAttribute('aria-current','page');
        if(m.id==='assignments'){
          const count=bridge?.state().cache?.items.filter(i=>i.learningTaskState===2).length;
          if(count)row.append(el('span','side-count',count));
        }
        nav.append(row);
      }
    }
    $('shell-settings').setAttribute('aria-pressed',String(activeView==='settings'));
    $('native').href=schoolURL(lookup(activeView)?.externalUrl);
  }
  function go(id){
    const m=lookup(id);if(!m)return;
    if(activeView==='assistant'&&id==='assistant'){menu(false);return}
    if(m.status==='external'){window.open(schoolURL(m.externalUrl),'_blank','noopener,noreferrer');return}
    // Direction follows the sidebar order: moving down slides the new view in
    // from below, moving up from above, so the motion matches where the click was.
    const order=[home,...visibleModules(prefs),settings].map(x=>x.id);
    const from=order.indexOf(activeView),to=order.indexOf(id);
    enterDir=from<0||to<0||from===to?0:Math.sign(to-from);
    menu(false);activeView=id;paint();$('canvas').scrollTop=0;$('page-heading').focus({preventScroll:true});
  }
  function playEnter(node,dir){
    if(!node||!dir)return;
    node.style.setProperty('--enter-y',dir>0?'16px':'-16px');
    node.classList.remove('view-enter');
    void node.offsetWidth;
    node.classList.add('view-enter');
    const title=$('page-heading');
    title.classList.remove('heading-enter');
    void title.offsetWidth;
    title.classList.add('heading-enter');
  }
  function context(){
    const {account,cache}=bridge.state(),semester=cache?.semester,items=cache?.items||[],g=generation;
    const live=()=>bridge.state().account===account&&g===generation;
    async function verify(){if(!account||!live())throw Error('需要重新登录。');await bridge.verify();if(!live())throw Error('请刷新页面。')}
    function fetchOnce(k,fn,force){
      if(!live())return Promise.reject(Error('请刷新页面。'));
      if(!force&&loaded.has(k)&&Date.now()-loaded.get(k).at<180000)return loaded.get(k).promise;
      const req={at:Date.now()};
      req.promise=(async()=>{await verify();const rows=await fn();await verify();req.rows=rows;return rows})()
        .catch(e=>{if(loaded.get(k)===req)loaded.delete(k);throw e});
      loaded.set(k,req);return req.promise;
    }
    return {account,semester,items,go,verify,hiddenScores,setHiddenScores:setPrivacy,
      week:(offset=0,force=false)=>fetchOnce('week'+weekStart()+'-'+offset,()=>loadSchedule(offset),force),
      grades:(force=false)=>fetchOnce('scores-'+semester?.id,()=>loadScores(semester?.id),force),
      openTask:id=>{if(!live())return;if(bridge.state().busy)return toast('请等同步或提交完成。');go('assignments');bridge.openTask(id)},
      openReminders:()=>{go('assignments');const node=$('reminder-panel');node.open=true;node.scrollIntoView({block:'center'})},
      openBatch:()=>{go('assignments');const node=$('batch-attachments');node.open=true;node.scrollIntoView({block:'start'})},
      files:library,setFiles:rows=>{if(live())library=rows},
      currentTask:bridge.state().task, original:schoolURL(lookup(activeView)?.externalUrl)
    };
  }
  async function sync(){
    if(!bridge||bridge.state().busy)return;
    if(activeView==='assistant'&&($('content').querySelector('textarea')?.value||$('content').querySelector('input[type=password]')?.value)&&!confirm('同步会清空当前学习助手内容，继续吗？'))return;
    if(!bridge.state().ready){bridge.retryLock();return}
    generation++;loaded.clear();library=[];
    $('sync-all').disabled=true;
    try{await bridge.refresh()}finally{$('sync-all').disabled=false}
  }
  function paint(){
    if(!bridge)return;
    const dir=enterDir;enterDir=0;
    const {account,cache,lockBlocked,busy}=bridge.state();
    if(typeof cleanup==='function')cleanup();cleanup=null;
    renderNav();
    const section=el('div','view-'+activeView);content.replaceChildren(section);
    playEnter(activeView==='assignments'?panel:section,dir);
    const title=lookup(activeView).name;
    $('page-heading').textContent=title;document.title=title+' · Assosar A';
    $('page-date').textContent=activeView==='home'?new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(new Date()):'';
    $('customize').hidden=activeView!=='home';$('sync-all').hidden=['assignments','settings'].includes(activeView);
    content.hidden=activeView==='assignments';panel.hidden=!content.hidden;
    document.body.dataset.view=activeView;
    const a=$('alert-bar');a.hidden=true;
    const status=$('sync-status');
    if(status.dataset.error==='true'&&cache&&panel.hidden){a.hidden=false;a.textContent=status.textContent}
    const ctx=context();
    if(activeView==='settings'){customize(section,ctx,paint);return}
    if(!panel.hidden)return;
    if(!account||!cache){
      const box=el('section','a-block disconnected');
      const wait=busy||(!bridge.state().ready&&!lockBlocked);
      box.append(icon(lockBlocked?'assignments':'schedule',42),el('h2','',wait?'正在同步校宝…':lockBlocked?'另一个工作台正在使用中':'连接校宝'),el('p','muted',status.textContent));
      if(!wait){
        const buttons=el('div','a-flex');buttons.append(btn(lockBlocked?'重新连接':'重试',sync,'primary'),link('打开校宝原页',ctx.original));
        box.append(buttons);
      }
      section.append(box);return;
    }
    $('sync-all').title='同步 · 上次作业同步 '+time(cache.updatedAt);
    if(activeView==='home')cleanup=mountHome(section,ctx,cards,prefs.enabled,prefs.clock);
    else if(activeView==='cloud')cleanup=mountLibrary(section,ctx);
    else if(activeView==='assistant')cleanup=mountAssistant(section,ctx);
    else cleanup=mountAcademic(section,activeView,ctx);
  }

  function search(){
    if(!bridge)return;
    const q=$('query').value.trim().toLowerCase(),ctx=context();
    const list=$('hits');list.replaceChildren();selected=0;results=[];
    const add=(name,section,action,symbol,keywords='')=>{
      if(![name,section,keywords].join(' ').toLowerCase().includes(q))return;
      const row=btn('',()=>{dialog.close();action()},'result',symbol);
      row.append(el('span','cut',name),el('span','muted cut',section));
      const i=results.length;row.onpointermove=()=>select(i,false);
      results.push(row);list.append(row);
    };
    for(const m of [home,...visibleModules(prefs),settings])add(m.name,'功能',()=>go(m.id),m.id,m.en);
    add('通知与免打扰','设置',()=>go('settings'),'settings');
    for(const item of ctx.items)add(item.name||'未命名作业',item.subjectName||'作业',()=>ctx.openTask(item.id),'assignments');
    for(const subject of new Set([...loaded].filter(([k])=>k.startsWith('week')).flatMap(([,v])=>v.rows?.map(c=>c.name)||[])))add(subject,'已加载课程',()=>go('schedule'),'schedule');
    for(const item of library)add(item.name,item.subject,()=>openPreview(item,ctx),'file');
    if(!results.length)list.append(el('p','a-blank','没有匹配项。课程和资料在读取后可搜索。'));
    select(0,false);
  }
  function select(i,scroll=true){
    results[selected]?.classList.remove('selected');
    selected=i;results[selected]?.classList.add('selected');
    if(scroll)results[selected]?.scrollIntoView({block:'nearest'});
  }
  function find(){
    menu(false);$('query').value='';search();dialog.showModal();$('query').focus();
  }
  $('spot-close').onclick=()=>dialog.close();
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  });
  $('find').onclick=$('mobile-find').onclick=find;$('query').oninput=search;
  dialog.addEventListener('close',()=>{$('hits').replaceChildren();results=[];$('query').value=''});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&document.body.classList.contains('show-menu')){e.stopImmediatePropagation();menu(false);return}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')){e.preventDefault();find()}
    if(!dialog.open||!results.length||e.target===$('spot-close'))return;
    if(['ArrowDown','ArrowUp','Enter'].includes(e.key)){
      e.preventDefault();
      if(e.key==='Enter')results[selected].click();
      else select((selected+(e.key==='ArrowUp'?-1:1)+results.length)%results.length);
    }
  },true);
  document.addEventListener('click',e=>{
    const a=e.target.closest('a[data-preview]');
    if(!a||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    e.preventDefault();openPreview({name:a.dataset.preview,url:a.href},context());
  });
  window.addEventListener('message',e=>{
    if(e.origin===SITE&&e.source===window.parent&&window!==window.parent&&e.data?.type==='assosar:view'&&['home','schedule','attendance','scores','cloud'].includes(e.data.view)){
      go(prefs.enabled[e.data.view]===false?'home':e.data.view);
    }
  });
  function update(){
    const {account,cache}=bridge.state();
    if(account!==owner){
      owner=account;generation++;loaded.clear();library=[];
      for(const d of document.querySelectorAll('dialog[open]'))d.close();
    }
    if(cache||!account)globalThis.chrome?.runtime?.sendMessage?.({type:'reminders:badge',account:account||null,count:cache?.items?.filter(t=>t.learningTaskState===2).length||0})?.catch(()=>{});
    paint();
  }
  let leftAt = 0;
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)leftAt=Date.now();
    else if(leftAt&&Date.now()-leftAt>30000&&bridge?.state().account&&!bridge.state().busy){
      leftAt=0;
      void bridge.verify().catch(()=>toast('未能核对当前登录。请重新同步。'));
    }
  });
  return {bind(api){bridge=api;paint()},update,openModule:go,
    clear(id){clearAcademic(id);clearLibrary(id)}};
}
