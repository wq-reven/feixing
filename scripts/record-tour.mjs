#!/usr/bin/env node
import {spawn} from 'node:child_process';
import {mkdir,stat} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';

const stageMap=new Map([
  ['earth',0],['solar',1],['kuiper',2],['oort',3],['nearby',4],['orion',5],
  ['galaxy',6],['local',7],['group',8],['virgo',9],['laniakea',10],['web',11],['universe',12]
]);

function parseArgs(argv){
  const opts={
    width:3840,height:2160,fps:60,dpr:null,
    from:0,to:12,cosmos:true,pace:1,ui:'cinema',
    format:'jpeg',quality:97,codec:'libx264',crf:16,preset:'fast',bitrate:'50M',
    holdStart:.5,holdEnd:2.5,maxSeconds:0,live:false,at:'',
    out:'output/cosmic-tour-4k-60fps.mp4'
  };
  for(let i=0;i<argv.length;i++){
    const a=argv[i],next=()=>argv[++i];
    if(a==='--width')opts.width=+next();
    else if(a==='--height')opts.height=+next();
    else if(a==='--fps')opts.fps=+next();
    else if(a==='--dpr')opts.dpr=+next();
    else if(a==='--from'){const v=next();opts.from=stageMap.has(v)?stageMap.get(v):+v}
    else if(a==='--to'){const v=next();opts.to=stageMap.has(v)?stageMap.get(v):+v}
    else if(a==='--cosmos')opts.cosmos=true;
    else if(a==='--no-cosmos')opts.cosmos=false;
    else if(a==='--pace')opts.pace=+next();
    else if(a==='--ui')opts.ui=next();
    else if(a==='--format')opts.format=next();
    else if(a==='--quality')opts.quality=+next();
    else if(a==='--codec')opts.codec=next();
    else if(a==='--crf')opts.crf=+next();
    else if(a==='--preset')opts.preset=next();
    else if(a==='--bitrate')opts.bitrate=next();
    else if(a==='--hold-start')opts.holdStart=+next();
    else if(a==='--hold-end')opts.holdEnd=+next();
    else if(a==='--seconds')opts.maxSeconds=+next();
    else if(a==='--live')opts.live=true;
    else if(a==='--at')opts.at=next();
    else if(a==='--out'||a==='-o')opts.out=next();
    else if(a==='--help'||a==='-h'){
      console.log(`Usage: node scripts/record-tour.mjs [options]
  --width <px>       Output pixel width (default: 3840)
  --height <px>      Output pixel height (default: 2160)
  --fps <n>          Frame rate (default: 60)
  --dpr <n>          Device pixel ratio (default: 2 for >=2560px, else 1)
  --from <stop>      Start stop index 0..12 or name (earth..universe, default: 0)
  --to <stop>        End stop index 0..12 or name (default: 12)
  --pace <0.5|1|2>   Tour playback pace (default: 1)
  --ui <mode>        cinema | minimal | none | full (default: cinema)
  --format <fmt>     jpeg | png capture pipe (default: jpeg, quality 97)
  --quality <1..100> JPEG capture quality (default: 97)
  --codec <c>        libx264 | hevc_vt | h264_vt (default: libx264)
  --crf <n>          libx264 CRF quality, lower=sharper (default: 16)
  --preset <p>       libx264 preset (default: medium)
  --hold-start <s>   Opening still hold seconds (default: 0.5)
  --hold-end <s>     Closing still hold seconds (default: 2.5)
  --seconds <s>      Optional max recording seconds (for quick test clips)
  --at <ISO>         Optional fixed UTC/local datetime passed to ?at=...
  --live             Allow live online clouds/VersaTiles (default: offline bundled 4K)
  --out <path>       Output MP4 path (default: output/cosmic-tour-4k-60fps.mp4)`);
      process.exit(0);
    }
  }
  if(!opts.dpr)opts.dpr=Math.max(opts.width,opts.height)>=2560?2:1;
  if(opts.width%opts.dpr!==0||opts.height%opts.dpr!==0){
    throw Error(`width/height (${opts.width}x${opts.height}) must be divisible by dpr (${opts.dpr})`);
  }
  return opts;
}

