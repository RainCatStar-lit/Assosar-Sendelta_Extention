// Installed unpacked MV3 in a clean temporary profile. All HTTP is mocked; block external DNS as a second boundary.
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {mkdir, writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_ROOT||'playwright');
const dir=resolve(process.argv[2]||'extension'),out=resolve('evidence/edition');
await mkdir(out,{recursive:true});
const ctx=await chromium.launchPersistentContext('',{executablePath:process.env.CHROMIUM_PATH,headless:true,
 viewport:{width:1430,height:941},deviceScaleFactor:1,timezoneId:'Asia/Shanghai',locale:'zh-CN',
 args:['--disable-background-networking','--no-first-run','--disable-component-update','--host-resolver-rules=MAP * ~NOTFOUND','--disable-extensions-except='+dir,'--load-extension='+dir]});
const errors=[],unknown=[],requests=[];
const page=ctx.pages()[0]||await ctx.newPage();
page.setDefaultTimeout(5500);
page.on('pageerror',e=>{console.log('page error',e);errors.push(e.message)});
page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,240))});
let account=12;
const portal='https://sendeltastudent.schoolis.cn';
const names=['AP English Language','AP Calculus BC','AP Physics C','摄影选修','EPQ 研究课','AP Chemistry'];
const schedule=names.map((name,i)=>({name,id:i+1,beginTime:'2026-12-16 '+['08:10','09:15','10:20','13:30','14:30','15:30'][i],endTime:'2026-12-16 '+['08:55','10:00','11:05','14:15','15:15','16:15'][i],teacherList:[{name:'示例教师'}],playgroundName:['A201','B305','A302','艺术楼','图书馆','C201'][i]}));
for(const [i,room] of ['B305','A302','A201','A302'].entries())for(const n of [14,15,17,18]){
 const k=(i+n)%6;
 schedule.push({...schedule[i],id:n*10+i,name:names[k],playgroundName:room,beginTime:schedule[i].beginTime.replace('-16','-'+n),endTime:schedule[i].endTime.replace('-16','-'+n)});
}
const titles=['实验报告 · 匀变速直线运动','Reading Journal — Chapter 6','EPQ 研究日志与文献综述','微积分练习 · 积分应用','测试记录','化学实验分析','力学单元测验','阅读作业','每周练习','物理实验'];
const tasks=titles.map((name,i)=>({name,id:100+i,subjectName:names[[2,0,4,1,3,5,2,0,1,2][i]],endTime:'2026-12-'+[16,16,17,18,14,15,16,15,17,19][i]+' '+['18:00','22:30','21:00','23:59'][i%4],learningTaskState:i<4?2:4}));
const fileURL=portal+'/mock.png';
const mockData={
 GetSchoolSemesters:[{id:20,isNow:true,name:'2026 秋季学期',startDate:'2026-09-01',endDate:'2027-02-01'}],
 GetList:{totalCount:tasks.length,list:tasks},
 ListScheduleByParent:schedule,GetStuSemesterDynamicScore:{studentSemesterDynamicScoreBasicDtos:names.map((subjectName,i)=>({subjectName,subjectId:i+1,subjectScore:[94,97,96,92,88,92][i],subjectTotalScore:100,updateDate:'2026-12-'+(16-i)}))},
 GetSubjectAttendanceStatistic:names.map((subjectName,i)=>({subjectName,subjectId:i+1,normalCount:33,absentCount:0,lateCount:i%2,earlyLeaveCount:0})),GetAttendanceStatistic:{includeLateInAttendance:true,includeEarlyInAttendance:false},
 GetSubjectAttendanceDetail:{list:[],totalCount:0},
 SharedToMePagedList:{totalCount:1,list:[{fileId:'f1',name:'复习提纲.pdf',url:portal+'/sample.pdf'}]},
 StudentFolder:{id:133,name:'云盘'},Page:{totalCount:0,list:[]}
};
await ctx.route(/^https?:/,async route=>{
 const request=route.request(),url=new URL(request.url()),method=url.pathname.split('/').at(-1);
 requests.push(method);
 if(url.origin===portal) {
    if(method==='Home')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>模拟校宝</title><body><h1>原版页面</h1></body>'});
    if(method==='mock.png')return route.fulfill({path:join(dir,'icon-128.png'),contentType:'image/png'});
    let data=mockData[method];
    if(method==='GetCurrentStudentInfo')data={studentInfoId:account};
    if(method==='GetDetail'){
      const task=tasks.find(t=>t.id===Number(url.searchParams.get('learningTaskId')));
      data={...task,learningTaskName:task.name,content:'请分析实验数据，绘制速度和时间关系图，并附上误差分析。',learningTaskDocuments:[{name:task.name+'.png',url:fileURL}],comment:task.learningTaskState===4?'分析完整。':'',score:95};
    }
    if(data!==undefined)return route.fulfill({json:{state:0,data},headers:{'Cache-Control':'no-store'}});
 }
 unknown.push(url.origin+url.pathname);await route.abort();
});
const shot=async(name)=>{
  await page.mouse.move(2,2);await page.waitForTimeout(350);
  const dims=await page.evaluate(()=>{const c=document.getElementById('canvas');return [c.scrollWidth,c.clientWidth]});
  if(dims[0]>dims[1]+1)throw Error(name+' overflow '+dims.join(' '));
  await page.screenshot({path:join(out,name+'.png')});
};
try{
 const worker=ctx.serviceWorkers().find(w=>w.url().endsWith('launcher.js'))||await ctx.waitForEvent('serviceworker',{timeout:5000});
 const base=worker.url().replace(/launcher.js$/,'');
 console.log('Installed',await worker.evaluate(()=>chrome.runtime.getManifest().name));
 await page.clock.setFixedTime(new Date('2026-12-16T10:08:00+08:00'));
 await page.goto(base+'workspace.html');
 const click=id=>page.locator('[data-module='+id+']').click();
 await page.waitForSelector('.a-score');await page.waitForSelector('.a-next .a-when');await shot('home');
 assert.equal(await page.locator('.a-task').count(),4);
 await page.locator('#privacy').click();assert.equal(await page.locator('.a-score').count(),0);
 await page.locator('#privacy').click();
 await page.locator('#toast').waitFor({state:'hidden'});
 await page.emulateMedia({colorScheme:'dark'});await shot('dark');await page.emulateMedia({colorScheme:'light'});
 await page.locator('.a-task').first().click();await page.waitForSelector('#attachments a');await shot('assignment');
 await page.keyboard.press('Control+k');await page.fill('#query','文献综述');await page.keyboard.press('Enter');
 await page.waitForFunction(()=>document.getElementById('detail-title').textContent.includes('文献综述'));
 await click('schedule');await page.waitForSelector('.ac-chip');await shot('schedule');
 await click('scores');await page.waitForSelector('.ac-score-row');await shot('scores');
 await click('attendance');await page.waitForSelector('.ac-panel');await shot('attendance');
 await click('cloud');await page.getByText('读取作业附件').click();
 await page.waitForSelector('.file-row');assert.equal(await page.locator('.file-row').count(),tasks.length);
 await page.locator('.file-row .round').first().click();
 await page.locator('.file-title').first().click();await page.waitForSelector('#preview img');await page.keyboard.press('Escape');
 await page.getByText('读取老师分享').click();await page.waitForSelector('.file-row:has-text("复习提纲")');await shot('library');
 await page.getByText('浏览个人云盘').click();await page.getByText('读到 0 项',{exact:false}).waitFor();
 await click('assistant');await page.waitForSelector('.view-assistant textarea');await shot('assistant');
 await page.locator('#shell-settings').click();await page.waitForSelector('.notice-options input');await shot('settings');
 // Pick a synthetic local wallpaper through the real settings file input.
 await page.emulateMedia({colorScheme:'dark'});
 await page.setViewportSize({width:1830,height:963});
 const fixture=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=1830;c.height=963;
    const g=c.getContext('2d'),sky=g.createLinearGradient(300,0,650,960);
    ['#131933','#222858','#3a4666','#7a5670','#172947'].forEach((v,i)=>sky.addColorStop([0,.47,.7,.85,1][i],v));
    g.fillStyle=sky;g.fillRect(0,0,c.width,c.height);
    let seed=20261216;
    const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
    for(let i=0;i<540;i++){
      const r=.3+rand();g.fillStyle='rgba(200,223,255,'+(rand()*.62)+')';
      g.fillRect(rand()*1830,rand()*590,r,r);
    }
    for(let j=0;j<3;j++)for(let x=0;x<c.width;){
      const w=22+rand()*65,top=600+j*85+rand()*210;
      g.fillStyle=['#232942','#1c2037','#0d1328'][j];g.fillRect(x,top,w,963-top);
      for(let y=top+9;y<963;y+=11)for(let xx=x+5;xx<x+w-5;xx+=9){
        if(rand()<.68)continue;
        g.fillStyle=rand()>.45?'#ffce8877':'#becfff5a';g.fillRect(xx,y,3+rand()*3,2+rand());
      }
      x+=w+rand()*4;
    }
    return c.toDataURL().split(',')[1];
 });
 await page.locator('.view-settings input[type=file]').first().setInputFiles({name:'example.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')});
 await page.waitForSelector('body.has-bg');await page.locator('#toast').waitFor({state:'hidden'});
 assert.equal(await page.locator('.bg-preset').count(),0);
  const flat=page.getByLabel('扁平化按钮');
  await flat.check();
  await page.waitForSelector('body.has-bg[data-flat]');
  assert.equal(await page.locator('#find').evaluate(el=>getComputedStyle(el).backdropFilter),'none');
  await page.locator('#find').click();
  await page.locator('#spotlight').waitFor();
  assert.equal(await page.locator('#spotlight').evaluate(el=>getComputedStyle(el).backdropFilter),'none');
  await page.locator('#spot-close').click();
  await page.locator('#spotlight').waitFor({state:'hidden'});
  await page.reload();
  await page.waitForSelector('body.has-bg[data-flat]');
  await page.locator('#shell-settings').click();
  assert.ok(await flat.isChecked());
  await flat.uncheck();
  await page.waitForSelector('body.has-bg:not([data-flat])');
  const opacity=page.getByRole('slider',{name:'卡片不透明度'});
 assert.equal(await opacity.inputValue(),'30');
 const wall=page.getByRole('slider',{name:'背景遮罩'});
 await wall.press('Home');await wall.press('ArrowRight');await wall.press('ArrowRight');
 await page.evaluate(()=>document.getElementById('canvas').scrollTop=10000);
 await shot('glass');
 await opacity.press('Home');await wall.press('Home');
 await page.reload();await page.waitForSelector('body.has-bg[data-clear-cards]');await page.waitForSelector('.a-score');
 await page.locator('#shell-settings').click();await page.waitForSelector('.notice-options input');
 assert.equal(await opacity.inputValue(),'0');assert.equal(await wall.inputValue(),'0');
 for(const selector of ['#sidebar','#sheet','.view-settings .a-block']){
    const css=await page.locator(selector).first().evaluate(e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.backdropFilter]});
    assert.deepEqual(css,['rgba(0, 0, 0, 0)','none']);
 }
 await page.waitForSelector('#sheet[data-ink=light][data-wall-ink=light]');
 await shot('glass-controls');
 const hasOptics=async selector=>{
   const bound=await page.locator(selector).first().evaluate(el=>{
     const key=el.style.getPropertyValue('--rim-filter').match(/#([\w-]+)/)?.[1];
     const id=key && document.getElementById(key);
     return Boolean(id?.querySelector('feDisplacementMap') && getComputedStyle(el).backdropFilter.includes(key));
   });
   assert.ok(bound,'active backdrop displacement on '+selector);
 };
 await hasOptics('#find');await hasOptics('.sort-row button');await hasOptics('#privacy');
 await page.click('#find');await page.fill('#query','AP');
 await page.waitForSelector('#hits .result.selected');
 await page.keyboard.press('ArrowDown');assert.ok(await page.locator('#hits .result').nth(1).evaluate(e=>e.classList.contains('selected')));
 await shot('glass-search');await hasOptics('#spotlight');
 await page.click('#spot-close');await page.waitForSelector('#spotlight',{state:'hidden'});
 await page.evaluate(()=>document.getElementById('canvas').scrollTop=10000);await shot('glass-clear');
 await click('assignments');await page.locator('.task-row').first().click();
 await page.waitForSelector('#attachments a');await shot('glass-assignment');await hasOptics('#search');await hasOptics('#task-pin');
 await page.locator('#shell-settings').click();
 const bright=await page.evaluate(()=>{
   const c=document.createElement('canvas');c.width=1400;c.height=800;
   const g=c.getContext('2d'),sky=g.createLinearGradient(250,0,460,800);
   ['#a6cefa','#cde6ff','#f9e8e1','#fff2db'].forEach((v,i)=>sky.addColorStop(i/3,v));
   g.fillStyle=sky;g.fillRect(0,0,c.width,c.height);
   for(let i=0;i<4;i++){
     g.beginPath();g.moveTo(0,580+i*55);
     g.bezierCurveTo(390,340+i*113,840,945-i*33,1400,430+i*110);
     g.lineTo(1400,800);g.lineTo(0,800);g.fillStyle=['#d8def4','#bfccea','#b7c5df','#a4bedc'][i];g.fill();
   }
   return c.toDataURL().split(',')[1];
 });
 await page.locator('.view-settings input[type=file]').first().setInputFiles({name:'bright.png',mimeType:'image/png',buffer:Buffer.from(bright,'base64')});
 await page.waitForSelector('#sidebar[data-ink=dark]');await page.waitForSelector('#sheet[data-ink=dark]');
 await page.locator('#toast').waitFor({state:'hidden'});
 await shot('glass-light');
 await page.keyboard.press('Control+k');
 assert.equal(await page.locator('#spotlight').evaluate(e=>getComputedStyle(e).colorScheme),'light');
 await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'spot-close');
 await page.keyboard.press('Enter');await page.waitForSelector('#spotlight',{state:'hidden'});
 assert.equal(await page.locator('#page-heading').innerText(),'设置');
 await opacity.press('End');
 await page.waitForSelector('#sheet[data-ink=light][data-wall-ink=dark]');
 const bg=await page.locator('.view-settings .a-block').first().evaluate(e=>getComputedStyle(e).backgroundColor);
 assert.ok(/32,? 34,? 41|0\.12549 0\.13333/.test(bg),bg);
 await page.getByRole('button',{name:'移除',exact:true}).click();
 await page.waitForSelector('#sheet:not([data-ink]):not([data-wall-ink])');
 await page.waitForSelector('body:not(.has-bg)');assert.equal(await opacity.isVisible(),false);
 await page.emulateMedia({colorScheme:'light'});await page.setViewportSize({width:1430,height:941});
 await page.locator('.sort-row').first().locator('input').click();await click('home');assert.equal(await page.locator('.a-next').count(),0);
 await page.locator('#shell-settings').click();await page.getByRole('button',{name:'恢复默认布局',exact:true}).click();await click('home');
 await page.setViewportSize({width:390,height:844});await shot('phone');
 await page.click('#mobile-find');await page.fill('#query','AP');
 await page.waitForSelector('#hits .result');await shot('phone-search');
 assert.ok(await page.locator('#spotlight').evaluate(e=>e.clientWidth>=e.scrollWidth));
 await page.click('#spot-close');
 for(const id of ['assignments','schedule','attendance','scores','cloud','assistant']){
   await page.click('#nav-show');await click(id);await shot('phone-'+id);
 }
 await page.click('#nav-show');await click('home');
 account=99;await page.click('#sync-all');await page.waitForSelector('.a-score');
 await page.click('#nav-show');await click('cloud');assert.equal(await page.locator('.file-row').count(),0);
 await page.close();
 const host=await ctx.newPage();host.setDefaultTimeout(5000);
 await host.goto(portal+'/Home#!/schedule');
 const hostFrame=host.frameLocator('iframe');
 await host.waitForEvent('framenavigated',{predicate:f=>f.url().includes('#takeover'),timeout:2500}).catch(()=>{});
 const f=host.frames().find(f=>f.url().includes('#takeover'));
 assert.ok(f,'injected frame');
 await f.waitForSelector('.ac-root');
 assert.equal(await f.locator('#page-heading').innerText(),'课表');
 await f.locator('#panel-close').click();
 await host.waitForFunction(()=>!document.body.inert);
  const native=await ctx.newPage();
  await native.goto(portal+'/Home#!/schedule?assosarNative=1');
 await native.waitForFunction(()=>sessionStorage.getItem('assosarNative')==='1');
  assert.equal(await native.evaluate(()=>document.body.inert),false);
  assert.equal(native.frames().some(f=>f.url().includes('#takeover')),false);
 assert.deepEqual(errors,[]);assert.deepEqual(unknown,[]);
 console.log('Installed extension checks passed. Intercepted requests:',requests.length);
 await writeFile(join(out,'edition.json'),JSON.stringify({realUnpackedExtension:true,syntheticData:true,requests:requests.length,errors,unknown},null,2));
} catch(err){if(!page.isClosed()){console.log((await page.locator('body').innerText()).slice(0,700));await page.screenshot({path:join(out,'failure.png')})}console.log({errors,unknown,last:requests.slice(-6)});throw err}
finally{await ctx.close()}
