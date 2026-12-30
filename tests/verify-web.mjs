import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {build,preview} from 'vite';

const custom=process.argv.find(arg=>arg.startsWith('--url='))?.slice(6);
const name=custom?'dev':'web';
const directory='test-output/';
await mkdir(directory,{recursive:true});
let server,browser;
try{
  let url=custom;
  if(!url){
    await build({logLevel:'error'});
    server=await preview({preview:{open:false}});
    url=server.resolvedUrls.local[0];
  }
  browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  for(const mobile of [false,true]){
    const viewport=mobile?{width:390,height:844}:{width:1440,height:860};
    const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?2:1});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message.slice(0,400)));
    page.on('console',m=>{
      if(m.type()==='error'||m.text().includes('无法加载细节贴图'))errors.push(m.text().slice(0,400));
    });
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,'onLine',{value:false});
      // Record browser-side GPU uploads, independently of the quality menu.
      const gl=WebGL2RenderingContext.prototype,live=new Map();
      const {texStorage2D,texStorage3D,texSubImage2D,deleteTexture}=gl;
      gl.texStorage3D=function(target,levels,format,width,height,depth){
        const result=texStorage3D.apply(this,arguments);
        if(target===this.TEXTURE_2D_ARRAY&&width===516&&height===516){
          const key=this.getParameter(this.TEXTURE_BINDING_2D_ARRAY);
          live.set(key,{width,height,array:true,bytes:width*height*depth*4});
        }
        return result;
      };
      gl.texStorage2D=function(target,levels,format,width,height){
        const result=texStorage2D.apply(this,arguments);
        const cube=target===this.TEXTURE_CUBE_MAP;
        const key=this.getParameter(cube?this.TEXTURE_BINDING_CUBE_MAP:this.TEXTURE_BINDING_2D);
        const mono=format===this.R8,bpp=mono?1:format===this.RG8?2:4;
        let bytes=0;
        for(let i=0;i<levels;i++)bytes+=Math.max(1,width>>i)*Math.max(1,height>>i)*bpp*(cube?6:1);
        live.set(key,{width,height,cube,mono,bytes,faces:{},rows:0,largest:0});
        return result;
      };
      gl.texSubImage2D=function(target,level,...rest){
        const result=texSubImage2D.apply(this,arguments);
        if(target===this.TEXTURE_2D&&!level&&ArrayBuffer.isView(rest.at(-1))){
          const item=live.get(this.getParameter(this.TEXTURE_BINDING_2D));
          if(item){
            item.rows+=rest[3];
            item.largest=Math.max(item.largest,rest.at(-1).byteLength);
          }
        }
        const face=target-this.TEXTURE_CUBE_MAP_POSITIVE_X;
        if(!level&&face>=0&&face<6){
          const item=live.get(this.getParameter(this.TEXTURE_BINDING_CUBE_MAP)),image=rest.at(-1);
          if(item)item.faces[face]=[image.width,image.height];
        }
        return result;
      };
      gl.deleteTexture=function(tex){live.delete(tex);return deleteTexture.apply(this,arguments)};
      window.allocations=()=>[...live.values()];
      // Compare the assembled texture to the former one-shot WebGL image
      // upload, including row orientation and any seams between strips.
      window.inspectMap=async({width,height,src,mono})=>{
        const img=new Image();
        img.src=src;
        await img.decode();
        const g=document.querySelector('canvas').getContext('webgl2');
        const pair=[...live.entries()].find(([,t])=>t.width===width&&t.height===height&&t.mono===mono);
        const [map,stat]=pair;
        const previous=g.getParameter(g.TEXTURE_BINDING_2D);
        const flip=g.getParameter(g.UNPACK_FLIP_Y_WEBGL);
        const convert=g.getParameter(g.UNPACK_COLORSPACE_CONVERSION_WEBGL);
        const old=g.getParameter(g.READ_FRAMEBUFFER_BINDING);
        const fb=g.createFramebuffer(),expected=g.createTexture();
        function pixels(tex){
          g.framebufferTexture2D(g.READ_FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,tex,0);
          if(g.checkFramebufferStatus(g.READ_FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)throw Error('Missing texture');
          const data=new Uint8Array(width*height*4);
          g.readPixels(0,0,width,height,g.RGBA,g.UNSIGNED_BYTE,data);
          return data;
        }
        try{
          g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,true);
          g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL,g.NONE);
          g.bindTexture(g.TEXTURE_2D,expected);
          g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,img);
          g.bindFramebuffer(g.READ_FRAMEBUFFER,fb);
          const a=pixels(map),b=pixels(expected);
          let differences=0,max=0;
          for(let i=0;i<a.length;i+=mono?4:1)if(a[i]!==b[i]){
            differences++;max=Math.max(max,Math.abs(a[i]-b[i]));
          }
          return {differences,max,rows:stat.rows,largest:stat.largest,error:g.getError()};
        }finally{
          g.bindFramebuffer(g.READ_FRAMEBUFFER,old);
          g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,flip);
          g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL,convert);
          g.bindTexture(g.TEXTURE_2D,previous);
          g.deleteTexture(expected);g.deleteFramebuffer(fb);
        }
      };
    });
    const shot=async key=>{
      assert.deepEqual(errors,[]);
      await page.screenshot({path:directory+name+(mobile?'-mobile':'')+'-'+key+'.jpg',quality:94});
    };
    const sky=async side=>{
      await page.waitForFunction(n=>window.allocations().some(t=>t.cube&&t.width===n),side);
      const cubes=await page.evaluate(()=>window.allocations().filter(t=>t.cube));
      assert.equal(cubes.length,1);
      assert.deepEqual(Object.values(cubes[0].faces),Array(6).fill([side,side]));
    };
    const textures=async()=>page.evaluate(()=>+(window.allocations().reduce((sum,t)=>sum+t.bytes,0)/1048576).toFixed(1));
    const detail=(width,height)=>page.waitForFunction(([w,h])=>window.allocations().some(t=>t.width===w&&t.height===h),[width,height]);
    const verifyMap=async(width,height,file,mono=false)=>{
      if(!process.argv.includes('--pixels'))return;
      await page.waitForFunction(([w,h,m])=>window.allocations().some(t=>t.width===w&&t.height===h&&t.mono===m&&t.rows===h),[width,height,mono],{timeout:16000});
      const data=await readFile((mono?'assets/data/':'assets/textures/')+file);
      const mime=file.endsWith('jpg')?'jpeg':'webp';
      const src='data:image/'+mime+';base64,'+data.toString('base64');
      const result=await page.evaluate(input=>window.inspectMap(input),{width,height,src,mono});
      console.log(file,result);
      assert.equal(result.error,0);
      assert.equal(result.rows,height);
      assert.ok(result.largest<=3*1024*1024);
      assert.equal(result.differences,0);
    };
    const click=id=>page.locator('#'+id)[mobile?'tap':'click']({timeout:12000});
    const press=key=>page.keyboard.press(key);
    const wait=ms=>page.waitForTimeout(ms);
    await page.goto(url,{timeout:45000});
    await page.waitForSelector('#loading.done',{state:'attached',timeout:35000}).catch(e=>{
      if(errors.length)throw Error(errors.join('\n'));throw e;
    });
    await click('toggle');
    await wait(400);
    assert.equal(await page.getAttribute('#quality','data-level'),'ultra');
    await sky(2304);
    const initialMiB=await textures();
    const initial=await page.evaluate(()=>{
      const entries=performance.getEntriesByType('resource');
      const images=entries.filter(r=>r.initiatorType==='img');
      const all=entries.concat(performance.getEntriesByType('navigation'));
      const bytes=all.reduce((s,r)=>s+r.encodedBodySize,0);
      const uncompressed=all.reduce((s,r)=>s+r.decodedBodySize,0);
      return {imageCount:images.length,initialBytes:bytes,uncompressed,faces:images.filter(i=>i.name.includes('/face')).length};
    });
    assert.equal(initial.faces,6);
    console.log(name,mobile?'mobile':'desktop','6 x 2304²',initial,'texture MiB',await textures());
    await shot('overview');
    await click('quality');
    await wait(240);
    await page.waitForSelector('#qualityMenu button:nth-child(4)[aria-pressed=true]');
    await shot('quality');
    await click('quality');
    if(!mobile){
      const widths=[1440,1341,1271,1221,1100,1001,991,956,820,781,650,480,441,400,390,320];
      for(const width of widths){
        await page.setViewportSize({width,height:viewport.height});
        const ok=await page.evaluate(()=>{
          const box=q=>document.querySelector(q).getBoundingClientRect();
          return box('.frames').right<=box('nav').left&&box('nav').right<=innerWidth;
        });
        assert.ok(ok,'Overlapping controls at '+width+' px');
      }
      await page.setViewportSize(viewport);
    }
    const canvas=()=>page.evaluate(()=>[document.querySelector('#sky').width,document.querySelector('#sky').height]);
    await wait(400);
    const idle=await canvas();
    await page.mouse.move(viewport.width*.65,viewport.height*.52);
    await page.mouse.down();
    await page.mouse.move(viewport.width*.43,viewport.height*.49,{steps:14});
    await page.mouse.up();
    await wait(850);
    assert.deepEqual(await canvas(),idle);
    await sky(2304);
    if(!mobile){
      await press('Digit3');
      await detail(3600,1800);
      await detail(3072,1536);
      await page.waitForFunction(()=>[true,false].every(m=>window.allocations().some(
        t=>t.width===4096&&t.height===2048&&t.mono===m&&t.rows===2048)));
      await wait(1400);
      await shot('earth');
      await verifyMap(3600,1800,'earth_lights.jpg');
      await verifyMap(3072,1536,'lunar_slope.webp');
      await verifyMap(4096,2048,'earth_relief.webp');
      await verifyMap(4096,2048,'earth-ir-4096.jpg',true);
      console.log('Earth texture MiB',await textures());
      await press('Digit5');
      await detail(1440,720);
      await wait(1200);
      await press('KeyM');
      await wait(1100);
      await shot('moons');
      await press('Digit0');
      await detail(3600,1080);
      await wait(1500);
      await shot('sun');
      await verifyMap(3600,1080,'aia2284.webp');
      console.log('After visiting Earth, Jupiter, Sun',await textures());
      await press('KeyR');
      // The active weather map stays resident. A 4K R8 observation takes
      // the same space as the 2K RGBA snapshot it replaced.
      await page.waitForFunction(()=>!window.allocations().some(t=>t.array||!t.cube&&!t.mono&&(t.width>2304||t.width===1440)),null,{timeout:22500});
      assert.ok(await textures()<=initialMiB+.2,'Detail textures remained allocated after leaving Earth');
      console.log('After idle eviction',await textures());
    }
    for(const [index,id,side] of [[0,'low',768],[1,'medium',1280],[2,'high',2304],[3,'ultra',2304]]){
      await click('quality');
      await page.locator('#qualityMenu button').nth(index)[mobile?'tap':'click']();
      await page.waitForSelector('#quality[data-level="'+id+'"]:enabled');
      await sky(side);
    }
    assert.deepEqual(errors,[]);
    console.log(name,mobile?'mobile':'desktop','quality changes, original faces, drag recovery OK');
    await page.context().close();
  }
}finally{
  if(browser)await browser.close();
  if(server)await server.close();
}
