import {RepeatWrapping} from 'three';
import surface from '../../assets/three-body/photosphere.webp?url';
import rock from '../../assets/three-body/basalt.jpg?url';
import weather from '../../assets/three-body/atmosphere.webp?url';
import {mount} from './session.mjs';

// These are the only three images specific to the supplied model.
export async function prepare({resources,profile,signal}){
  const own=new Set(),maps={};
  signal.addEventListener('abort',()=>{
    for(const map of own)map.dispose();
    own.clear();
    resources.stellarDetail(false);
  },{once:true});
  const shared=resources.stellarDetail(true);
  await Promise.all(Object.entries({surface,rock,weather}).map(async ([key,url])=>{
    const map=await resources.loadTexture(key,url,profile.detail);
    if(signal.aborted){map.dispose();return}
    map.wrapT=RepeatWrapping;
    own.add(map);
    maps[key]={value:map};
  }));
  return context=>mount(context,{...shared,...maps});
}
