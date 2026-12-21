import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { layout,widgets,formatClock } from '../extension/dashboard.mjs';
import { schoolURL,day } from '../extension/ui.mjs';
import { safeLink,normalizeFile } from '../extension/library.mjs';
import { EXTENSION_FILES } from '../scripts/build-beta.mjs';
import { MODULES, BUILTIN_WALLPAPERS } from '../extension/features.mjs';
import { SITE } from '../extension/school.mjs';

test('All native portal links keep route hashes, paths and opt out of takeover',()=>{
 for(const m of MODULES.filter(m=>m.externalUrl)){
   const before=new URL(m.externalUrl),after=new URL(schoolURL(m.externalUrl));
   assert.equal(before.pathname,after.pathname);
   if(before.origin===SITE){
    assert.equal(after.search,'');
    const hashQuery=after.hash.includes('?')?after.hash.slice(after.hash.indexOf('?')+1):after.hash.replace(/^#/,'');
    assert.equal(new URLSearchParams(hashQuery).get('assosarNative'),'1');
   }else assert.equal(after.href,before.href);
 }
});
test('Home layout cannot lose the final widget or import non-registered widgets',()=>{
 const cfg=layout({order:['tasks','constructor','tasks',{}],off:Object.keys(widgets)});
 assert.equal(cfg.order[0],'tasks');assert.equal(cfg.off.includes('tasks'),false);
 assert.equal(cfg.order.length,Object.keys(widgets).length);
});
test('Local dates use UTC+8',()=>assert.equal(day(Date.parse('2026-12-15T16:00:00Z')),'2026-12-16'));
test('Home clock uses UTC+8 and honors the seconds format',()=>{
  const at=Date.parse('2026-12-15T16:05:09Z');
  assert.equal(formatClock('hm',at),'00:05');
  assert.equal(formatClock('hms',at),'00:05:09');
  assert.equal(formatClock('unknown',0),'08:00');
});
test('Library accepts only valid https URLs or a single rooted path',()=>{
 for(const bad of ['javascript:void(0)','blob:abc','https://test:pwd@test.invalid','//example.invalid','/\\bad','http://site.invalid','data:text/plain,hi',undefined])assert.equal(safeLink(bad),'');
 assert.equal(safeLink('/handout.pdf'),SITE+'/handout.pdf');
 assert.equal(normalizeFile({fileName:'Paper',fileId:42,fileUrl:'/p.pdf'},'分享').url,SITE+'/p.pdf');
 assert.equal(normalizeFile({},'分享'),null);
});
test('Every runtime import, UI resource and manifest icon is on the release allowlist',async()=>{
 const names=new Set(EXTENSION_FILES);
 for(const name of names){
  if(!/\.(html|css|mjs|js)$/.test(name))continue;
  const content=await readFile(new URL('../extension/'+name,import.meta.url),'utf8');
  for(const m of content.matchAll(/(?:from ['"]\.\/|(?:href|src)=["']|url\(['"]|getURL\(['"])([\w.-]+\.(?:mjs|css|svg|png|html))['"]/g))assert.ok(names.has(m[1]),name+': '+m[1]);
 }
 const manifest=JSON.parse(await readFile(new URL('../extension/manifest.json',import.meta.url)));
 for(const icon of Object.values(manifest.icons))assert.ok(names.has(icon));
 assert.deepEqual(manifest.host_permissions,[SITE+'/*']);
  assert.deepEqual(manifest.optional_host_permissions,['https://api.deepseek.com/*']);
});

test('Every built-in wallpaper is present and bundled on the release allowlist',async()=>{
 const names=new Set(EXTENSION_FILES);
 for(const item of BUILTIN_WALLPAPERS){
   for(const file of [item.file,item.thumb]){
     assert.ok(names.has(file),file);
     assert.ok((await stat(new URL('../extension/'+file,import.meta.url))).size>0,file);
   }
 }
});
