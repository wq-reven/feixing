import {chromium} from 'playwright-core'
import {openViewer} from './viewer.mjs';
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']});
const issues=[],requests=[];
async function setup(mobile=false){
 const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:860},deviceScaleFactor:mobile?2:1,hasTouch:mobile,isMobile:mobile});
 page.setDefaultTimeout(6000)
 page.on('console',msg=>{if(['error','warning'].includes(msg.type()))issues.push(msg.text().slice(0,340))})
 page.on('pageerror',err=>issues.push(err.message.slice(0,600)))
 const before=Date.now()
 await openViewer(page,{unexpected:requests});
 await page.waitForSelector('#loading.done',{state:'attached',timeout:16500})
 console.log('loaded web viewer',Date.now()-before,'ms')
 return page
}
async function measure(p){
 const r=await p.evaluate(async()=>{
   const get=()=>[document.querySelector('time').innerText,...Array.from(document.querySelectorAll('.name')).filter(e=>!e.hidden).map(e=>e.style.transform)]
   const t=await new Promise(res=>{
     const start=performance.now(), before=get()
     let frames=0;
     function sample(t){
       frames++
       if(t-start<2000)requestAnimationFrame(sample)
       else res([Math.round(1000*frames/(t-start)),before,get()])
     }
     requestAnimationFrame(sample)
   })
   return t
 })
 console.log('sample fps',r[0],'dates',r[1][0],r[2][0])
 assert.notEqual(r[1][1],r[2][1])
 assert.notEqual(r[1][0],r[2][0])
}
try{
 const m=process.argv.includes('mobile');
 await mkdir('test-output',{recursive:true})
 const p=await setup(m)
 const snap=async (name,t=220)=>{
   await p.waitForTimeout(t)
   if(process.argv.includes('--shots')){
     await p.screenshot({path:'test-output/'+(m?'m-':'d-')+name+'.png',timeout:12000})
   }
 }
 const click=(id)=>m?p.locator(id).tap():p.locator(id).click()
 const date=()=>p.locator('time').textContent()
 const advance=async ()=>p.waitForTimeout(1270)
 assert.deepEqual(await p.evaluate(()=>{
    const ids=Array.from(document.querySelectorAll('[id]'),node=>node.id)
    return ids.filter((id,i)=>ids.indexOf(id)!==i)
 }),[])
 if(process.argv.includes('--preview')&&!m) {
   await p.waitForTimeout(400)
   await p.screenshot({path:'test-output/preview.jpg',quality:94,timeout:15000})
 }
 const defaultSpeed=async()=>assert.equal(await p.innerText('#rate span'),'实时 1×')
 await defaultSpeed()
 // The default follows the computer clock until an explicit speed change.
 await click('#rate')
 assert.equal(await p.innerText('#rateMenu [aria-pressed=true]'),'实时 1 秒 / 秒')
 await p.locator('#rateMenu').getByText('3 天 / 秒',{exact:true})[m?'tap':'click']()
 await measure(p)
 await click('#restart')
 await defaultSpeed()
 await click('#toggle')
 let frozen=await date()
 await p.waitForTimeout(500)
 assert.equal(await date(),frozen)
 assert.equal(await p.locator('#heliocentric').getAttribute('aria-pressed'),'true')
 assert.equal(await p.locator('#galactic').getAttribute('aria-pressed'),'false')
 const sample=async name=>{
   await p.waitForTimeout(1120)
   if(!m&&process.argv.includes('--preview')){
     await p.mouse.move(5,5)
     await p.waitForTimeout(200)
     await p.screenshot({path:'test-output/'+name+'.jpg',quality:96,timeout:14000})
   }
 }
 await sample('orbits')
 await click('#galactic');await advance()
 assert.equal(await p.locator('#galactic').getAttribute('aria-pressed'),'true')
 await click('#focus');await click('#focusList button:has-text("太阳")')
 await sample('sun')
 await defaultSpeed()
 await click('#alternate')
 assert.equal(await p.locator('#alternate').getAttribute('aria-pressed'),'true')
 await snap('photosphere')
 await click('#normal')
 await click('#focus');await click('#focusList button:has-text("地球")')
 await sample('earth')
 await defaultSpeed()
 await click('#alternate')
 await sample('night')
 assert.equal(await p.locator('#alternate').getAttribute('aria-pressed'),'true')
 await click('#normal');await advance()
 await click('#back');await advance()
 await click('#orbits');await click('#names')
 await p.waitForTimeout(80)
 assert.equal(await p.locator('.name:visible').count(),0)
 await snap('clear')
 await click('#orbits');await click('#names')
 await click('#calendar')
 await p.locator('#when').fill('2026-12-28')
 await click('#calendarMenu .primary')
 assert.equal(await date(),'2026.12.28')
 await snap('today')
 await click('#scale');await click('#scaleMenu button:nth-child(2)');await advance()
 await snap('equal')
 assert.equal(await p.locator('#scaleMenu button').count(),3)
 await click('#focus');await snap('menu')
 await click('#focusList button:has-text("地球")')
 await snap('earth',1350)
 assert.equal(await p.locator('#details h2').textContent(),'地球')
 await click('#back');await advance()
 await click('#scale');await click('#scaleMenu button:first-child')
 await click('#restart')
 assert.equal(await p.locator('#heliocentric').getAttribute('aria-pressed'),'true')
 await p.waitForTimeout(850);await click('#toggle')
 await click('#rate')
 assert.deepEqual(await p.locator('#rateMenu button').allTextContents(),
   ['实时 1 秒','1 分钟','5 分钟','10 分钟','30 分钟','1 小时','6 小时','12 小时','1 天','3 天','30 天','90 天','365 天'].map(t=>t+' / 秒'))
 await p.locator('#rateMenu').getByText('30 天 / 秒',{exact:true})[m?'tap':'click']()
 assert.equal(await p.locator('#rate span').textContent(),'30 天 / 秒')
 await click('#slow')
 assert.equal(await p.locator('#rate span').textContent(),'3 天 / 秒')
 await click('#fast')
 await click('#info')
 assert.equal(await p.locator('dialog[open]').count(),1)
 await click('#close')
 await click('#focus');await click('#focusList button:has-text("木星")')
 await snap('jupiter',1290)
 assert.equal(await p.innerText('#rate span'),'30 天 / 秒')
 await click('#focus');await click('#focusList button:has-text("土星")')
 await snap('saturn',1300)
 await click('#home');await advance()
 if(!m){
   await p.mouse.move(1040,670);await p.mouse.down();await p.mouse.move(980,760,{steps:6});await p.mouse.up()
   await p.mouse.wheel(0,-260)
   await snap('tilted',500)
   await click('#home')
   await advance()
   await p.keyboard.press('Digit0')
   await snap('sun',1300)
   await p.keyboard.press('Escape')
   await advance()
   await click('#full')
   await p.waitForTimeout(300)
   assert.ok(await p.evaluate(()=>!!document.fullscreenElement))
   await click('#full')
   await p.setViewportSize({width:844,height:390})
   await snap('landscape',400)
 }else{
   await p.setViewportSize({width:320,height:568})
   await snap('narrow',300)
   await click('#focus'); await click('#focusList button:has-text("金星")')
   await snap('venus',1250)
 }
 assert.deepEqual(issues,[])
 assert.deepEqual(requests,[])
 console.log('Verified all controls, no errors or external requests')
} finally {
 console.log('errors',issues,'network',requests)
 await browser.close()
}
