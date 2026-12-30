import {buildFields} from './star-fields.mjs';

self.onmessage=async({data})=>{
  try{
    const fields=await buildFields(data);
    const transfer=Object.values(fields).flatMap(field=>
      Object.values(field).filter(ArrayBuffer.isView).map(view=>view.buffer));
    self.postMessage(fields,transfer);
  }catch(error){
    self.postMessage({error:error.message});
  }
};