function uiStyle(mode){
  const hideChrome=`
    header > .brand, header > .frames, header > nav, footer, #tripControls,
    #calendar, #timeControls, .tripScale,
    #detailPanel, #shade, #flyHint, #qualityStatus, #earthZoom, #tileCredit,
    #distanceGuide, #outerInfo, #cosmosStart, #cmbOpen, #weatherPin,
    #marsReference, #experience, .popup, #loading {
      display: none !important; opacity: 0 !important; visibility: hidden !important;
    }
    html, body, #sky { cursor: none !important; }
  `;
  if(mode==='full')return '#loading{display:none!important}';
  if(mode==='none')return hideChrome+'#tripTitle, #galaxyPins, #labels { display: none !important; }';
  if(mode==='minimal')return hideChrome+'#tripWidth, #labels, #galaxyPins > :not(.neighbour, .majorGalaxy) { display: none !important; }';
  // cinema: keep #tripTitle (name + #tripWidth), major galaxy & star labels; hide all buttons/chrome.
  return hideChrome+`
    .cosmic header, header { display: grid !important; grid-template-columns: 1fr !important; justify-items: center !important; }
    #tripTitle { display: grid !important; justify-self: center !important; opacity: 1 !important; visibility: visible !important; }
    #tripTitle small { display: none !important; }
    body.cosmic.tripQuiet #galaxyPins > :not(.neighbour, .majorGalaxy) { display: none !important; }
    body.cosmic.tripQuiet #labels { display: none !important; }
  `;
}

function ffmpegArgs(opts,outPath){
  const vf=['-vf','scale=in_range=full:out_range=tv,format=yuv420p'];
  const codec=opts.codec==='h264_vt'
    ?['-c:v','h264_videotoolbox','-b:v',opts.bitrate,'-profile:v','high',...vf]
    :opts.codec==='hevc_vt'
    ?['-c:v','hevc_videotoolbox','-b:v',opts.bitrate,'-tag:v','hvc1',...vf]
    :['-c:v','libx264','-preset',opts.preset,'-crf',String(opts.crf),...vf,'-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709'];
  return [
    '-y','-hide_banner','-loglevel','warning',
    '-f','image2pipe',
    '-vcodec',opts.format==='png'?'png':'mjpeg',
    '-framerate',String(opts.fps),
    '-i','pipe:0',
    ...codec,
    '-movflags','+faststart',
    outPath
  ];
}

function fmtDuration(sec){
  const s=Math.max(0,Math.round(sec));
  const m=Math.floor(s/60),r=s%60;
  return m?`${m}m ${String(r).padStart(2,'0')}s`:`${r}s`;
}

