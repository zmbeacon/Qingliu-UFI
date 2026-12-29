import {makeBrowser,lab,artifact,mark,snap} from './environment.mjs'
import {plugins} from '../src/catalog.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
const b=await makeBrowser()
const fixture='qa/blank.html',content=Object.fromEntries(plugins.map(p=>[p.id,artifact(p.id)]))
fs.writeFileSync(fixture,'<!doctype html><html lang="zh-CN"><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'none\';script-src \'unsafe-inline\'; style-src \'unsafe-inline\';connect-src \'none\';base-uri \'none\';form-action \'none\'"><body style="margin:0;background:#172735;color:white"><main class="container"><div class="functions-container">虚构页面</div></main></body></html>')
const subsetCount=(1<<plugins.length)-1,checks=[]
async function ax(p){
 const session=await p.context().newCDPSession(p)
 const tree=async()=>(await session.send('Accessibility.getFullAXTree')).nodes.filter(n=>n.name?.value)
 const has=async (matcher)=> (await tree()).some(n=>matcher.test(n.name.value))
 const find=async (role,name)=>{
  const nodes=await tree()
  const v=nodes.find(n=>(role===null||role===n.role.value)&&(typeof name==='string'?name===n.name.value:name.test(n.name.value)))
  assert.ok(v,'Cannot find '+String(name)+' in '+nodes.filter(n=>['button','textbox','spinbutton'].includes(n.role.value)).map(n=>n.name.value).join(','))
  return v
 }
 const click=async(name,role='button')=>{
  const backendNodeId=(await find(role,name)).backendDOMNodeId
  await session.send('DOM.scrollIntoViewIfNeeded',{backendNodeId})
  const pos=async()=>{
   const q=(await session.send('DOM.getContentQuads',{backendNodeId})).quads[0]
   return [(q[0]+q[4])/2,(q[1]+q[5])/2]
  }
  let [x,y]=await pos()
  if(y<92){await p.mouse.wheel(0,-210);await p.waitForTimeout(130);[x,y]=await pos()}
  await p.mouse.click(x,y)
 }
 return {tree,has,click}
}
try{
 const env=await lab(b,{opened:false,files:[fixture,'dist/Preview.html']})
 const p=await env.go(fixture)
 const load=async list=>p.evaluate(assets=>{
   for(const txt of assets){
      const doc=new DOMParser().parseFromString(txt,'text/html')
      for(const script of doc.querySelectorAll('script')){
        const n=document.createElement('script');n.textContent=script.textContent
        document.head.append(n);n.remove()
      }
   }
 },list)
 await p.evaluate(()=>{window.UFI_DATA=Object.freeze({loginfo:'ok',network_type:'20',Z5g_rsrp:-91})})
 for(let n=1;n<=subsetCount;n++){
  const ids=plugins.filter((_,i)=>n&(1<<i)).map(x=>x.id)
  const files=ids.map(k=>content[k])
  await load(files.slice().reverse())
  await load(files)
  const current=await p.locator('[data-qingliu]').evaluateAll(items=>items.map(el=>[el.dataset.qingliu,!el.shadowRoot,el.getBoundingClientRect().height>25]))
  assert.deepEqual(current,ids.map(k=>[k,true,true]))
  assert.equal(await p.evaluate(()=>testTimers()),1)
  await env.check(p)
  await p.evaluate(()=>document.querySelectorAll('[data-qingliu]').forEach(x=>x.remove()))
  await p.waitForFunction(()=>testTimers()===0)
  checks.push(ids.join('+'))
 }
 // Disabled syntax used by UFI surrounds inner plugin source, not the outer import markers.
 const disabled=Object.values(content).map(v=>'<!-- [kano_disabled]\n'+v.match(/<script>[\s\S]+<\/script>/)[0]+'\n[kano_disabled] -->')
 await load(disabled)
 assert.equal(await p.locator('[data-qingliu]').count(),0)
 await load([content.network])
 const reader=await ax(p)
 await p.keyboard.press('Tab');await p.keyboard.press('Tab');await p.keyboard.press('Enter')
 assert(await reader.has(/^射频与传输状态$/))
 await p.keyboard.press('Shift+Tab');await p.keyboard.press('Enter')
 assert(await reader.has(/^哪里信号更好$/))
 await p.reload()
 await load([content.network])
 assert.equal(await p.locator(mark('network')).count(),1)
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('qingliu.v2.network.prefs')).pro),false)
 await env.check(p)
 await p.close()
 const guides=[]
 for(const width of [375,1280]){
  const fresh=await lab(b,{opened:false,width,height:900})
  const page=await fresh.go('dist/Preview.html')
  await page.setViewportSize({width,height:900})
  const {click,has}=await ax(page)
  try{
    assert(await has(/离线模拟 · 非真机/))
    assert.ok(await page.locator('[data-qingliu]').evaluateAll(items=>items.every(n=>!n.shadowRoot)))
    await click('去记录');await click('记下 A')
    await page.getByLabel('模拟场景').selectOption('room')
    await click('取样');await click('记下 B');assert(await has(/B 相比 A/))
    const awaitText=async pattern=>{
      for(let i=0;i<50;i++){if(await has(pattern))return;await page.waitForTimeout(35)}
      assert.fail('未能按页面文字找到 '+String(pattern))
    }
    await click('温度与性能');await click('设置提醒')
    await click('打开温度和内存提醒','checkbox');await click('保存设置')
    await page.getByLabel('模拟场景').selectOption('hot')
    await awaitText(/达到提醒值/)
    await click('流量账本');await click('填预算')
    await page.keyboard.press('Control+a');await page.keyboard.type('15');await click('保存预算')
    assert(await has(/预算 15 GiB/))
    await click('记录一次用量')
    await click('CSV 排行')
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click('选择旧报表')])
    await chooser.setFiles(path.resolve('samples','usage.csv'))
    await awaitText(/4 组设备合计/)
    await click('复杂');await awaitText(/旧 CSV.*合并.*排行/)
    await click('简单');await awaitText(/4 组设备合计/)
    await click('连接与诊断');await click('去查看');await click('读取无线状态')
    await awaitText(/宿主报就绪/)
    await click('查看虚构示例');await awaitText(/虚构练习.*2 项/)
    await fresh.check(page)
    guides.push({width,compare:true,budget:true,report:true,modes:true,alarm:true,wirelessFlags:true,inventory:true})
  }catch(e){await page.screenshot({path:'qa/guide-failure.png'});throw e}
  finally{await fresh.ctx.close()}
 }
 assert.equal(checks.length,subsetCount);assert.equal(new Set(checks).size,subsetCount)
 const proof={closed:true,device:false,combinations:checks,duplicate:true,disabled:true,keyboard:true,guides,requests:env.attempts,errors:env.failures}
 fs.writeFileSync('qa/closed.json',JSON.stringify(proof,null,2)+'\n')
 console.log('Closed components:',subsetCount,'combinations, reverse ordering, duplicate injection, cleanup, disabled markers, keyboard, two beginner paths. Requests 0.')
}finally{await b.close()}
