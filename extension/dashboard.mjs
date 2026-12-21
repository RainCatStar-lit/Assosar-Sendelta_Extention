import {el,btn,icon,day,time,due,weekStart,titleRow} from './ui.mjs';
import {readMarks,relativeDue,groupByDate} from './assignment.mjs';

export const widgets={next:'当前与下一节课',agenda:'今天的安排',tasks:'待交作业',load:'本周作业',results:'最新成绩'};
export function layout(input={}) {
  const order=[...new Set([...(Array.isArray(input?.order)?input.order:[]),...Object.keys(widgets)])].filter(k=>Object.hasOwn(widgets,k));
  const off=order.filter(k=>input?.off?.includes?.(k));
  if(off.length===order.length)off.shift();
  return {order,off};
}
const D=86400000;
export function formatClock(format='hm', now=Date.now()) {
  return new Date(now + 28800000).toISOString().slice(11, format === 'hms' ? 19 : 16);
}
function action(label,go){
  const a=btn(label,go,'a-more');a.append(icon('right',13));return a;
}
function blank(text){return el('p','a-blank',text)}
export function mountHome(root,ctx,config,enabled,clock) {
  const grid=el('div','home-grid'),slots={},marks=readMarks(ctx.account);
  const clockPrefs={show:clock?.show!==false,format:clock?.format==='hms'?'hms':'hm'};
  const pending=ctx.items.filter(t=>t.learningTaskState===2);
  const ordered=groupByDate(pending,marks.pinned,Date.now()).flatMap(g=>g.items);
  const now=Date.now();
  const go=ctx.go;
  const moduleFor={next:'schedule',agenda:'schedule',tasks:'assignments',load:'assignments',results:'scores'};
  for(const id of config.order) {
    if(config.off.includes(id)||!enabled[moduleFor[id]])continue;
    const node=el('section','a-block a-'+id);slots[id]=node;
    node.setAttribute('aria-label',widgets[id]);grid.append(node);
  }
  if(!grid.childElementCount)grid.append(blank('在设置里打开课表、作业或成绩，首页就能显示这些内容。'));
  root.append(grid);
  const {next,agenda,tasks,load,results}=slots;
  if(next&&clockPrefs.show){next.classList.add('has-clock');if(clockPrefs.format==='hms')next.classList.add('is-seconds')}
  if(tasks){
    const title=titleRow('待交作业',action('全部',()=>go('assignments')));
    title.firstChild.append(el('span','a-count',pending.length));tasks.append(title);
    if(!pending.length)tasks.append(blank('已同步的列表中没有待交作业。'));
    for(const task of ordered.slice(0,5)){
      const t=due(task), row=btn('',()=>ctx.openTask(task.id),'a-task');
      const dot=el('span','a-dot');
      if(marks.done.has(task.id))dot.append(icon('tick',12));
      const info=el('span','a-stack');
      const meta=[task.subjectName,marks.pinned.has(task.id)?'置顶':'',marks.done.has(task.id)?'个人完成 · 尚未提交':''].filter(Boolean);
      info.append(el('strong','cut',task.name||'未命名作业'),el('span','muted cut',meta.join(' · ')));
      const when=el('span','a-deadline');
      if(Number.isFinite(t)){
        const prefix=day(t)===day()?'今天':day(t)===day(now+D)?'明天':day(t).slice(5).replace('-','/');
        when.dataset.due=t;when.append(el('span','',prefix+' '+time(t)),el('small','',relativeDue(t,now)));
        if(t-now<D)when.classList.add(t<now?'expired':'urgent');
      }else when.textContent='未设期限';
      row.append(dot,info,when);tasks.append(row);
    }
  }
  if(load){
    const start=weekStart(), bars=Array.from({length:7},(_,i)=>ctx.items.filter(t=>due(t)>=start+i*D&&due(t)<start+(i+1)*D&&[2,3,4,5].includes(t.learningTaskState)));
    const total=bars.flat().length,submitted=bars.flat().filter(t=>t.learningTaskState!==2).length;
    const chart=el('div','a-chart'),max=Math.max(1,...bars.map(b=>b.length));
    load.append(titleRow('本周作业',el('span','muted','已交 '+submitted+' / '+total)),chart);
    bars.forEach((items,i)=>{
      const col=el('div','a-col'+(day(start+i*D)===day()?' is-today':''));
      const bar=el('div','a-bar'),done=el('i');
      const count=items.filter(t=>t.learningTaskState!==2).length;
      const label='周'+'一二三四五六日'[i];
      col.title=label+' · '+items.length+' 项到期，已交 '+count+' 项';
      bar.style.height=(items.length/max*Math.min(154,70+pending.length*18)+4)+'px';done.style.height=(items.length?count/items.length*100:0)+'%';bar.append(done);
      col.append(el('span','',items.length),bar,el('span','',label.slice(1)));chart.append(col);
    });
    const key=el('div','a-legend');key.append(el('span','','已提交'),el('span','','待提交'));load.append(key);
  }
  let clockNode=null;
  function paintClock(node){
    const text=formatClock(clockPrefs.format);
    node.textContent=text;node.setAttribute('aria-label','当前时间 '+text);
  }
  function paintSchedule(rows,error=false){
    const stamp=Date.now(),classes=rows.filter(c=>!c.allDay&&c.end>stamp);
    const today=rows.filter(c=>c.start<Date.parse(day()+'T00:00:00+08:00')+D&&c.end>Date.parse(day()+'T00:00:00+08:00'));
    if(next) {
      const course=classes[0],live=course?.start<=stamp;
      const kind=course?(live?'正在上课':'下一节课'):'课表';
      const more=action('周课表',()=>go('schedule'));
      const label=el('div','a-kicker',kind);label.prepend(icon('schedule',17));
      next.replaceChildren(label,more,el('h2','',course?.name||(error?'课表暂时无法读取':'本周余下时间没有排课')));
      if(course) {
        const when=el('div','a-when');
        when.append(icon('clock',16),el('span','',(day(course.start)===day()?'':day(course.start).slice(5)+'  ')+time(course.start)+' – '+time(course.end)));
        if(course.place)when.append(icon('pin',16),el('span','',course.place));
        const min=Math.ceil(((live?course.end:course.start)-stamp)/60000);
        const countdown=el('span','a-countdown',(min>=60?Math.floor(min/60)+' 小时 ':'')+min%60+' 分钟后'+(live?'下课':'上课'));
        next.append(when,countdown);
      } else if(error)next.append(btn('重新加载',fetchWeek,'a-countdown'));
      if(clockPrefs.show){
        clockNode=el('div','a-clock');clockNode.setAttribute('role','timer');
        paintClock(clockNode);next.append(clockNode);
      }
    }
    if(agenda){
      agenda.replaceChildren(titleRow('今天的安排',action('课表',()=>go('schedule'))));
      if(!today.length)agenda.append(blank(error?'无法加载，请到课表重试。':'今天没有安排。'));
      const list=el('div','a-agenda-list');agenda.append(list);
      let first;
      today.forEach(c=>{
        const live=c.start<=stamp&&c.end>stamp;
        const line=btn('',()=>go('schedule'),'a-line'+(live?' live':c.end<=stamp?' past':''));
        line.append(el('span','',c.allDay?'全天':time(c.start)),el('strong','cut',c.name),el('span','cut',live?'进行中':c.place));
        if(!first&&c.end>stamp)first=line;list.append(line);
      });
      if(first&&list.scrollHeight>list.clientHeight)list.scrollTop=Math.max(0,first.offsetTop-first.offsetHeight);
    }
  }
  let history=null;
  async function fetchWeek(){
    try {
      const r=await ctx.week();if(!root.isConnected)return;
      history=r;paintSchedule(r);
    } catch {if(root.isConnected)paintSchedule([],true)}
  }
  if(next||agenda){
    if(next)next.append(el('h2','','正在读取课表…'));
    if(agenda)agenda.append(titleRow('今天的安排'),blank('正在同步…'));
    void fetchWeek();
  }
  if(results){
    results.append(titleRow('最新成绩',action('全部',()=>go('scores'))));
    if(ctx.hiddenScores)results.append(blank('成绩已隐藏。'));
    else {
      const loading=blank('正在同步…');results.append(loading);
      ctx.grades().then(rows=>{
        if(!root.isConnected)return;
        if(!rows.length){loading.textContent='当前学期还没有成绩。';return}
        loading.remove();
        const box=el('div','a-scores');
        for(const score of [...rows].sort((a,b)=>b.updated.localeCompare(a.updated)).slice(0,4)){
          const cell=btn('',()=>go('scores'),'a-score');
          cell.append(el('span','cut',score.name));
          const mark=el('strong','',score.score??(score.level||'—'));
          if(score.total&&score.score!=null)mark.append(el('small','muted',' / '+score.total));
          cell.append(mark,el('span','muted',score.updated?score.updated.slice(5)+' 更新':''));box.append(cell);
        }
        results.append(box);
      }).catch(()=>loading.textContent='暂时无法获取成绩，点击「全部」重试。');
    }
  }
  const timer=setInterval(()=>{
    if(!root.isConnected)return;
    if(history)paintSchedule(history);
    for(const stamp of root.querySelectorAll('[data-due]')){
      const t=Number(stamp.dataset.due),left=t-Date.now();
      stamp.lastChild.textContent=relativeDue(t,Date.now());
      stamp.classList.toggle('expired',left<0);stamp.classList.toggle('urgent',left>=0&&left<D);
    }
  },60000);
  let clockTimer=0;
  function scheduleClock(){
    const local=Date.now()+28800000;
    const wait=clockPrefs.format==='hms'?1000-local%1000:60000-local%60000;
    clockTimer=setTimeout(()=>{
      if(!root.isConnected)return;
      if(clockNode?.isConnected)paintClock(clockNode);
      scheduleClock();
    },Math.max(50,wait));
  }
  if(next&&clockPrefs.show)scheduleClock();
  return ()=>{clearInterval(timer);clearTimeout(clockTimer)};
}