async function main(){
  const opts=parseArgs(process.argv.slice(2));
  const outPath=resolve(opts.out);
  await mkdir(dirname(outPath),{recursive:true});
  const cssW=opts.width/opts.dpr,cssH=opts.height/opts.dpr;

  const server=await createServer({
    logLevel:'error',
    server:{host:'127.0.0.1',port:0,open:false,hmr:false,watch:null}
  });
  await server.listen();
  const baseUrl=server.resolvedUrls.local[0];
  const query=new URLSearchParams({record:'1'});
  if(opts.at)query.set('at',opts.at);
  const url=`${baseUrl}?${query}`;

  const browser=await chromium.launch({
    channel:'chrome',
    headless:true,
    args:[
      '--use-gl=angle',
      '--use-angle=metal',
      '--enable-webgl',
      '--enable-webgl2',
      '--ignore-gpu-blocklist',
      '--disable-gpu-vsync',
      '--autoplay-policy=no-user-gesture-required',
      `--window-size=${cssW},${cssH}`
    ]
  });

  let ff,ffErr='';
  try{
    const context=await browser.newContext({
      viewport:{width:cssW,height:cssH},
      deviceScaleFactor:opts.dpr
    });
    const page=await context.newPage();
    await page.addInitScript(()=>{
      globalThis.__RECORD_FULL_RES__=true;
      try{localStorage.setItem('solar.viewer.quality','ultra')}catch{}
    });
    if(!opts.live){
      const origin=new URL(baseUrl).origin;
      await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{value:false}));
      await page.route(u=>/^https?:$/.test(u.protocol)&&u.origin!==origin,r=>r.abort('internetdisconnected'));
    }
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});

    console.log(`[record] Loading viewer (${opts.width}x${opts.height} @ ${opts.fps}fps, css ${cssW}x${cssH} dpr=${opts.dpr}, ui=${opts.ui}, pipe=${opts.format})...`);
    await page.goto(url,{timeout:60000});
    await page.waitForFunction(()=>!!window.__record,{timeout:45000});
    const gpu=await page.evaluate(()=>window.__record.info());
    console.log(`[record] GPU: ${gpu.renderer} | WebGL buffer: ${gpu.bufW}x${gpu.bufH} | quality: ${gpu.quality}`);

    await page.addStyleTag({content:uiStyle(opts.ui)});
    const quiet=opts.ui!=='full';
    console.log(`[record] Preloading all cosmic textures & catalogues (from=${opts.from}, to=${opts.to}, cosmos=${opts.cosmos})...`);
    const initial=await page.evaluate(o=>window.__record.prepare(o),{from:opts.from,cosmos:opts.cosmos,pace:opts.pace,quiet});
    console.log(`[record] Ready! WebGL buffer locked at ${initial.bufW}x${initial.bufH}, starting at "${initial.title}" (level=${initial.level.toFixed(3)})`);

    const cdp=await context.newCDPSession(page);
    ff=spawn('ffmpeg',ffmpegArgs(opts,outPath),{stdio:['pipe','inherit','pipe']});
    ff.stderr.on('data',chunk=>{ffErr+=chunk.toString()});
    const ffDone=new Promise((res,rej)=>{
      ff.once('error',rej);
      ff.once('close',code=>code===0?res():rej(Error(`ffmpeg exited with code ${code}\n${ffErr}`)));
    });

    let stdinErr=null;
    ff.stdin.on('error',err=>{stdinErr=err});
    const writeFrame=buf=>new Promise((res,rej)=>{
      if(stdinErr)return rej(stdinErr);
      if(ff.stdin.write(buf))res();
      else ff.stdin.once('drain',()=>stdinErr?rej(stdinErr):res());
    });

    const clip={x:0,y:0,width:cssW,height:cssH,scale:opts.dpr};
    const captureParams=opts.format==='png'
      ?{format:'png',fromSurface:true,clip}
      :{format:'jpeg',quality:opts.quality,fromSurface:true,clip};

    const dt=1/opts.fps;
    const holdStartFrames=Math.round(opts.holdStart*opts.fps);
    const holdEndFrames=Math.round(opts.holdEnd*opts.fps);
    const maxFrames=opts.maxSeconds>0?Math.round(opts.maxSeconds*opts.fps):Infinity;

    let captured=0,tourFrames=0,holdingEnd=0;
    const t0=Date.now();
    let lastLog=t0;
    let st=initial;

    while(captured<maxFrames){
      if(captured>0){
        if(captured<holdStartFrames){
          st=await page.evaluate(({dt,quiet})=>window.__record.step(dt,{hold:true,quiet}),{dt,quiet});
        }else if(holdingEnd>0){
          st=await page.evaluate(({dt,quiet})=>window.__record.step(dt,{hold:true,quiet}),{dt,quiet});
          holdingEnd++;
        }else{
          st=await page.evaluate(({dt,quiet})=>window.__record.step(dt,{hold:false,quiet}),{dt,quiet});
          tourFrames++;
          const reachedEnd=!st.playing||st.level>=opts.to-.0002;
          if(reachedEnd){
            if(holdEndFrames>0)holdingEnd=1;
            else{
              const {data}=await cdp.send('Page.captureScreenshot',captureParams);
              await writeFrame(Buffer.from(data,'base64'));
              captured++;
              break;
            }
          }
        }
      }

      const {data}=await cdp.send('Page.captureScreenshot',captureParams);
      await writeFrame(Buffer.from(data,'base64'));
      captured++;

      if(holdingEnd>holdEndFrames)break;

      const now=Date.now();
      if(now-lastLog>=5000){
        const elapsedSec=(now-t0)/1000;
        const speed=captured/elapsedSec;
        const videoSec=captured/opts.fps;
        const estTotal=opts.from===0&&opts.to===12?Math.round((208/opts.pace+opts.holdStart+opts.holdEnd)*opts.fps):0;
        const pct=estTotal?Math.min(100,captured/estTotal*100):(opts.to>opts.from?Math.min(100,Math.max(0,(st.level-opts.from)/(opts.to-opts.from)*100)):0);
        const eta=estTotal&&speed>0?` | ETA ${fmtDuration((estTotal-captured)/speed)}`:'';
        console.log(`[record] frame ${captured}${estTotal?'/'+estTotal:''} (video ${videoSec.toFixed(1)}s) | ${pct.toFixed(1)}% | ${speed.toFixed(1)} fps${eta} | ${st.title} (${st.width.replace(/\s+/g,' ')})`);
        lastLog=now;
      }
    }

    ff.stdin.end();
    await ffDone;
    const totalWall=(Date.now()-t0)/1000;
    const info=await stat(outPath);
    const mb=(info.size/1048576).toFixed(1);
    console.log(`[record] DONE! ${captured} frames (${(captured/opts.fps).toFixed(2)}s video) in ${fmtDuration(totalWall)} (${(captured/totalWall).toFixed(1)} render fps)`);
    console.log(`[record] Saved: ${outPath} (${mb} MB)`);
    if(errors.length)console.warn(`[record] Page errors (${errors.length}):`,errors.slice(0,5));
  }finally{
    await browser.close().catch(()=>{});
    await server.close().catch(()=>{});
  }
}

main().catch(err=>{
  console.error(err);
  process.exit(1);
});
