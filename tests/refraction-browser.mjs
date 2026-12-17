// Local Edge only. Measure displacement of the wallpaper, independent of the glass tint and border.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_ROOT || 'playwright');
const root = resolve(process.argv[2] || fileURLToPath(new URL('../extension/', import.meta.url)));
const source = file => readFile(resolve(root, file), 'utf8');
const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH, headless:true,
  args:['--disable-background-networking', '--disable-component-update', '--no-first-run', '--host-resolver-rules=MAP * ~NOTFOUND'] });
const errors = [], readings = [];
try {
  const page = await browser.newPage({ offline:true, serviceWorkers:'block', colorScheme:'dark',
    viewport:{width:1250,height:420}, deviceScaleFactor:1 });
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', route => { errors.push(route.request().resourceType()); return route.abort(); });
  await page.setContent(`<!doctype html><meta charset="utf-8">
    <body class="has-bg" style="--bg-scrim-color:transparent">
      <aside id="sidebar"><button id="find" aria-label="搜索"></button></aside>
      <div id="canvas"><div id="sheet"><header id="topbar">
        <div class="head-title"></div><div class="top-actions"></div>
      </header></div></div>
    </body>`);
  for (const file of ['workspace.css','controls.css']) await page.addStyleTag({content:await source(file)});
  await page.evaluate(async code => {
    const mod = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(code));
    await mod.mountRefraction();
  }, await source('refraction.mjs'));

  async function measure(selector, axis) {
    const el = page.locator(selector);
    await page.evaluate(() => document.body.removeAttribute('data-no-refraction'));
    await page.waitForFunction(sel => getComputedStyle(document.querySelector(sel)).backdropFilter.includes('url('),
      selector, {timeout:4000});
    const {x,y,width,height} = await el.boundingBox();
    const vertical = axis === 'y';
    const length = Math.round(vertical ? height : width);
    const start = Math.round(vertical ? y : x);
    const clip = vertical ? {x:Math.round(x + width/2)-3, y:start, width:6, height:length}
                          : {x:start, y:Math.round(y + height/2)-3, width:length, height:6};
    const lines = [5, Math.round(length/2), length-5];

    // A pair of 2px edge lines and one central reference. Subtract a blank
    // exposure of the same control so fixed glints cannot fake a shift.
    async function scan(off, stripes) {
      await page.evaluate(({off,stripes,vertical,start,lines}) => {
        document.body.toggleAttribute('data-no-refraction',off);
        const stops = stripes ? lines.map(p => 'black '+(start+p-1)+'px,white 0 '+(start+p+1)+'px,black 0,').join('') : '';
        document.body.style.setProperty('--bg-image','linear-gradient('+(vertical?'180':'90')+'deg,black 0,'+stops+'black)');
        return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      }, {off,stripes,vertical,start,lines});
      const png = await page.screenshot({clip});
      return page.evaluate(async ({data,vertical,length}) => {
        const img = new Image();
        img.src = 'data:image/png;base64,'+data;
        await img.decode();
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.drawImage(img,0,0);
        const pixels = ctx.getImageData(0,0,img.width,img.height).data;
        return Array.from({length}, (_,i) => {
          let value = 0;
          for (let j=0;j<6;j++) {
            const p = 4*(vertical ? i*6+j : j*length+i);
            value += pixels[p] + pixels[p+1] + pixels[p+2];
          }
          return value / 18;
        });
      }, {data:png.toString('base64'),vertical,length});
    }
    async function profile(off) {
      const blank = await scan(off,false);
      assert.equal(await el.evaluate(node => getComputedStyle(node).backdropFilter.includes('url(')), !off);
      return (await scan(off,true)).map((p,i) => Math.max(p-blank[i],0));
    }
    const lens = await profile(false), flat = await profile(true);
    const centroid = (data,p) => {
      let weighted=0, weight=0;
      for (let i=Math.max(0,p-6);i<Math.min(length,p+6);i++) {
        weighted += (i+.5)*data[i];
        weight += data[i];
      }
      assert.ok(weight>40, 'missing reference line near '+p);
      return weighted/weight;
    };
    const shifts = lines.map(p => +(centroid(lens,p)-centroid(flat,p)).toFixed(2));
    const middle = lines[1];
    const center = lens.slice(middle-4,middle+4);
    const drift = +Math.max(...center.map((v,i) => Math.abs(v-flat[middle-4+i]))).toFixed(2);
    const label = selector+' '+width+'x'+height+' '+axis;
    readings.push({label, shifts, drift});
    const [a,b,c] = shifts;
    assert.ok(a<-.75 && c>.75, label+' opposing edge shifts '+shifts);
    assert.ok(Math.abs(b)<.25 && drift<10 && Math.max(...center)>40, label+' center focus '+b+' drift '+drift);
  }

  await measure('#find','y'); // Straight upper and lower rims.
  await page.locator('.top-actions').evaluate(box => {
    box.innerHTML = '<button id="privacy" class="round" aria-label="隐藏成绩"></button>';
  });
  await measure('#privacy','x'); // A dynamically inserted circle.
  await page.emulateMedia({ reducedMotion:'reduce' });
  await page.locator('#find').evaluate(node => { node.style.width='138px'; node.style.height='52px'; });
  await measure('#find','x'); // New size, rounded ends, static refraction.
  // A normal 30% frosted card must not mask the fine detail at the search rim.
  await page.evaluate(()=>{
    const pane=document.createElement('section');
    pane.id='shell-view-assignments';
    pane.innerHTML='<div class="card list-card"><input id="search" style="width:242px;height:40px" type="search"></div>';
    document.querySelector('#sheet').append(pane);
  });
  await measure('#search','y');
  // Check sharing across duplicate controls, and reclamation on view changes.
  const filters = () => page.locator('filter[id^=assosar-lens-]').count();
  const original = await filters();
  for(let i=0;i<5;i++){
    await page.evaluate(()=>{
      const root=document.createElement('div');
      root.className='view-settings';
      root.innerHTML='<button style="width:88px;height:34px">确认</button>'.repeat(12);
      document.querySelector('#sheet').append(root);
    });
    await page.waitForFunction(()=>document.querySelectorAll('.view-settings button[data-optics]').length===12);
    assert.equal(await filters(),original+1,'equal controls share a map');
    await page.locator('.view-settings').evaluate(node=>node.remove());
    assert.equal(await filters(),original,'detached controls release their filters');
  }
  await page.emulateMedia({forcedColors:'active'});
  await page.waitForFunction(()=>!document.body.hasAttribute('data-refraction'));
  assert.equal(await filters(),0);
  await page.emulateMedia({forcedColors:'none'});
  await page.waitForFunction(()=>document.querySelector('#find[data-optics]'));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,browser:browser.version(),readings}));
} finally {
  await browser.close();
}
