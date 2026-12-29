import {makeBrowser,lab,mod,tagged,layout,t} from './environment.mjs'
import {plugins} from '../src/catalog.mjs'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const edge=process.env.EDGE_PATH
const paths=[['primary',null]]
if(edge){assert.ok(fs.existsSync(edge),'Missing local Edge executable');paths.push(['edge',edge])}
const results=[]
for(const [key,path] of paths){
 const browser=path?await makeBrowser(path):await makeBrowser()
 try{
   const env=await lab(browser,{width:390,height:844,deviceScaleFactor:2,touch:true})
   const p=await env.go()
   const pick=id=>p.locator('[data-picker='+id+']').tap()
   for(const {id} of plugins){
     const root=mod(p,id),button=tagged(root,'act')
     await pick(id)
     await button('pro').tap()
     assert.equal(await root.locator('.ql').getAttribute('data-mode'),'pro')
     await button('easy').tap()
     await button('settings').tap()
     await button('close').tap()
     assert.equal(await root.locator('#box').isVisible(),false)
     const v=await layout(p,id)
     assert.equal(v.overflow,0);assert.deepEqual(v.problem,[])
   }
   const network=mod(p,'network'),q=tagged(network,'q')
   await pick('network');await tagged(network,'act')('tour').tap()
   await q('a').tap();await p.locator('#profile').selectOption('room')
   await tagged(network,'act')('snap').tap();await q('b').tap()
   assert.match(await t(q('cmp')),/降低/)
   await pick('traffic')
   const tr=tagged(mod(p,'traffic'),'tr')
   await tr('budget').tap();await tr('budget').fill('15');await tr('apply').tap()
   assert.match(await t(tr('budgetState')),/15 GiB/)
   const traffic=mod(p,'traffic'),day=tagged(traffic,'trx'),confirm=tagged(traffic,'answer')
   await traffic.locator('[data-tr-view=usage]:visible').tap()
   await day('usageRead').tap();await confirm('yes').tap()
   await day('usageOut').waitFor({state:'visible'})
   assert.equal(await day('usageChart').locator('.tr2-day').count(),7)
   await p.setViewportSize({width:844,height:390})
   const info=await layout(p,'traffic')
   assert.equal(info.overflow,0);assert.deepEqual(info.problem,[])
   assert.ok(await day('usageChart').isVisible())
   await day('usageClear').tap();await confirm('no').tap()
   assert.ok(await day('usageOut').isVisible())
   await env.check(p)
   await env.ctx.close()
   const alt=await lab(browser,{width:768,height:768,highContrast:true})
   const other=await alt.go()
   assert.equal(await other.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),true)
   for(const {id} of plugins){
      await other.locator('[data-picker='+id+']').click()
      const v=await layout(other,id);assert.equal(v.overflow,0)
      const keyboard=await mod(other,id).evaluate(e=>{
        const buttons=[...e.shadowRoot.querySelectorAll('button')].filter(n=>n.offsetWidth>0&&!n.disabled&&!n.closest('[hidden],details:not([open])'))
        return buttons.every(btn=>btn.tabIndex>=0)
      })
      assert.equal(keyboard,true)
   }
   await alt.check(other);await alt.ctx.close()
   results.push({engine:key,version:browser.version(),touch:true,orientation:true,forcedColorLayout:true,uncaughtErrors:0,networkAttempts:0,fixtureSHA256:createHash('sha256').update(fs.readFileSync('dist/Preview.html')).digest('hex')})
   console.log('Touch / rotation / reduced motion / forced colors simulation:',key,browser.version())
 }finally{await browser.close()}
}
fs.writeFileSync(edge?'qa/touch-edge.json':'qa/touch.json',JSON.stringify(results,null,2)+'\n')
