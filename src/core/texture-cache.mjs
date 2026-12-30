// Optional textures replace small, always-available fallback uniforms.
// The cache is shared by planets, their moons and the asteroid belt.
export function detailCache(load,redraw,{budget,upload,ttl=12000,parallel=3}){
  const entries=new Map();
  let used=0,active=new Set(),wanted=new Set(),revision=0,pending=0,tick=0;
  function bind(key,uniform){
    if(!entries.has(key))entries.set(key,{key,slots:new Map(),tex:null,bytes:0,last:0});
    entries.get(key).slots.set(uniform,uniform.value);
  }
  function release(e){
    clearTimeout(e.timer);
    if(!e.tex)return;
    for(const [slot,original] of e.slots)if(slot.value===e.tex)slot.value=original;
    e.tex.dispose();
    used-=e.bytes;e.tex=null;e.bytes=0;
  }
  function fit(bytes){
    if(used+bytes<=budget)return true;
    const cold=[...entries.values()].filter(e=>e.tex&&!active.has(e.key)).sort((a,b)=>a.last-b.last);
    for(const e of cold){
      release(e);
      if(used+bytes<=budget)return true;
    }
    return false;
  }
  async function request(e){
    const version=revision;
    const current=()=>version===revision&&active.has(e.key);
    let texture,reserved=0;
    pending++;e.busy=true;
    try{
      texture=await load(e.key);
      if(!current())return;
      const {width,height}=texture.image;
      const bytes=Math.ceil((texture.image.data?.byteLength??width*height*4)*4/3);
      if(!fit(bytes)){e.deferred=true;return}
      used+=bytes;reserved=bytes;
      await upload(texture,current);
      if(!current())return;
      e.tex=texture;e.bytes=bytes;
      for(const [slot] of e.slots)slot.value=texture;
      texture=null;reserved=0;
      redraw();
    }catch(error){
      if(current()){
        e.deferred=true;
        console.warn('无法加载细节贴图，继续使用预览',e.key,error.message);
      }
    }finally{
      texture?.dispose();
      if(version===revision)used-=reserved;
      e.busy=false;pending--;pump();
    }
  }
  function pump(){
    for(const key of active){
      if(pending>=parallel)break;
      const e=entries.get(key);
      if(!e.tex&&!e.busy&&!e.deferred)void request(e);
    }
  }
  function want(key){if(entries.has(key))wanted.add(key)}
  function commit(){
    tick++;
    const changed=active.size!==wanted.size||[...active].some(key=>!wanted.has(key));
    if(!changed){wanted.clear();return}
    for(const key of active)if(!wanted.has(key)){
      const e=entries.get(key);
      e.last=tick;
      if(e.tex)e.timer=setTimeout(()=>{
        if(!active.has(key)){release(e);redraw()}
      },ttl);
    }
    [active,wanted]=[wanted,active];
    wanted.clear();
    for(const key of active){
      const e=entries.get(key);
      clearTimeout(e.timer);e.deferred=false;
    }
    pump();
  }
  function reset(nextBudget){
    revision++;budget=nextBudget;
    active.clear();wanted.clear();
    for(const e of entries.values()){release(e);e.deferred=false}
    used=0;
  }
  return {bind,want,commit,reset,get bytes(){return used}};
}
