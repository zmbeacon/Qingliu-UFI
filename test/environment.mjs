// File fixtures only. No HTTP server, no device tab, no connection to a running browser.
import {createRequire} from 'node:module'
import {fileURLToPath,pathToFileURL} from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {plugins,filename} from '../src/catalog.mjs'
process.chdir(path.dirname(path.dirname(fileURLToPath(import.meta.url))))
fs.mkdirSync('qa',{recursive:true})
const {chromium}=createRequire(import.meta.url)('playwright')
const launchArgs=['--disable-background-networking','--disable-component-update','--disable-sync','--disable-extensions','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND']
const exec=process.env.CHROME_PATH||undefined
export const artifact=key=>fs.readFileSync('dist/plugins/'+filename(plugins.find(v=>v.id===key)),'utf8')
export const asUrl=file=>pathToFileURL(path.resolve(file)).href
export const makeBrowser=(executablePath=exec)=>chromium.launch({executablePath,headless:true,args:[...launchArgs,'--disable-crashpad','--disable-crash-reporter','--noerrdialogs','--disable-default-apps','--disable-background-mode','--no-default-browser-check']})
export const mark=key=>'#qingliu-2-'+key
export const mod=(p,key)=>p.locator(mark(key))
export const tab=(p,key)=>p.locator('[data-picker='+key+']').click()
export const tagged=(root,name)=>key=>root.locator('[data-'+name+'="'+key+'"]')
export const act=(root,key)=>tagged(root,'act')(key).click()
export const answer=(root,yes)=>root.locator('[data-answer='+(yes?'yes':'no')+']').click()
export const ready=async(root,query)=>root.locator(query).waitFor({state:'visible'})
export const t=async el=>(await el.textContent()).trim()
export const choose=async (input,name)=>input.setInputFiles(path.resolve('samples',name))
export const sleepUntilDraw=async p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
export const snap=async(p,name,fullPage=false)=>{
 if(process.env.QL_PROOF!=='1')return
 await p.evaluate(()=>scrollTo(0,0))
 await sleepUntilDraw(p)
 await p.screenshot({path:'qa/'+name+'.png',animations:'disabled',fullPage})
}
export async function lab(browser,{opened=true,width=1250,height=968,files=['dist/Preview.html'],deviceScaleFactor=1,touch=false,highContrast=false}={}){
 const failures=[],attempts=[],allowed=new Set(files.map(asUrl))
 const ctx=await browser.newContext({offline:true,serviceWorkers:'block',locale:'zh-CN',viewport:{width,height},acceptDownloads:true,deviceScaleFactor,isMobile:touch,hasTouch:touch,forcedColors:highContrast?'active':'none',reducedMotion:highContrast?'reduce':'no-preference'})
 ctx.setDefaultTimeout(4500)
 await ctx.route('**/*',route=>{
   const url=route.request().url()
   if(allowed.has(url))return route.continue()
   attempts.push('unapproved resource');return route.abort()
 })
 ctx.on('request',r=>{if(!allowed.has(r.url())&&!r.url().startsWith('blob:'))attempts.push('request')})
 ctx.on('page',p=>{
   p.on('pageerror',e=>failures.push(e.message.slice(0,160)))
   p.on('websocket',()=>attempts.push('websocket'))
   p.on('dialog',async d=>{failures.push('unexpected native dialog');await d.dismiss()})
 })
 await ctx.addInitScript(({opened})=>{
  if(opened){
   const original=Element.prototype.attachShadow
   Element.prototype.attachShadow=function(o){return original.call(this,this.id.startsWith('qingliu-2-')?{...o,mode:'open'}:o)}
  }
  const timers=new Set(),interval=setInterval.bind(window),clear=clearInterval.bind(window)
  window.setInterval=(fn,t,...args)=>{const id=interval(fn,t,...args);timers.add(id);return id}
  window.clearInterval=id=>{timers.delete(id);clear(id)}
  window.testTimers=()=>timers.size
  window.blocked=[]
  // Any unsimulated API use is a failure, even if caught by application code.
  for(const name of ['fetch','XMLHttpRequest','WebSocket','Worker','SharedWorker','EventSource','sendBeacon','open','RTCPeerConnection','checkUpdate','getUFIData','login','getData','initRequestData','postData','runShellWithUser','runShellWithRoot','handleAT','setCustomHead','getCustomHead','checkAdvancedFunc','adbKeepAlive','fetchWithTimeout','processAD']){
    window[name]=function(){window.blocked.push(name);throw Error('forbidden API in offline test')}
  }
  navigator.sendBeacon=window.sendBeacon
 },{opened})
 const check=async p=>{
   assert.deepEqual(attempts,[]);assert.deepEqual(failures,[])
   if(!p.isClosed())assert.deepEqual(await p.evaluate(()=>window.blocked),[])
 }
 const go=async file=>{
    const p=await ctx.newPage()
    const url=asUrl(file||files[0])
    assert(allowed.has(url))
    await p.goto(url);await sleepUntilDraw(p)
    await check(p)
    return p
 }
 return {ctx,go,check,attempts,failures}
}
export const layout=async(p,key)=>{
 const v=await mod(p,key).evaluate(host=>{
    const s=host.shadowRoot,ql=s.querySelector('.ql')
    const problem=[...s.querySelectorAll('div,section,article,fieldset,button,p,small,h2,h3,header,nav,footer,strong,summary,label')]
     .filter(n=>n.clientWidth>0&&n.scrollWidth>n.clientWidth+4&&getComputedStyle(n).overflowX==='visible')
     .map(n=>[n.tagName,n.className,n.scrollWidth-n.clientWidth,n.innerText.trim().slice(0,38)])
    return {overflow:Math.max(0,document.documentElement.scrollWidth-window.innerWidth,ql.scrollWidth-ql.clientWidth),problem:problem.slice(0,10),
     fallback:/暂时无法显示本插件|无法加载此插件|无法正常显示|无法加载该工作区/.test(ql.innerText),visible:host.getBoundingClientRect().height>0}
 })
 assert.equal(v.visible,true,key+' not visible')
 assert.equal(v.fallback,false,key+' fallback')
 return v
}
