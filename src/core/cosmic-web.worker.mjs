import {expandSurvey} from './cosmic-web-data.mjs';

self.onmessage=({data})=>{
  try{
    const web=expandSurvey(data);
    const buffers=[web.centres.buffer];
    for(const layer of [web.stars,web.hubs,web.fog,web.specks,...web.volumes]){
      buffers.push(layer.xyz.buffer,layer.light.buffer);
      if(layer.axes)buffers.push(layer.axes.buffer);
    }
    self.postMessage(web,buffers);
  }catch(error){
    self.postMessage({error:error.message});
  }
};
