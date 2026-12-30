import {defineConfig} from 'vite';
import {prepareAssets} from './scripts/prepare-assets.mjs';
import {readFileSync} from 'node:fs';

const host='127.0.0.1';
const license=readFileSync(new URL('./node_modules/three/LICENSE',import.meta.url),'utf8');

export default defineConfig(async ()=>{
  await prepareAssets();
  return {
    base:'./',
    publicDir:'public',
    // Vite indexes the public directory. Newly prepared image packs must
    // remain visible to the watcher as well as to a cold production build.
    server:{host,port:5173,open:false,watch:{ignored:['**/test-output/**','**/portable/**','**/dist/**']}},
    preview:{host,port:4173},
    plugins:[
      {
        name:'solar-viewer',
        transformIndexHtml(html){return html.replace('<html lang="zh-CN">','<html lang="zh-CN">\n<!-- Three.js r170\n'+license+'\n-->')}
      }
    ],
    build:{
      outDir:'dist',target:'es2022',
      assetsInlineLimit:0,
      chunkSizeWarningLimit:950
    }
  };
});
