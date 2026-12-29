// An optional wall-clock stability run. Playwright opens ONLY the packaged file: preview.
// Does not accelerate timers. Produces fresh output in qa, never changing the package or device.
import {makeBrowser,lab,mod,act,answer,tagged,t} from './environment.mjs'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const minutes=Number(process.env.QL_SOAK_MINUTES||6)
assert(Number.isInteger(minutes)&&minutes>=1&&minutes<=300)
const source=fs.readFileSync('dist/Preview.html')
const digest=createHash('sha256').update(source).digest('hex')
const name=minutes<15?'brief':'duration'
const copy='qa/'+name+'-fixture.html'
fs.writeFileSync(copy,source)
const b=await makeBrowser(),environment=await lab(b,{files:[copy]}),p=await environment.go(copy)
const check=async()=>environment.check(p)
const tr=tagged(mod(p,'traffic'),'tr')
const state=mod(p,'state')
const out={browser:b.version(),minutes,sha256:digest,fixture:'virtual profiles • no device',wallTime:true,
  startedAt:new Date().toISOString(),observations:[],pass:false,networkAttempts:environment.attempts,uncaughtErrors:environment.failures}
function write(status,final=false){
 out.status=status
 out.lastCheck=new Date().toISOString()
 fs.writeFileSync('qa/'+name+(final?'':'-progress')+'.json',JSON.stringify(out,null,2)+'\n')
}
try{
 p.setDefaultTimeout(9500)
 await p.locator('#combined').check()
 await act(state,'settings')
 await state.locator('[name=period]').selectOption('2')
 await state.locator('[name=retain]').check()
 await act(state,'apply')
 const traffic=mod(p,'traffic')
 await tr('budget').fill('15');await tr('apply').click()
 await traffic.locator('[data-tr-view=history]:visible').click()
 await tr('autoInterval').selectOption(minutes<15?'1':'5')
 await tr('autoToggle').click();await answer(traffic,true)
 assert.match(await t(tr('autoStatus')),/已开启/)
 await check()
 const mark=Date.now(),started=performance.now(),end=started+minutes*60000
 const client=await p.context().newCDPSession(p)
 await client.send('Performance.enable')
 const timed=ms=>new Promise(done=>setTimeout(done,ms))
 let priorClock=null,priorArchive=-1
 async function observe(final=false){
   await check()
   const elapsed=Math.round((performance.now()-started)/1000)
   const data=await p.evaluate(()=>{
     const ids=['network','state','traffic','tools']
     const views=ids.map(x=>document.getElementById('qingliu-2-'+x).shadowRoot)
     const number=(s,q)=>Number(s.querySelector(q).textContent.match(/\d+/)?.[0]??0)
     const points=JSON.parse(localStorage.getItem('qingliu.v2.state.samples')||'[]')
     const captures=points.map(r=>r.time)
     return {timerCount:testTimers(),visible:!document.hidden,
       active:views.filter(v=>v.host.getBoundingClientRect().height>100).length,
       mountedElements:views.reduce((n,s)=>n+s.querySelectorAll('*').length,0),
       uiFaults:views.some(v=>/当前浏览器无法加载|此浏览器暂时无法显示|当前插件发生异常/.test(v.querySelector('.ql').innerText)),
       last:captureTime(captures),samples:points.length,
       chronological:captures.every((v,i)=>!i||captures[i-1]<v),
       chart:number(views[0],'[data-q=count]'),
       archives:number(views[2],'[data-tr=archivesTitle]'),
       snapshots:number(views[2],'[data-tr=pointsTitle]'),
       ongoing:/已开启/.test(views[2].querySelector('[data-tr=autoStatus]').textContent),
       bytes:new TextEncoder().encode(JSON.stringify(localStorage)).length}
     function captureTime(arr){return arr.length?arr[arr.length-1]:null}
   })
   const stats=await client.send('Performance.getMetrics')
   const value=key=>stats.metrics.find(x=>x.name===key)?.value
   const row={elapsed,...data,jsHeapMB:Number(((value('JSHeapUsedSize')||0)/1048576).toFixed(1))}
   delete row.last
   out.observations.push(row)
   write(final?'finishing':'observing')
   assert(data.visible&&data.active===4&&!data.uiFaults,'Widget lifecycle')
   assert.equal(data.timerCount,5)
   assert.ok(data.chronological)
   assert.ok(data.samples>0&&data.samples<=60&&data.chart>0&&data.chart<=60)
   assert.ok(data.bytes<32768,'Unexpected persistent data')
   if(elapsed>150)assert.equal(data.samples,60)
   if(priorClock!==null&&elapsed-out.observations.at(-2).elapsed>=10)assert(data.last>priorClock,'No fresh samples')
   assert(data.ongoing&&data.snapshots===data.archives+1&&data.archives>=priorArchive,'Archive sequence')
   priorClock=data.last;priorArchive=data.archives
 }
 await observe()
 let next=started+60000
 while(performance.now()+450<end){
   const due=Math.min(next,end)
   await timed(Math.max(0,due-performance.now()))
   if(performance.now()-end>=-450)break
   await observe()
   if(out.observations.length%15===1)console.log('minute',out.observations.length-1,'archives',priorArchive)
   next+=60000
   if(next<performance.now())next=performance.now()+60000
 }
 if(performance.now()<end)await timed(end-performance.now())
 await observe(true)
 const actual=Math.round((Date.now()-mark)/1000)
 assert.ok(actual>=minutes*60-1)
 if(minutes>=15)assert(priorArchive>=Math.floor(minutes*60/310)-1,'Insufficient independent archive periods')
 if(minutes>1&&minutes<15)assert(priorArchive>=Math.max(1,Math.floor(minutes*60/66)-1))
 const save=p.waitForEvent('download')
 await tr('exportJson').click();await answer(traffic,true)
 const raw=fs.readFileSync(await (await save).path(),'utf8')
 const obj=JSON.parse(raw)
 assert.ok(!/https?:|secret|imei|mac_addr|cookie|hostname/i.test(raw))
 assert.ok(Object.keys(obj).length>0)
 const records=out.observations
 await p.evaluate(()=>document.querySelectorAll('[data-qingliu]').forEach(el=>el.remove()))
 await p.waitForFunction(()=>testTimers()===1)
 await check()
 out.metrics={seconds:actual,snapshots:records.at(-1).snapshots,archives:priorArchive,peakStateReadings:Math.max(...records.map(x=>x.samples)),
   intervalSeconds:minutes<15?60:300,
   maxLocalStorageBytes:Math.max(...records.map(x=>x.bytes)),onlySimulatorTimerAfterRemoval:true,exportBytes:Buffer.byteLength(raw)}
 out.pass=true
 write('passed',true);write('passed')
 console.log('Wall clock test passed',JSON.stringify(out.metrics))
}catch(e){
  write('failed')
  console.error('Stability test failed',e.message)
  throw e
}finally{await b.close()}
