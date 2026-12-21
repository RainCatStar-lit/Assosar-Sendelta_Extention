import { SITE,deadlineTime } from './school.mjs';
export const $ = id=>document.getElementById(id);
export function el(tag,cls='',value) {
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(value!=null)n.textContent=String(value);
  return n;
}
const paths={
 home:'M3 10 12 3 21 10V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
 assignments:'M4 6l1.5 1.5L8.5 4M12 6h9M4 13l1.5 1.5 3-3.5M12 13h9M4 20l1.5 1.5 3-3.5M12 20h9',
 schedule:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4M7.5 14h1m3 0h1m3 0h1m-9 3.5h1m3 0h1',
 scores:'M4 20v-6q0-1 1-1h1q1 0 1 1v6H4Zm7 0V9q0-1 1-1h1q1 0 1 1v11h-3Zm7 0V4q0-1 1-1h1q1 0 1 1v16Z',
 attendance:'M20.5 10A9 9 0 1 1 15 3.5M8 11.5l4 4L21 5',
 cloud:'M2.5 7V6Q2.5 4 5 4H10l2.5 3H19Q21.5 7 21.5 9V18q0 2-2.5 2H5q-2.5 0-2.5-2ZM3 10h18',
 assistant:'M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Zm8-2v6m-3-3h6',
 exam:'M7 5H5q-2 0-2 2v12q0 2 2 2h14q2 0 2-2V7q0-2-2-2h-2M8 3h8v4H8ZM8 12h8M8 16h5',
 assessment:'M12 3a9 9 0 1 0 9 9h-9ZM16 2v6h6q-1-5-6-6Z',
 questionnaire:'M5 4h14q2 0 2 2v11q0 2-2 2H9l-6 3V6q0-2 2-2ZM8 9h8m-8 5h5',
 settings:'M9 4 10 2h4l1 2 2 1 2-.4 2 3.5-1.5 2V14l1.5 2-2 3.4-2-.4-2 1-1 2h-4l-1-2-2-1-2 .4L3 16l1.5-2v-4L3 8l2-3.4 2 .4ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
 menu:'M3 6h18M3 12h18M3 18h18',
 back:'M20 12H4m7-7-7 7 7 7',
 external:'M14 4h6v6m0-6L10 14m9 0v4q0 2-2 2H6q-2 0-2-2V7q0-2 2-2h4',
 eye:'M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
 hidden:'M3 3l18 18M6 7l-4 5q6 9 14 6M10 5q7-1 12 7l-3 4',
 refresh:'M20 9a8.5 8.5 0 1 0 .1 6M20 3v6h-6',
 sliders:'M3 7h5m5 0h8M3 17h10m5 0h3M13 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
 right:'m9 5 7 7-7 7',close:'M6 6l12 12M18 6 6 18',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2',
 pin:'M19 10q0 5-7 12-7-7-7-12a7 7 0 1 1 14 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
 tick:'m5 12 5 5L20 6', star:'M12 2 15 9l7 .5-5 5 1 7-6-3-6 3 1-7-5-5L9 9Z',
 file:'M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6M9 17h5',
 download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4'
};
export function icon(id,size=20) {
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:size,height:size,fill:'none',stroke:'currentColor','stroke-width':1.75,'stroke-linejoin':'round','stroke-linecap':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
  p.setAttribute('d',paths[id]||paths.file);svg.append(p);return svg;
}
export function btn(text,fn,cls='',symbol) {
  const b=el('button',cls,text); b.type='button';
  if(symbol)b.prepend(icon(symbol,18));
  if(fn)b.addEventListener('click',fn);return b;
}
export function schoolURL(url=SITE+'/Home#!/task/list'){
  const u=new URL(url);
  if(u.origin===SITE){
    if(u.hash.startsWith('#!')){
      const at=u.hash.indexOf('?');
      const route=at>=0?u.hash.slice(0,at):u.hash;
      const params=new URLSearchParams(at>=0?u.hash.slice(at+1):'');
      params.set('assosarNative','1');
      u.hash=route+'?'+params.toString();
    }else{
      const params=new URLSearchParams(u.hash.replace(/^#/,''));
      params.set('assosarNative','1');
      u.hash=params.toString();
    }
  }
  return u.href;
}
export function link(label,href,cls='link') {
  const a=el('a',cls,label);a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;
}
export function toast(msg) {
  const n=$('toast');n.textContent=msg;n.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>n.hidden=true,3500);
}
export function day(t=Date.now()){return new Date(t+28800000).toISOString().slice(0,10)}
export const time=t=>new Date(t+28800000).toISOString().slice(11,16);
export const due=t=>deadlineTime(t.endTime);
export const weekStart=()=>Date.parse(day()+'T00:00:00+08:00')-((new Date(Date.now()+28800000).getUTCDay()+6)%7)*86400000;
export function read(key,fallback){ try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback} }
export function save(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{toast('本机存储已满，未保存修改。')}}
export function download(name,blob) {
  const a=el('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
export function option(label,value){const o=el('option','',label);o.value=value;return o}
export function titleRow(title,sub){const r=el('div','block-title');r.append(el('h2','',title));if(sub)r.append(sub);return r}
export function check(label,checked,onChange){
  const l=el('label','check');const b=el('input');b.type='checkbox';b.checked=checked;b.onchange=()=>onChange(b.checked);l.append(b,document.createTextNode(label));return l;
}
