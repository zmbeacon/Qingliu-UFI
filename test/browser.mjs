// Offline acceptance: the actual compiled TXT, a synthetic host and local test files only.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
process.chdir(path.dirname(path.dirname(fileURLToPath(import.meta.url))))
const {chromium}=createRequire(import.meta.url)('playwright')
const name='Qingliu-Local-1.0.0.txt'
const artifact=fs.readFileSync('dist/'+name,'utf8')
const html=fs.readFileSync('dist/Preview.html','utf8')
const rx=/<!--\s*\[KANO_PLUGIN_START\]\s*(.*?)\s*-->([\s\S]*?)<!--\s*\[KANO_PLUGIN_END\]\s*\1\s*-->/g
const matches=Array.from(artifact.matchAll(rx))
assert.equal(matches.length,1);assert.equal(matches[0][1],name)
const content=matches[0][2].trim()
assert.ok(html.includes(content))
const qa='qa'
fs.mkdirSync(qa,{recursive:true})
const boot='<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\';connect-src \'none\';form-action \'none\';base-uri \'none\'"></head><body style="margin:0"><main class="container"><div class="functions-container"></div></main></body></html>'
fs.writeFileSync(qa+'/fake.html',boot)
const local=f=>pathToFileURL(path.resolve(f)).href
const allowed=new Set([local('qa/fake.html'),local('dist/Preview.html')])
const chromiumOptions=process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'}
const browser=await chromium.launch({...chromiumOptions,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--disable-extensions','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND']})
const faults=[],tested=[],views=[],attempts=[]
const check=(s)=>{tested.push(s);console.log('PASS',s)}
const ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:1260,height:1050},acceptDownloads:true,locale:'zh-CN'})
await ctx.route('**/*',r=>{ if(allowed.has(r.request().url()))return r.continue(); attempts.push('request');return r.abort() })
ctx.on('request',r=>{if(!allowed.has(r.url())&&!r.url().startsWith('blob:'))attempts.push('network')})
ctx.on('page',p=>{p.on('pageerror',err=>{faults.push(err.message);console.log('browser error',err.message.slice(0,120))});p.on('websocket',()=>attempts.push('socket'))})
await ctx.addInitScript(()=>{
 const orig=Element.prototype.attachShadow
 // Open only inside this offline DOM harness to exercise selectors and keyboard handling.
 Element.prototype.attachShadow=function(o){return orig.call(this,this.id==='qingliu-local-v1-widget'?{...o,mode:'open'}:o)}
 const tracked=new Set()
 const interval=window.setInterval.bind(window),clear=window.clearInterval.bind(window)
 window.setInterval=(fn,t,...a)=>{const id=interval(fn,t,...a);tracked.add(id);return id}
 window.clearInterval=id=>{tracked.delete(id);clear(id)}
 window.testTimers=()=>tracked.size
 window.blocked=[]
 for(const key of ['fetch','getData','getUFIData','runShellWithUser','runShellWithRoot','handleAT','XMLHttpRequest','WebSocket','EventSource','sendBeacon','getCustomHead','setCustomHead','open','checkUpdate','checkEngineUpdate']){
  window[key]=function(){window.blocked.push(key);throw Error(key+' blocked')}
 }
 navigator.sendBeacon=window.sendBeacon
})
const host='#qingliu-local-v1-widget'
const mock={loginfo:'ok',network_type:20,Z5g_rsrp:'-97',Nr_snr:'11',nr_rsrq:'-9',Nr_bands:'41',realtime_rx_thrpt:'440000',realtime_tx_thrpt:0,cpu_temp:'41500',memInfo:{mem_usage_percent:'68'},cpu_usage:12,battery_value:'89',usb_port_switch:'0',cpuFreqInfo:{cpu0:{cur:'600',max:'1200'},cpu3:{cur:0,max:1800}},wifi_access_sta_num:'3',monthly_tx_bytes:'2147483648',monthly_rx_bytes:'3221225472',daily_data:16384,ignoredField:'SIMULATOR-DO-NOT-SHOW'}
const payloadOnce=async(p,body=content)=>p.evaluate(body=>{
  const doc=new DOMParser().parseFromString(body,'text/html')
  const scripts=doc.querySelectorAll('script')
  for(const node of scripts){const el=document.createElement('script');el.textContent=node.textContent;document.head.appendChild(el)}
  return scripts.length
},body)
let p
const at=s=>p.locator(host+' '+s)
const tab=id=>at('[data-tab="'+id+'"]').click()
const act=id=>at('[data-act="'+id+'"]').click()
const q=id=>at('[data-q="'+id+'"]')
const tr=id=>at('[data-tr="'+id+'"]')
const text=async sel=>(await sel.textContent())?.trim()
const answer=async flag=>at('[data-answer="'+(flag?'yes':'no')+'"]').click()
const fresh=async(url='qa/fake.html')=>{p=await ctx.newPage();p.setDefaultTimeout(4800);await p.goto(local(url))}
async function assertClean(){
 assert.deepEqual(await p.evaluate(()=>window.blocked),[])
 assert.equal(faults.length,0);assert.equal(attempts.length,0)
 assert.ok(!/无法正常显示|无法加载该工作区/.test(await at('.ql').innerText()))
}
async function sizeCheck(width,mark){
 const data=await p.evaluate(()=>{
   const h=document.querySelector('#qingliu-local-v1-widget'),s=h.shadowRoot,ell=s.querySelector('.ql')
   const tooWide=[...s.querySelectorAll('section,div,fieldset,p,button,h3,small,strong,h2,label,header,footer,nav')].filter(el=>el.offsetWidth&&el.scrollWidth>el.clientWidth+4&&getComputedStyle(el).overflowX==='visible').map(el=>(el.className||el.tagName)+'+'+(el.scrollWidth-el.clientWidth))
   return [document.documentElement.scrollWidth,ell.scrollWidth-ell.clientWidth,tooWide]
 })
 if(data[0]>width+1||data[1]>2||data[2].length)console.log('width issue',mark,width,data)
 assert.ok(data[0]<=width+1&&data[1]<=2&&data[2].length===0,mark+' '+JSON.stringify(data))
 views.push({width,mark})
}
async function screenshot(file,element=false){
 if(process.env.QL_PROOF!=='1')return
 const opts={path:qa+'/'+file+'.png',animations:'disabled'}
 await p.evaluate(()=>scrollTo(0,0))
 await at('#toast').waitFor({state:'hidden',timeout:6000})
 await p.screenshot({...opts,fullPage:true})
}
async function closePage(){await assertClean();await p.close()}
try {
 await fresh()
 const counts=await p.evaluate(c=>{
   function count(v){return new DOMParser().parseFromString(v,'text/html').querySelectorAll('script').length}
   const inert='<script type="text/plain">STATIC</script>'
   return [count(c),count('<!-- [kano_disabled]\n'+c+'\n[kano_disabled] -->'),count(inert+c+inert)]
 },content)
 assert.deepEqual(counts,[1,0,3]);check('宿主边界、停用包裹和前后追加解析')
 await p.evaluate(d=>{window.UFI_DATA=d},mock)
 await payloadOnce(p);await payloadOnce(p)
 assert.equal(await p.locator(host).count(),1);assert.equal(await p.evaluate(()=>testTimers()),1)
 assert.ok(await at('.ql-welcome').isVisible())
 assert.equal(await text(q('power')),'-97');assert.equal(await text(q('snr')),'11 dB')
 assert.equal(await at('.ql').getAttribute('data-mode'),'easy')
 assert.deepEqual(await at('[data-tab]').allTextContents(),['网络','状态','流量','维护'])
 assert.equal(await at('[data-view]').count(),4)
 check('单次挂载、重复注入、四个工作区、首次引导和默认简单模式')
 await act('tour');assert.equal(await q('a').evaluate(el=>el.getRootNode().activeElement===el),true)
 await act('pause');assert.equal(await p.evaluate(()=>testTimers()),0)
 await q('a').click()
 await p.evaluate(()=>window.UFI_DATA.Z5g_rsrp=-87)
 await act('snap');await q('b').click()
 assert.match(await text(q('cmp')),/增加 10 dB/)
 await act('pro');assert.equal(await text(q('apower')),'-97 dBm');assert.equal(await text(q('bpower')),'-87 dBm')
 await at('[data-line=snr]:visible').click();assert.match(await text(at('[data-q=seriesLabel]:visible')),/SINR/)
 const pairWait=p.waitForEvent('download');await q('exportPair').click();await answer(true)
 const pair=fs.readFileSync(await (await pairWait).path(),'utf8')
 assert.ok(pair.includes('位置')&&pair.includes('-97')&&pair.includes('-87')&&!pair.includes('SIMULATOR'))
 check('新手引导定位 A、B 与对比表导出')
 await q('wipe').click();await answer(false);assert.equal(await text(q('apower')),'-97 dBm')
 check('暂停、手动取样、两位置对比、曲线、复杂视图和取消清空')
 await tab('state');assert.equal(await text(q('temp')),'41.5');assert.equal(await text(q('mem')),'68')
 assert.match(await text(q('cores')),/50%/)
 await q('alarmConfig').click();await at('[name=alarm]').check()
 await at('[name=heat]').fill('165');await act('apply');assert.ok(await at('#formWarn').isVisible())
 await at('[name=heat]').fill('40');await act('apply');assert.match(await text(q('alert')),/达到/)
 await q('clearStats').click();await answer(true);assert.equal(await text(at('[data-q=count]:visible')),'最近 0 个有效读数')
 check('温度单位、内存后备、核心频率、阈值校验、提醒和局部清空')
 await tab('tools');assert.equal(await text(q('usb')),'关闭')
 assert.ok(await at('#notice').isVisible());await act('noticeGo')
 assert.ok(await q('cores').isVisible());await tab('tools')
 check('跨工作区本地阈值提醒')
 const dv=p.waitForEvent('download')
 await q('diag').click();await answer(true)
 const diagnostic=fs.readFileSync(await (await dv).path(),'utf8')
 assert.ok(diagnostic.includes('字段摘要')&&!diagnostic.includes('SIMULATOR'))
 check('维护区无设备标识的本地导出')
 await tab('traffic');await tr('budget').fill('10');await tr('apply').click()
 assert.match(await text(tr('percent')),/50/);await tr('capture').click()
 await p.evaluate(()=>window.UFI_DATA.monthly_rx_bytes='3221229570')
 await act('snap');await tr('captureHistory').click();await tr('archive').click()
 assert.ok((await text(tr('archives'))).length>0)
 await tr('archiveFilter').selectOption('monthly')
 const saveTrip=p.waitForEvent('download')
 await tr('exportJson').click()
 await answer(true)
 const jsonBytes=fs.readFileSync(await (await saveTrip).path())
 assert.ok(!/SIMULATOR|LOCAL-ROW|ignoredField/.test(jsonBytes.toString()))
 const load=async(buffer)=>tr('jsonFile').setInputFiles({name:'from-preview.json',mimeType:'application/json',buffer})
 await tr('clearPoints').click();await answer(true)
 assert.match(await text(tr('pointsTitle')),/0/)
 await load(Buffer.from('{"unexpected":"PRIVATE"}'))
 await p.waitForFunction(()=>document.getElementById('qingliu-local-v1-widget').shadowRoot.querySelector('[data-tr=jsonMsg]').innerText.includes('未变'))
 assert.match(await text(tr('pointsTitle')),/0/)
 await load(jsonBytes);await answer(false)
 assert.match(await text(tr('pointsTitle')),/0/)
 await load(jsonBytes);await answer(true)
 assert.match(await text(tr('pointsTitle')),/2/)
 assert.match(await text(tr('archivesTitle')),/1/)
 check('澄流档案备份、筛选、损坏输入保护、取消和确认恢复')
 await at('[data-tr-view=report]:visible').click();await tr('pasteToggle').click()
 const csv='名称,MAC,IP,周期上行(B),周期下行(B),周期合计(B),今日上行(B),今日下行(B),今日合计(B)\nLOCAL-ROW,,,300,100,400,100,0,100\nalias-2,,,1,2,3,1,0,1'
 await tr('paste').fill(csv);await act('easy')
 assert.ok(!await tr('paste').isVisible());await tr('pasteToggle').click()
 assert.equal(await tr('paste').inputValue(),csv)
 await tr('parse').click();await answer(true)
 assert.ok(await tr('ranking').isVisible())
 assert.ok(!(await text(tr('ranking'))).includes('LOCAL-ROW'))
 check('预算、区间归档、匿名旧 CSV 与模式间保护未提交输入')
 await act('pro')
 await at('[data-tr-view=report]:visible').click()
 assert.ok(await tr('ranking').isVisible())
 const rankDownload=p.waitForEvent('download')
 await tr('exportRank').click()
 await answer(true)
 const rankBytes=fs.readFileSync(await (await rankDownload).path(),'utf8')
 assert.ok(rankBytes.includes('400')&&!/LOCAL-ROW|alias-2/.test(rankBytes))
 assert.ok(!/LOCAL-ROW|alias-2/.test(await p.evaluate(()=>JSON.stringify(localStorage))))
 check('报表切换保留排行，匿名导出和浏览器偏好均不泄露原始标记')
 await at('[data-tr-view=history]:visible').click()
 assert.match(await text(tr('pointsTitle')),/2/);assert.match(await text(tr('archivesTitle')),/1/)
 await act('settings');await act('defaults');await answer(false);await act('close')
 assert.equal(await at('.ql').getAttribute('data-mode'),'pro')
 await act('settings');await act('defaults');await answer(true)
 assert.equal(await at('.ql').getAttribute('data-mode'),'easy');assert.match(await text(tr('pointsTitle')),/2/)
 await tab('traffic');await at('[data-tr-view=overview]:visible').click()
 assert.equal(await tr('budget').inputValue(),'0');assert.equal(await p.evaluate(()=>testTimers()),1)
 check('取消及确认恢复默认，不清除本地文件和会话')
 await p.evaluate(()=>document.getElementById('qingliu-local-v1-widget').remove())
 await p.waitForFunction(()=>testTimers()===0);await payloadOnce(p)
 assert.ok(!await at('.ql-welcome').isVisible());assert.equal(await p.evaluate(()=>testTimers()),1)
 await p.evaluate(()=>localStorage.removeItem('qingliu.local.preferences.v1'))
 check('移除时释放计时器，重载使用白名单偏好')
 await closePage()
 await fresh()
 await p.evaluate(()=>{Object.defineProperty(window,'localStorage',{get(){throw Error('disabled')}});document.querySelector('.functions-container').remove()})
 await payloadOnce(p);await act('pro');assert.match(await text(at('#store')),/本页/)
 assert.equal(await text(q('power')),'—');assert.ok(await q('a').isDisabled())
 await p.evaluate(()=>window.UFI_DATA={loginfo:'no',Z5g_rsrp:-78,network_type:'20'});await act('snap')
 assert.match(await text(at('#status')),/未登录/);assert.equal(await text(q('power')),'—')
 await p.evaluate(()=>window.UFI_DATA={loginfo:'ok',network_type:'13',Z5g_rsrp:-55,Nr_bands:'<img src=abc>',lte_rsrp:0,Lte_snr:'0'})
 await act('snap');assert.equal(await text(q('power')),'—');assert.equal(await text(q('snr')),'0 dB')
 assert.ok(!await at('#status').isVisible())
 check('无存储、缺挂载点、未登录、缺字段、零值与哨兵异常')
 await closePage()
 await fresh()
 await p.evaluate(d=>{window.UFI_DATA=d;HTMLDialogElement.prototype.showModal=undefined;HTMLDialogElement.prototype.close=undefined;URL.createObjectURL=()=>{throw new Error('denied')}},mock)
 await payloadOnce(p)
 await act('help');await act('done')
 await tab('tools');await q('diag').click();await answer(true)
 assert.match(await text(at('#toast')),/未能/)
 await act('fold');assert.equal(await p.evaluate(()=>testTimers()),0);await act('fold')
 assert.equal(await p.evaluate(()=>testTimers()),1)
 check('无原生对话框时关闭与下载失败可见提示，折叠停表')
 await p.evaluate(()=>localStorage.removeItem('qingliu.local.preferences.v1'))
 await closePage()
 await fresh('dist/Preview.html')
 assert.ok(await p.getByText('模拟体验 · 非真机').isVisible())
 assert.equal(await text(q('type')),'5G')
 for(const [profile,group] of [['lte','4G'],['empty','制式未知'],['lock','制式未知'],['home','5G']]){
  await p.selectOption('#profile',profile);await act('snap');assert.equal(await text(q('type')),group)
 }
 check('独立模拟预览含原成品和模拟标识，切换虚构场景')
 await screenshot('start')
 await p.locator('.sim-end summary').click()
 for(const filename of ['usage.csv']){
   const download=p.waitForEvent('download')
   await p.locator('[data-sample="'+filename+'"]').click()
   const f=await download
   assert.equal(f.suggestedFilename(),filename)
   assert.equal(fs.readFileSync(await f.path(),'utf8'),fs.readFileSync('samples/'+filename,'utf8').replaceAll('\r\n','\n'))
 }
 await p.setViewportSize({width:320,height:820})
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320)
 await p.evaluate(()=>{window.savedURL=URL.createObjectURL;URL.createObjectURL=()=>{throw Error('blocked')}})
 await p.locator('[data-sample="usage.csv"]').click()
 assert.match(await text(p.locator('#sim-result')),/无法发起下载/)
 await p.evaluate(()=>{URL.createObjectURL=window.savedURL})
 await p.setViewportSize({width:1260,height:1050})
 await p.locator('.sim-end summary').click()
 check('独立预览保存 CSV 练习、逐字核对、窄屏及拒绝下载反馈')
 await act('tour');await q('a').click()
 await p.selectOption('#profile','room');await act('snap');await q('b').click()
 await act('settings');await at('[name=period]').selectOption('2');await act('apply')
 await tab('traffic');await tr('budget').fill('15');await tr('apply').click()
 await tab('network')
 if(await at('.ql-welcome').isVisible())await act('dismiss')
 for(const width of [320,375,650,768,1024,1440]){
   await p.setViewportSize({width,height:880})
   for(const mode of ['easy','pro']){
     await act(mode)
     for(const id of ['network','state','traffic','tools']){
       await tab(id);await sizeCheck(width,mode+'-'+id)
       if(width===1024||width===375)await screenshot(mode+'-'+id+'-'+width,true)
       if(id==='traffic'){
         for(const v of ['history','report','scope','overview']){
           await at('[data-tr-view='+v+']:visible').click()
           await sizeCheck(width,mode+'-traffic-'+v)
         }
       }
       await assertClean()
     }
   }
 }
 check('桌面与窄屏双模式四工作区、流量子页布局')
 await closePage()
 const result={tested,networkAttempts:attempts,uncaughtErrors:faults,layoutChecks:views.length,engine:browser.version(),artifact:hash(artifact)}
 function hash(s){return createHash('sha256').update(s).digest('hex')}
 fs.writeFileSync('qa/browser.json',JSON.stringify(result,null,2));console.log('Checks',tested.length,'width cases',views.length,'network',attempts.length,'errors',faults.length)
} catch(e){
 if(p&&!p.isClosed()){
   try{console.log('Active state',await p.evaluate(()=>{const s=document.getElementById('qingliu-local-v1-widget')?.shadowRoot;return [!!s,s?.querySelector('section[data-view]:not([hidden])')?.dataset?.view,s?.querySelector('#boxTitle')?.textContent,s?.querySelector('#box')?.open,window.blocked]}));await p.screenshot({path:qa+'/error.png'})}catch{}
 }
 throw e
}finally{await browser.close()}
