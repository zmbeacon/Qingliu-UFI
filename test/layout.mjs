import {makeBrowser,lab,tab,mod,act,answer,tagged,layout,snap,choose,sleepUntilDraw} from './environment.mjs'
import {plugins} from '../src/catalog.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const browser=await makeBrowser(), env=await lab(browser),p=await env.go()
const issues=[],tests=[],widths=[320,360,375,414,650,768,900,1024,1280,1440]
let group,root
const go=async id=>{group=id;root=mod(p,id);await tab(p,id)}
const showAll=async()=>root.evaluate(e=>e.shadowRoot.querySelectorAll('details.ql-details').forEach(d=>d.open=true))
const verify=async (w,label)=>{
 const info=await layout(p,group)
 const missing=await root.evaluate(e=>[...e.shadowRoot.querySelectorAll('button,input,textarea,select')].filter(n=>!n.closest('details:not([open]),[hidden]')&&n.getClientRects().length>0&&!n.getAttribute('aria-label')&&!n.getAttribute('aria-labelledby')&&!n.getAttribute('title')&&!n.labels?.length&&!(n.tagName==='BUTTON'&&n.innerText.trim())).map(n=>n.outerHTML.slice(0,88)).slice(0,3))
 tests.push({w,label})
 if(info.overflow>0||info.problem.length||missing.length)issues.push({w,label,overflow:info.overflow,problem:info.problem,missing})
}
const run=async(label,proof=false)=>{
 for(const width of widths){
   await p.setViewportSize({width,height:width>=768?930:880})
   for(const mode of ['easy','pro']){
     await act(root,mode)
     await verify(width,group+'-'+label+'-'+mode)
     if(proof&&(width===375||width===1280))await snap(p,group+'-'+label+'-'+mode+'-'+width)
   }
 }
 await act(root,'easy')
}
const d=k=>tagged(root,'do')(k)
const x=k=>tagged(root,'trx')(k)
const tr=k=>tagged(root,'tr')(k)
const chooseView=k=>root.locator('[data-tr-view='+k+']:visible').click()
try{
 for(const {id} of plugins){
   await go(id);await run('initial',true)
   await act(root,'dismiss')
   for(const w of [320,375,768,1280]){
     await p.setViewportSize({width:w,height:635})
     for(const k of ['help','settings']){
       await act(root,k)
       const obj=await root.locator('#box').evaluate(e=>({width:e.scrollWidth-e.clientWidth,hh:e.getBoundingClientRect().height}))
       assert.ok(obj.width<=2&&obj.hh<=635,'dialog overflows '+id)
       await verify(w,id+'-'+k);await act(root,'close')
     }
   }
   await env.check(p)
 }
 await go('network')
 await showAll()
 await d('readNear').click()
 await d('nearData').waitFor({state:'visible'})
 await d('readExt').click();await answer(root,true)
 await d('extResults').waitFor({state:'visible'})
 await run('details')
 await go('state');await showAll()
 await d('readOld').click();await answer(root,true)
 await d('readLamp').click();await answer(root,true)
 await d('readExt').click();await answer(root,true)
 await d('extResults').waitFor({state:'visible'})
 await d('readSettings').click();await d('switchList').waitFor({state:'visible'})
 await run('details',true)
 await go('traffic')
 await chooseView('overview');await tr('budget').fill('15');await tr('apply').click()
 await tr('capture').click()
 await chooseView('stations');await x('stationsRead').click();await answer(root,true)
 await x('stationsOut').waitFor({state:'visible'})
 await run('stations')
 await chooseView('usage');await x('usageRead').click();await answer(root,true)
 await x('usageOut').waitFor({state:'visible'})
 await run('usage',true)
 await chooseView('legacy');await choose(x('legacyFile'),'daily.json')
 await x('legacyTitle').waitFor({state:'visible'})
 await run('daily',true)
 await chooseView('report');await choose(tr('file'),'usage.csv')
 await tr('ranking').waitFor({state:'visible'})
 await run('report')
 await chooseView('history');await run('history')
 await chooseView('scope');await run('scope')
 const limits=tagged(root,'trc')
 await choose(limits('file'),'traffic_device_limits.json');await answer(root,true)
 await limits('result').waitFor({state:'visible'})
 await limits('calc').locator('summary').first().click()
 await run('limits',true)
 await tr('localLogs').click();await choose(d('input'),'events.log')
 await d('data').waitFor({state:'visible'})
 await run('logs')
 await go('tools');await showAll()
 await d('sample').click()
 for(const k of ['usb','adb','conn'])await d(k).click()
 await p.waitForTimeout(145)
 await d('usbReadFlags').click();await answer(root,true)
 await d('usbFlags').waitFor({state:'visible'})
 await run('report',true)
 await env.check(p)
 const out={total:tests.length,widths,tests,issues,requests:env.attempts,errors:env.failures}
 fs.writeFileSync('qa/layout.json',JSON.stringify(out,null,2)+'\n')
 console.log('Checked',tests.length,'layouts. Problems:',issues.length,JSON.stringify(issues.slice(0,5)))
 assert.equal(issues.length,0)
} catch(e){
 console.log('current',group,'completed',tests.length,'issues',issues.length,JSON.stringify(issues.slice(0,4)))
 await p.screenshot({path:'qa/layout-error.png'})
 throw e
}finally{await browser.close()}
