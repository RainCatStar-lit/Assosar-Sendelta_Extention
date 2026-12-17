import {SITE, getAssignment, request} from './school.mjs';
import {safeDownloadFilename} from './attachments.mjs';
import {$,el,btn,icon,check,link,option,read,save,toast,titleRow} from './ui.mjs';

const storage=account=>'assosar-library-v1:'+account;
export function clearLibrary(account){localStorage.removeItem(storage(account))}
function lists(account){
  const {stars=[],recent=[]}=read(storage(account),{});
  return {stars:Array.isArray(stars)?stars:[],recent:Array.isArray(recent)?recent:[]};
}
export function safeLink(url){
  if(typeof url!=='string'||!/^https:\/\/|^\/(?!\/)/i.test(url)||/[\\\x00-\x1f]/.test(url))return '';
  try{const u=new URL(url,SITE);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}
}
function type(name){return /\.pdf$/i.test(name)?'PDF':/\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(name)?'图片':/\.(docx?|pptx?|xlsx?|txt|pages)$/i.test(name)?'文档':'其他'}
export async function openPreview(file,ctx){
  const href=safeLink(file.url);if(!href)return toast('校宝未提供可用链接，请打开原页。');
  try{await ctx.verify()}catch{return toast('请先核对校宝登录状态。')}
  if(file.key){
    const data=lists(ctx.account);data.recent=[file.key,...data.recent.filter(id=>id!==file.key)].slice(0,40);save(storage(ctx.account),data)
  }
  const d=$('preview');if(d.open)d.close();
  const top=titleRow(file.name,btn('关闭',()=>d.close(),'','close'));
  const direct=link('在新标签中打开或下载 ↗',href);
  const body=el('div','file-body');d.replaceChildren(top,direct,body);d.showModal();
  const controller=new AbortController();let blob='';
  d.onclose=()=>{controller.abort();if(blob)URL.revokeObjectURL(blob);d.replaceChildren()};
  const message=txt=>body.replaceChildren(el('p','a-blank',txt));
  if(type(file.name)==='图片'){
    const img=el('img');img.referrerPolicy='no-referrer';img.alt=file.name;
    img.onerror=()=>message('图片暂时不可用，请在新标签中打开。');img.src=href;body.append(img);
  }else if(type(file.name)==='PDF'){
    message('正在打开 PDF…');
    try{
      const r=await fetch(href,{credentials:new URL(href).origin===SITE?'include':'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
      if(!r.ok||Number(r.headers.get('content-length'))>40*1048576)throw Error();
      const bytes=await r.blob();
      if(bytes.size>40*1048576||await bytes.slice(0,5).text()!=='%PDF-')throw Error();
      if(controller.signal.aborted)return;
      const pdf=el('iframe');pdf.title='PDF 预览';blob=URL.createObjectURL(bytes.slice(0,bytes.size,'application/pdf'));pdf.src=blob;body.replaceChildren(pdf);
    }catch{message('浏览器未能嵌入这份 PDF。可用上方链接打开原文件。')}
  }else message('请在新标签中打开或下载此文件。');
}
const text=value=>typeof value==='string'?value.trim():'';
function idOf(v){return typeof v==='string'&&/^[\w-]{1,128}$/.test(v)||Number.isSafeInteger(v)?String(v):''}
export function normalizeFile(row,source,folder=false){
  const r=row?.file||row?.fileInfo||row;
  const name=text(r?.name)||text(r?.fileName)||text(r?.folderName);
  const id=idOf(r?.fileId??r?.folderId??r?.id);
  if(!name||!id)return null;
  const url=safeLink(r.url||r.fileUrl||r.downloadUrl);
  return {name,subject:text(r.subjectName)||source,source,key:source+'-'+id,id,url,folder};
}
async function query(path,body,query){
  return request('/v2/clouddisk/'+path,{body:JSON.stringify(body),headers:{'Content-Type':'application/json'},query});
}
async function pages(path,base,queryParams,ctx,alive,source,folder=false){
  const out=[],seen=new Set();
  for(let i=1;i<=20;i++){
    if(!alive())throw Error();
    const r=await query(path,{...base,page:{pageIndex:i,pageSize:50}},queryParams);
    await ctx.verify();
    if(!Array.isArray(r?.list)||!Number.isInteger(Number(r.totalCount)))throw Error();
    for(const entry of r.list){
      const item=normalizeFile(entry,source,folder);
      if(!item||seen.has(item.key))throw Error();
      seen.add(item.key);out.push(item);
    }
    if(out.length===Number(r.totalCount))return out;
    if(!r.list.length)break;
  }
  throw Error();
}
export function mountLibrary(root,ctx){
  let files=ctx.files,live=true,ticket=0,history=[],busy=false;
  const selected=new Set();
  const controls=el('div','a-block'),actions=el('div','a-flex'),filters=el('div','a-flex'),q=el('input'),scope=el('select'),kind=el('select'),subject=el('select');
  const status=el('p','muted'),box=el('section','a-block'),list=el('div','files-list');
  q.type='search';q.placeholder='搜索文件名或作业';q.setAttribute('aria-label','搜索文件');
  for(const [node,label,values] of [[scope,'范围',['所有资料','已收藏','最近打开','作业附件','老师分享','个人云盘']],[kind,'文件类型',['所有类型','PDF','图片','文档','其他']],[subject,'科目',['所有科目']]]){
    node.setAttribute('aria-label',label);for(const v of values)node.append(option(v,v));
  }
  function refreshSubjects(){
    subject.length=1;
    for(const sub of [...new Set(files.map(f=>f.subject))].sort())subject.append(option(sub,sub));
  }
  function control(text,fn){return btn(text,()=>{if(!busy)fn()})}
  const stop=btn('停止读取',()=>{ticket++;setBusy(false);status.textContent='已停止，本次读取结果未保存。'});
  const up=control('上一级',()=>load('个人云盘',history.slice(0,-1)));
  const start=control('读取作业附件',()=>load('作业附件'));
  start.className='primary';stop.hidden=true;
  actions.append(start,control('读取老师分享',()=>load('老师分享')),control('浏览个人云盘',()=>load('个人云盘')),up,stop,link('校宝资料库 ↗',ctx.original));
  filters.append(q,scope,subject,kind);controls.append(actions,filters,status);
  status.setAttribute('role','status');status.textContent='按需读取。文件链接只在本页保留，收藏与最近记录在重新读取后匹配。';
  const dl=btn('下载所选',async()=>{
    if(busy||!selected.size)return;
    const batch=filtered().filter(f=>selected.has(f.key));let n=0;setBusy(true);stop.hidden=true;
    try{
      for(const f of batch){
        if(!live)break;
        await ctx.verify();if(!live)break;
        await chrome.downloads.download({url:f.url,filename:['Assosar',safeDownloadFilename(f.subject).slice(0,60),safeDownloadFilename(f.name)].join('/'),conflictAction:'uniquify',saveAs:false});
        n++;selected.delete(f.key);
      }
      status.textContent='已将 '+n+' 个文件交给浏览器，请在下载记录检查进度。';
    }catch{status.textContent='已安排 '+n+' 个文件，其他下载已停止，请检查登录或下载权限。'}finally{setBusy(false);paint()}
  },'','download');
  const head=titleRow('资料',dl);
  box.append(head,list);root.append(controls,box);
  function setBusy(v){
    busy=v;stop.hidden=!v;dl.disabled=v||!selected.size;
    for(const b of actions.querySelectorAll('button'))if(b!==stop)b.disabled=v;
  }
  async function load(source,path=[]){
    const task=++ticket,active=()=>live&&task===ticket;
    let rows=[],failures=0;setBusy(true);status.textContent='正在读取…';
    try{
      await ctx.verify();
      if(source==='作业附件'){
        const tasks=ctx.items.filter(x=>x.learningTaskState!==1);
        for(const [i,t] of tasks.entries()){
          if(!active())return;
          status.textContent='正在查找作业附件  '+(i+1)+' / '+tasks.length;
          let detail;
          try{detail=await getAssignment(t.id)}catch(e){if(e.code==='auth')throw e;failures++;continue}
          if(!active())return;
          await ctx.verify();
          detail.attachments.filter(f=>f.kind==='任务附件').forEach((a,j)=>rows.push({...a,key:'task:'+t.id+':'+j,task:t.name,subject:t.subjectName||'未分科',source}));
        }
      }else if(source==='老师分享'){
        rows=await pages('StudentShare/SharedToMePagedList',{stuInfoId:ctx.account,formats:[],sortModel:null},undefined,ctx,active,source);
      }else{
        let folder=path.at(-1);
        if(!folder){
          const rootFolder=await query('Folder/StudentFolder',{}, {studentId:ctx.account});
          folder=normalizeFile(rootFolder,source,true);
          if(!folder)throw Error();
          await ctx.verify();path=[folder];
        }
        const folders=await pages('Folder/Page',{createAtOrder:null,labelIds:[]},{parentId:folder.id},ctx,active,source,true);
        const docs=await pages('File/Page',{createAtOrder:null,sizeOrder:null,formats:[]},{folderId:folder.id},ctx,active,source);
        rows=folders.concat(docs);history=path;
      }
      if(!active())return;
      await ctx.verify();if(!active())return;
      files=files.filter(f=>f.source!==source).concat(rows);ctx.setFiles(files);
      q.value='';scope.value=source;kind.selectedIndex=0;refreshSubjects();selected.clear();
      status.textContent=(path.length?path.map(p=>p.name).join(' / ')+' · ':'')+'读到 '+rows.length+' 项'+(failures?'，有 '+failures+' 份作业读取失败。':'。')+(source!=='作业附件'?'云盘兼容性待实测，如有遗漏请查看校宝原页。':'');
    }catch{if(active())status.textContent='未能确认 '+source+' 的内容。请检查登录或打开校宝资料库，已有列表未更新。'}
    finally{if(active()){setBusy(false);paint()}}
  }
  function filtered(){
    const {stars,recent}=lists(ctx.account);
    const output=files.filter(f=>(!scope.selectedIndex||scope.value===f.source||scope.selectedIndex===1&&stars.includes(f.key)||scope.selectedIndex===2&&recent.includes(f.key))
      &&(!kind.selectedIndex||type(f.name)===kind.value)&&(!subject.selectedIndex||subject.value===f.subject)
      &&[f.name,f.subject,f.task].join(' ').toLowerCase().includes(q.value.trim().toLowerCase()));
    return scope.selectedIndex===2?output.sort((a,b)=>recent.indexOf(a.key)-recent.indexOf(b.key)):output.sort((a,b)=>Number(!!b.folder)-Number(!!a.folder)||a.subject.localeCompare(b.subject,'zh'));
  }
  function paint(){
    const visible=filtered(),data=lists(ctx.account);
    up.hidden=history.length<2;list.replaceChildren();head.firstChild.textContent='资料 · '+visible.length;
    dl.textContent=selected.size?'下载所选 ('+selected.size+')':'下载所选';dl.disabled=busy||!selected.size;
    if(!visible.length)list.append(el('p','a-blank',files.length?'未匹配到文件。':'选择上方来源，开始整理学习资料。'));
    for(const f of visible){
      const row=el('div','file-row'),pick=check('',selected.has(f.key),v=>{if(v)selected.add(f.key);else selected.delete(f.key);paint()});
      pick.firstChild.disabled=!f.url||!!f.folder||busy;pick.firstChild.setAttribute('aria-label','选择 '+f.name);
      const title=btn('',async()=>{if(f.folder)await load('个人云盘',[...history,f]);else await openPreview(f,ctx)},'file-title',f.folder?'cloud':'file');
      const desc=el('span','a-stack');desc.append(el('strong','cut',f.name),el('span','muted cut',[f.subject,f.task,f.folder?'文件夹':f.url?type(f.name):'请从校宝打开'].filter(Boolean).join(' · ')));
      title.append(desc);title.disabled=busy||(!f.url&&!f.folder);
      const star=btn('',()=>{const state=lists(ctx.account);state.stars=state.stars.includes(f.key)?state.stars.filter(k=>k!==f.key):state.stars.concat(f.key);save(storage(ctx.account),state);selected.clear();paint()},'round','star');
      star.setAttribute('aria-pressed',String(data.stars.includes(f.key)));star.setAttribute('aria-label','收藏 '+f.name);star.hidden=!!f.folder;
      row.append(pick,title,star);list.append(row);
    }
  }
  for(const input of [q,scope,subject,kind])input.oninput=()=>{selected.clear();paint()};
  refreshSubjects();paint();return ()=>{live=false;ticket++};
}
