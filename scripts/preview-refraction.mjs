// Standalone, local comparison using the shipped CSS and both control modules.
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const source = resolve(process.argv[2] || 'extension');
const out = resolve('evidence/edition');
const read = name => readFile(join(source,name),'utf8');
const icon = (d,w=18) => '<svg width="'+w+'" height="'+w+'" viewBox="0 0 24 24" stroke-width="1.8" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>';
const lines = Array.from({length:72},(_,i)=>{
  const x=i*14-144, tilt=140*Math.sin(i/12);
  const color=i%8===0?'#fff7ed':i<27?'#b8dbff':i<47?'#90efff':'#ffd6b2';
  return '<path d="M'+x+' 0 C'+(x+tilt+210)+' 210 '+(x+tilt-105)+' 385 '+(x+230)+' 660" stroke="'+color+'" stroke-opacity="'+(i%8===0?.84:.25+i%4*.08)+'" stroke-width="'+(i%8===0?2:1)+'"/>';
}).join('');
const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">
<title>Assosar A · 实时折射对比</title>
<style>
${await read('controls.css')}
*{box-sizing:border-box}
body{color-scheme:dark;--ink:#f7fbff;--muted:#e6edf8;--blue:#b6d5ff;font:14px/1.5 system-ui,"Microsoft YaHei UI",sans-serif;margin:0;color:var(--ink);background:#0c1020;display:grid;min-height:100svh;place-items:center}
main{padding:0 24px;width:min(100%,838px)}
header,footer,.modes,.row,.logo{display:flex;align-items:center}
header,footer{justify-content:space-between;gap:14px;flex-wrap:wrap}
header{margin:24px 0 21px}.logo{font-weight:640;font-size:20px;gap:10px;letter-spacing:-.6px}
.logo svg{width:31px;height:31px}
.modes{border:1px solid #ffffff20;background:#ffffff08;border-radius:50px;padding:3px}
button,input{font:inherit;color:inherit;background:transparent;cursor:pointer;border:0}
.modes button{padding:6px 19px;border-radius:50px;color:#bdcce0;font-size:13px}
.modes button[aria-pressed=true]{background:#ffffff24;box-shadow:inset 0 1px #ffffff55,0 2px 4px #0309204f;color:white}
#stage{position:relative;isolation:isolate;overflow:hidden;display:grid;place-items:center;height:clamp(260px,55vh,422px);border-radius:28px;outline:1px solid #ffffff26;outline-offset:-1px;cursor:grab;touch-action:none;user-select:none}
#stage:active{cursor:grabbing}
#paper{position:absolute;inset:-50%;height:200%;width:200%;z-index:-1;background:radial-gradient(ellipse at 61% 62%,#bf7089,transparent 18%),radial-gradient(ellipse at 46% 38%,#1373a9 0,transparent 26%),radial-gradient(ellipse at 35% 46%,#314cb6,transparent 30%),linear-gradient(172deg,#122453 28%,#171f46 50%,#54539c 80%)}
#paper>svg{width:100%;height:100%;display:block}
#stage.grid #paper{background:repeating-linear-gradient(128deg,#92d6ffae 0 1.6px,transparent 2px 16px),linear-gradient(120deg,#113475,#012963 40%,#2f4687 62%,#6f4995)}
#stage.grid #paper>svg{display:none}
.row{width:min(77%,428px);gap:12px;cursor:default;zoom:1.34}
.field{min-width:0;flex:1;position:relative}
.field>svg{position:absolute;left:15px;top:50%;transform:translateY(-50%);pointer-events:none;z-index:1}
input#sample{display:block;width:100%;padding:0 13px 0 42px;cursor:text;user-select:text}
#sample,.round{height:44px;font-size:14px;text-shadow:0 1px 4px #061236b8}
#sample::placeholder{color:#fbfdff}
.round{padding:0;width:44px;display:grid;place-items:center;flex:none;filter:drop-shadow(0 1px 2px #0c153339)}
footer{color:#b8c8de;margin:19px 0 24px;font-size:13px}
#status{color:#94bcff;font-weight:520}
@media(max-width:650px){main{padding:0 14px}.row{zoom:1;width:90%;gap:6px}.modes button{padding:6px 12px}.logo{font-size:17px}#stage{border-radius:20px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style>
<body><main>
<header><div class="logo">${await read('mark.svg')}Assosar A</div>
<div class="modes" role="group" aria-label="边缘折射"><button id="off" aria-pressed="false">无折射</button><button id="on" aria-pressed="true">实时折射</button></div></header>
<section id="stage" aria-label="折射对比，拖动或用方向键移动背景" tabindex="0">
<div id="paper"><svg viewBox="0 0 960 660" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true"><g transform="matrix(1 0 -.63 1 208 0)">${lines}</g></svg></div>
<div class="row"><div class="field">${icon('M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6')}<input id="sample" type="search" placeholder="搜索" aria-label="试输入文字观察清晰度" autocomplete="off" spellcheck="false"></div>
<button class="round" id="grid" aria-label="切换直线和曲线" title="切换直线和曲线" aria-pressed="false">${icon('M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z')}</button>
<button class="round" id="reset" aria-label="复位" title="复位">${icon('M3 11a9 9 0 1 1 1.7 6.3M3 4v7h7')}</button>
</div></section>
<footer><span>拖动背景，观察线条穿过玻璃边缘时的变化。</span><span id="status" role="status"></span></footer>
</main>
<script type="module">
${await read('controls.mjs')}
${await read('refraction.mjs')}
mountControls();mountRefraction();
const byId=id=>document.getElementById(id), stage=byId('stage');
let dx=0,dy=0,drag,enabled=true;
function mode(on) {
  enabled=on;
  document.body.toggleAttribute('data-no-refraction',!on);
  byId('on').setAttribute('aria-pressed',String(on));
  byId('off').setAttribute('aria-pressed',String(!on));
  byId('status').textContent=!document.body.hasAttribute('data-refraction')?'当前浏览器或系统设置已停用折射':on?'折射已开启':'折射已关闭';
}
new MutationObserver(()=>mode(enabled)).observe(document.body,{attributes:true,attributeFilter:['data-refraction']});
mode(true);
byId('on').onclick=()=>mode(true);byId('off').onclick=()=>mode(false);
function move(x,y) {
  const w=stage.clientWidth*.48,h=stage.clientHeight*.48;
  dx=Math.min(w,Math.max(-w,x));dy=Math.min(h,Math.max(-h,y));
  byId('paper').style.transform='translate('+dx+'px,'+dy+'px)';
}
function grid(on){
  stage.classList.toggle('grid',on);
  byId('grid').setAttribute('aria-pressed',String(on));
}
byId('grid').onclick=()=>grid(!stage.classList.contains('grid'));
byId('reset').onclick=()=>{move(0,0);grid(false);byId('sample').value='';mode(true)};
stage.onpointerdown=e=>{
  if(e.target.closest('button,input'))return;
  drag=[e.clientX-dx,e.clientY-dy];stage.setPointerCapture(e.pointerId);
};
stage.onpointermove=e=>{if(drag)move(e.clientX-drag[0],e.clientY-drag[1])};
stage.onlostpointercapture=()=>drag=null;
stage.onkeydown=e=>{
  if(e.target!==stage||!e.key.startsWith('Arrow'))return;
  e.preventDefault();move(dx+(e.key==='ArrowLeft'?-5:e.key==='ArrowRight'?5:0),dy+(e.key==='ArrowUp'?-5:e.key==='ArrowDown'?5:0));
};
window.onresize=()=>move(dx,dy);
</script></body></html>`;
await mkdir(out,{recursive:true});
await writeFile(join(out,'refraction.html'),page);
