import {createServer,createConnection} from 'node:net';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const win=process.platform==='win32';
const root=win?process.cwd().toLowerCase():process.cwd();
const id='solar-viewer-'+createHash('sha256').update(root).digest('hex').slice(0,20);
const address=win?'\\\\.\\pipe\\'+id:join(tmpdir(),id+'.sock');
const action=process.argv.includes('--stop')?'stop':process.argv.includes('--open')?'open':'url';

// Reserve the per-project control socket before loading Vite or processing
// textures. Repeated launches wait for the first server to become ready.
const control=createServer();
if(action!=='stop'){
  try{
    await new Promise((resolve,reject)=>control.once('error',reject).listen(address,resolve));
  }catch(error){
    if(error.code!=='EADDRINUSE')throw error;
  }
}

if(!control.listening){
  const reply=await new Promise((resolve,reject)=>{
    const socket=createConnection(address,()=>socket.write(action+'\n'));
    let result='';
    socket.setTimeout(60000,()=>socket.destroy(new Error('Local server did not answer')));
    socket.on('data',data=>result+=data);
    socket.on('end',()=>resolve(result.trim()));
    socket.on('error',error=>{
      if(action==='stop'&&['ENOENT','ECONNREFUSED'].includes(error.code))resolve('Already stopped.');
      else reject(error);
    });
  });
  console.log(reply);
}else{
  const ready=import('vite').then(async({createServer})=>{
    const server=await createServer();
    return server.listen();
  });
  async function stop(){
    control.close();
    await (await ready).close();
  }
  control.on('connection',socket=>{
    socket.on('error',()=>{});
    socket.setTimeout(60000,()=>socket.destroy());
    let input='';
    socket.on('data',async data=>{
      input+=data;
      if(input.length>12){socket.destroy();return}
      if(!input.includes('\n'))return;
      socket.removeAllListeners('data');
      const vite=await ready;
      if(input.trim()==='stop'){
        await stop();
        socket.end('Solar system server stopped.\n');
      }else{
        socket.end(vite.resolvedUrls.local[0]+'\n');
        if(input.trim()==='open')vite.openBrowser();
      }
    });
  });
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,stop);
  const vite=await ready;
  vite.printUrls();
  if(action==='open')vite.openBrowser();
}
