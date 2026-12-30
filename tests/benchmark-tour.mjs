// Run with --fast for a repeatable sweep over the same views. This advances
// simulation time only. All elapsed frame intervals below are real timestamps.
import {chromium} from 'playwright-core';
import {mkdir,writeFile} from 'node:fs/promises';
import {openViewer} from './viewer.mjs';
import {lastStop} from '../src/core/cosmic-zoom.mjs';
import assert from 'node:assert/strict';
const arg=(key,fallback)=>process.argv.find(a=>a.startsWith('--'+key+'='))?.split('=')[1]??fallback;
const fast=process.argv.includes('--fast'),local=process.argv.includes('--local'),oort=process.argv.includes('--oort');
const direct=process.argv.includes('--direct');
const arms=direct||process.argv.includes('--arms'),passage=process.argv.includes('--stars');
// Combine --stars and --arms to measure the handoff in one continuous run.
const virgo=process.argv.includes('--virgo');
const universe=process.argv.includes('--universe');
const web=process.argv.includes('--web'),basin=process.argv.includes('--laniakea');
const start=passage?'oort':oort?'kuiper':arms?'orion':local?'local':virgo?'group':basin?'virgo':web?'laniakea':universe?'web':null;
const width=Number(arg('width',1280)),height=Math.round(width*9/16);
const tag=arg('tag','run').replace(/[^\w-]/g,'');
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:Number(arg('dpr',1))});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))});
  await p.addInitScript(({fast,direct})=>{
    const request=window.requestAnimationFrame.bind(window),gl=WebGL2RenderingContext.prototype;
    let tick=-1,stamp=0,began=0,row;
    const frames=window.framesSeen=[],long=window.longFrames=[];
    new PerformanceObserver(list=>{for(const e of list.getEntries())if(began)long.push([Math.round(e.startTime-began),Math.round(e.duration)])}).observe({type:'longtask'});
    for(const k of ['bufferData','linkProgram','texStorage2D','drawElementsInstanced','drawArrays','drawElements']){
      const op=gl[k];
      gl[k]=function(...a){
        if(row){
          if(k==='bufferData')row.bytes+=a[1]?.byteLength||0;
          else if(k==='linkProgram')row.programs++;
          else if(k==='texStorage2D'&&a[3]>=256)row.images.push([a[3],a[4]]);
          else if(k.startsWith('draw')){
            row.draws++;
            if(k==='drawElementsInstanced'){
              row.instances+=a[4];
              if(a[1]===28*17*6||a[1]===92*59*6)row.rocks+=a[4];
              if(a[1]===6&&a[4]<=6144)row.foreground+=a[4];
            }
            if(k==='drawArrays')row.points+=a[2];
          }
        }
        return op.apply(this,a);
      };
    }
    window.requestAnimationFrame=fn=>request(t=>{
      if(t!==tick){
        tick=t;
        if(direct&&!window.capture&&document.querySelector('#loading.done'))window.capture=true;
        stamp=fast&&window.capture?stamp+115:t;
        if(window.capture){
          const start=performance.now();
          began||=start;
          if(row){
            row.dt=+(start-row.start).toFixed(2);
            row.raf=+(t-row.tick).toFixed(2);
          }
          frames.push(row={start,tick:t,ms:Math.round(start-began),work:0,draws:0,instances:0,rocks:0,foreground:0,points:0,bytes:0,programs:0,images:[]});
        }
      }
      if(!row)return fn(stamp);
      const t0=performance.now();fn(stamp);
      row.work+=+(performance.now()-t0).toFixed(2);
      const rail=document.querySelector('#tripStops');
      row.level=+(parseFloat(rail.style.getPropertyValue('--step'))*(rail.childElementCount-1)/100).toFixed(4);
      row.w=document.querySelector('#sky').width;
    });
  },{fast,direct});
  // Direct playback includes the first frame on the real short link. No
  // initial home page, waiting on a static disc or synthetic pause/resume.
  await openViewer(p,{timeout:70000,search:direct?'?explore=orion':undefined});
  await p.waitForSelector('#loading.done',{state:'attached',timeout:60000});
  const renderer=await p.evaluate(()=>{
    const gl=document.querySelector('#sky').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
    return ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
  });
  console.log('Tour',renderer,width,height,fast?'fast sweep':'normal speed');
  if(direct){
    await p.waitForSelector('#tripPlay[aria-label="暂停镜头"]');
  }else if(start){
    await p.goto(new URL('?view='+start,p.url()).href);
    await p.waitForSelector('#loading.done',{state:'attached',timeout:60000});
    await p.waitForTimeout(750);
  }else{
    await p.keyboard.press('Digit3');await p.waitForTimeout(1700);
  }
  if(!direct)await p.evaluate(()=>{window.capture=true});
  if(!start)await p.keyboard.press('z');
  await p.waitForSelector('body.cosmic #tripControls');
  if(!direct)await p.evaluate(({fast,local})=>{
    const play=document.querySelector('#tripPlay');
    if(!local)play.click();
    if(fast){document.querySelector('#tripPace').click();document.querySelector('#tripPace').click()}
    play.click();
  },{fast,local:!!start});
  const end=direct?6:arms?7:passage?5:oort?4:local||virgo?9:basin||web?11:lastStop;
  await p.waitForFunction(end=>window.framesSeen.at(-1)?.level>=end,end,{timeout:300000});
  // A missing atlas makes a deceptively fast sweep. Reject that run.
  const glError=await p.evaluate(()=>document.querySelector('#sky').getContext('webgl2').getError());
  assert.equal(glError,0,'WebGL error during playback');
  const {rows,long}=await p.evaluate(()=>({rows:framesSeen.filter(f=>f.dt!=null&&f.draws>0),long:longFrames}));
  await mkdir('test-output',{recursive:true});
  await writeFile('test-output/tour-'+tag+'.json',JSON.stringify({width,height,fast,start,direct,renderer,rows,long,errors}));
  const stat=(a,k,q)=>a.map(f=>f[k]).sort((a,b)=>a-b)[Math.floor((a.length-1)*q)];
  const elapsed=rows.reduce((t,f)=>t+f.dt,0);
  console.log('Rendered frames',rows.length,'mean fps',(1000*rows.length/elapsed).toFixed(2),
    'p99 ms',stat(rows,'dt',.99),'over 50 ms',rows.filter(f=>f.dt>50).length);
  for(let j=0;j<end;j++){
    const a=rows.filter(f=>f.level>=j&&f.level<j+1);
    if(!a.length)continue;
    console.log('Leg',j,'n',a.length,'frame ms p50/95/max',...[.5,.95,1].map(q=>stat(a,'dt',q)),'JS p95/max',stat(a,'work',.95),stat(a,'work',1),'buffers',stat(a,'bytes',1),'instances',stat(a,'instances',1));
  }
  console.log('Biggest gaps',rows.slice().sort((a,b)=>b.dt-a.dt).slice(0,10).map(f=>
    [f.level,f.dt,f.work,f.programs,f.bytes,f.images.length]),'long tasks',long.slice(0,12));
  if(oort){
    const passage=rows.filter(f=>f.level>2.3&&f.level<2.9&&f.rocks);
    assert.ok(passage.length>0,'Missing resolved ice');
    console.log('Resolved ice',passage.length,'frames, peak instances',stat(passage,'rocks',1));
    assert.ok(rows.some(f=>f.points>=36400&&f.level>2.9&&f.level<3.1),'Missing cloud');
  }
  if(!start||passage)assert.ok(rows.some(f=>f.instances>=96000),'Missing Galactic tracers');
  if(arms||!start){
    const resolved=rows.filter(f=>f.level>5.1&&f.level<5.6);
    assert.ok(resolved.length&&resolved.every(f=>f.points>=245760),'Missing spiral stars');
  }
  if((arms&&!direct)||!start){
    const merged=rows.filter(f=>f.level>6.7&&f.level<7);
    assert.ok(merged.length&&merged.every(f=>f.points<96000&&f.instances<96000),'Still drawing individual stars over the distant disc');
  }
  if(arms||!start){
    const leg=rows.filter(f=>f.level>=5&&f.level<6);
    const changes=leg.filter((f,i)=>!i||leg[i-1].w!==f.w);
    console.log('Orion to disc: frame gaps >22/33/50 ms',...[22,33,50].map(limit=>leg.filter(f=>f.dt>limit).length),
      'rAF >25 ms',leg.filter(f=>f.raf>25).length,'buffer [ms,width]',changes.map(f=>[f.ms-leg[0].ms,f.w]));
  }
  if(local)assert.ok(rows.some(f=>f.points>=39600&&f.draws>=4),'Missing nearby galaxies');
  if(end>=9&&!web&&!universe)assert.ok(rows.some(f=>f.level>8.7&&f.level<9.08&&f.instances>=17000),'Missing Virgo field');
  if(end>=11&&!universe){
    const leg=rows.filter(f=>f.level>=9.95&&f.level<=11);
    assert.ok(leg.length&&leg.every(f=>f.instances>90000),'Missing web data');
    console.log('Web drawing buffer widths',Array.from(new Set(leg.map(f=>f.w))));
  }
  if(end===lastStop){
    assert.ok(rows.some(f=>f.level>11.4&&f.level<11.6&&f.instances>20000),'Missing distant web');
    assert.ok(rows.some(f=>f.level>11.94&&f.instances<1000),'Web should fade before the horizon');
    assert.ok(await p.isVisible('#tripTitle small'));
    assert.equal(await p.innerText('#tripTitle strong'),'可观测宇宙');
  }
  if(passage){
    for(const level of [4.43,4.56,4.7,4.8]){
      const sector=rows.filter(f=>Math.abs(f.level-level)<.03);
      assert.ok(sector.some(f=>f.foreground>0),'Foreground stars missing at '+level);
    }
    console.log('Peak foreground batch',stat(rows,'foreground',1));
    assert.ok(stat(rows,'foreground',1)<6144,'Foreground pool saturated');
  }
  if(!start){
    assert.ok(rows.some(f=>f.points>100000),'Missing stellar layers');
    assert.ok(rows.some(f=>f.images.some(([w,h])=>w===2048&&h===2048)),'Missing Galactic atlas');
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
