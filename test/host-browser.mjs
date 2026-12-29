// Exercise unmodified compiled production code in a file-backed, simulated UFI document.
// URLs below are inert URL values used for origin checks, never destinations for any browser or HTTP client.
// Every socket and browser request is denied. The outward interfaces are local functions and fake responses.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {makeBrowser,lab,artifact,mod,tagged,act,answer,t} from './environment.mjs'
import {plugins} from '../src/catalog.mjs'
import {fakeTraffic} from '../src/traffic-demo.mjs'
import {appReadout,appUsbReadout,trafficReadCommand} from '../src/device-read.mjs'
import {fakeReport} from '../src/demo.mjs'
const fixture='qa/ordinary-shell.html'
fs.writeFileSync(fixture,'<!doctype html><html lang="zh"><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\';connect-src \'none\';base-uri \'none\';form-action \'none\';frame-src \'none\'"><body><main><div class="functions-container">模拟接口测试</div></main></body></html>')
const browser=await makeBrowser()
const results=[]
const marker='AUTH-TEST-ONLY'
const makeUI=async(p,group,style='415')=>{
  const compiled=artifact(group).match(/<script>([\s\S]+)<\/script>/)[1]
  const f=fakeTraffic('engine')
  const file='QL2-FILE-2 '+Math.floor(f.mtime/1000)+' '+new TextEncoder().encode(f.text).length+'\n'+f.text+'\nQL2-END'
  await p.evaluate(({style,fixture,policies})=>{
    // This object contains synthetic values, not a browser window. No request implementation delegates to another transport.
    const location=new URL('http://10.20.30.40:2333/')
    const records=[],violations=[]
    const ufi={loginfo:'ok',network_type:'20',Z5g_rsrp:'-92',cpu_temp:41000,mem_usage:61,usb_port_switch:'0',cpuFreqInfo:{cpu0:{cur:460,max:1600}}}
    if(style==='416')Object.assign(ufi,{billing_cycle_data:128,billing_cycle_start:'2025-08-01',billing_cycle_end:'2025-08-31',boot_time:90400000})
    const sim=globalThis.testHost={
      location,style,records,violations,denied:false,rejected:false,delay:0,led:false,perf:false,blockedIdentity:false,ufi,
      permission:'GOOD',signatures:0,formValid:true,missingCookie:false
    }
    const store={kano_sms_pwd:true,kano_sms_token:true}
    Object.assign(store,{getItem:k=>store[k]??null,setItem:(k,v)=>store[k]=v,removeItem:k=>delete store[k]})
    const win={location,UFI_DATA:ufi,addEventListener:window.addEventListener.bind(window),removeEventListener:window.removeEventListener.bind(window)}
    win.top=win.self=win.window=win
    const doc=new Proxy(document,{get(t,k){if(k==='baseURI')return location.href;const value=Reflect.get(t,k,t);return typeof value==='function'?value.bind(t):value}})
    const reply=(o,code=200)=>new Response(JSON.stringify(o),{status:code})
    const fail=why=>{violations.push(why);throw Error('unexpected simulated operation')}
    win.fetch=async (path,opts)=>{
      if(typeof path!=='string'||!path.startsWith('/api/'))return fail('origin')
      const h=new Headers(opts.headers)
      if(style==='416'&&new URL(path,location).origin!==location.origin)h.delete('authorization')
      if(h.get('authorization')!==fixture)return fail('host auth')
      if(opts.redirect!=='error'||opts.mode!=='same-origin'||opts.referrerPolicy!=='no-referrer'||!opts.signal)return fail('transport guards')
      const [endpoint,args]=path.split('?'),cmd=new URLSearchParams(args).get('cmd')
      const isForm=endpoint.startsWith('/api/goform/')
      if(isForm&&h.get('kano-cookie')!=='E2E-COOKIE'||!isForm&&h.has('kano-cookie'))return fail('session boundary')
      records.push([opts.method,endpoint,cmd])
      if(cmd==='loginfo'){
        if(sim.pauseSession)await new Promise(resolve=>sim.releaseSession=resolve)
        if(sim.denied)return reply({error:'fake denial'},403)
        return reply({loginfo:sim.rejected?'no':'ok'})
      }
      if(sim.delay)await new Promise(r=>setTimeout(r,sim.delay))
      if(opts.signal.aborted)throw new DOMException('test interrupted','AbortError')
      if(opts.method==='POST'){
        if(endpoint==='/api/user_shell'){
          const key=JSON.parse(opts.body).command
          if(!Object.hasOwn(policies,key))return fail('unexpected ordinary request')
          return reply({result:{done:true,content:sim.blockedIdentity?'QL2-DENIED':policies[key]}})
        }
        if(endpoint==='/api/goform/goform_set_cmd_process'){
          if(h.get('content-type')!=='application/x-www-form-urlencoded'||opts.body.get('AD')!=='SIMULATED-FORM')return fail('missing form')
          if(opts.body.get('goformId')==='PERFORMANCE_MODE_SETTING')sim.perf=opts.body.get('performance_mode')==='1'
          else if(opts.body.get('goformId')==='INDICATOR_LIGHT_SETTING')sim.led=opts.body.get('indicator_light_switch')==='1'
          else return fail('unexpected setting')
          return reply({result:'success'})
        }
        return fail('unexpected post')
      }
      if(endpoint==='/api/goform/goform_get_cmd_process'){
        if(cmd==='performance_mode,indicator_light_switch')return reply({performance_mode:sim.perf?'1':'0',indicator_light_switch:sim.led?'1':'0'})
        if(cmd==='net_select,lte_band_lock,nr_band_lock,neighbor_cell_info,locked_cell_info')return reply({net_select:'AUTO',nr_band_lock:'41',lte_band_lock:'1,3',neighbor_cell_info:[{band:41,pci:131,rsrp:-88,sinr:13}],locked_cell_info:[]})
        if(cmd==='station_list,lan_station_list,hostNameList')return reply({station_list:[{mac_addr:'02:00:00:00:00:04',hostname:'synthetic',ip_addr:'192.0.2.5'}],lan_station_list:[],devices:[]})
        return fail('unexpected field')
      }
      if(endpoint==='/api/adb_alive')return reply({result:'true'})
      if(endpoint==='/api/adb_wifi_setting')return reply({enabled:false})
      if(endpoint==='/api/usb_status')return reply({maxSpeed:480,details:{typec_mode:'host',devices:[{speed:480}]}})
      if(endpoint==='/api/connInfo')return reply({result:'success',data:{tcp:'54',udp:'8',udp6:'-1'}})
      if(endpoint==='/api/cellularUsage')return reply({result:'success',usage:[]})
      return fail('unexpected get')
    }
    const headers={authorization:fixture}
    const methods={
     // The old helper overwrites caller headers. A new build should use the documented signed same-origin wrapper.
     fetchWithTimeout:()=>fail('legacy timeout helper changed headers'),
     processAD:async()=>{
       sim.signatures++
       if(sim.pauseSign)await new Promise(resolve=>sim.releaseSign=resolve)
       return 'SIMULATED-FORM'
     },
    }
    Object.assign(sim,{win,doc,store,headers,methods})
  },{style,fixture:marker,policies:{
    [appReadout('radio')]:fakeReport('radio'),[appReadout('cpu')]:fakeReport('cpu'),
    [appUsbReadout()]:'QL2-APP-2\nusb_config=1\nusb_state=0\nQL2-END',
    [trafficReadCommand('engine')]:file
  }})
  // Pass the simulated host as lexical arguments to the exact generated script body.
  const head='((window,document,location,localStorage,KANO_baseURL,KANO_COOKIE,common_headers,isNeedToken,processAD,fetchWithTimeout)=>{\n'
  const tail='\n})(testHost.win,testHost.doc,testHost.location,testHost.store,"/api","E2E-COOKIE",testHost.headers,true,testHost.methods.processAD,testHost.methods.fetchWithTimeout);'
  await p.addScriptTag({content:head+compiled+tail})
  const root=mod(p,group)
  await root.waitFor({state:'visible'})
  assert.equal(await p.evaluate(()=>testHost.records.length),0)
  return root
}
const wait=async(el,matcher)=>{
 for(let i=0;i<95;i++){
  if(matcher.test(await t(el)))return
  await new Promise(r=>setTimeout(r,25))
 }
 assert.match(await t(el),matcher)
}
try{
 const env=await lab(browser,{files:[fixture]})
 for(const profile of ['415','416']){
  for(const {id} of plugins){
   const p=await env.go(),root=await makeUI(p,id,profile),d=tagged(root,'do'),x=tagged(root,'trx')
   const yes=()=>answer(root,true),no=()=>answer(root,false)
   const press=k=>act(root,k)
   const details=k=>d(k).locator('summary').first().click()
   const stats=async()=>p.evaluate(()=>({calls:testHost.records,violations:testHost.violations,storage:JSON.stringify(testHost.store)}))
   try{
    await press('pro');await press('easy');await press('settings');await press('close')
    assert.equal((await stats()).calls.length,0)
    if(id==='network'){
      await details('near');await d('readNear').click();await wait(d('bands'),/N41/)
      await details('extension')
      await p.evaluate(()=>testHost.blockedIdentity=true)
      await d('readExt').click();await yes()
      await wait(d('extMessage'),/普通应用身份/)
      assert.equal(await d('extResults').isVisible(),false)
      await p.evaluate(()=>testHost.blockedIdentity=false)
      await d('readExt').click();await yes()
      await wait(d('extResults'),/cubic/)
      await p.evaluate(()=>testHost.denied=true)
      await d('readNear').click()
      await wait(root.locator('#status'),/失效/)
      assert.equal(await d('nearData').isVisible(),false)
      assert.equal(await d('extResults').isVisible(),false)
    }else if(id==='state'){
      await details('resources')
      if(profile==='415')assert.match(await t(d('batteryData')),/已运行—/)
      else assert.match(await t(d('batteryData')),/1 天/)
      await details('control');await d('readSettings').click();await d('ledBtn').waitFor({state:'visible'})
      await d('ledBtn').click();await no()
      assert.equal((await stats()).calls.filter(x=>x[0]==='POST').length,0)
      await d('ledBtn').click()
      // Synthetic click must not grant a device change.
      await root.locator('[data-answer=yes]').evaluate(e=>e.click())
      assert.ok(await root.locator('#box').isVisible())
      await yes();await wait(d('switchMsg'),/回读为/)
      assert.equal(await t(d('ledVal')),'开')
      await p.evaluate(()=>testHost.pauseSign=true)
      await d('perfBtn').click();await yes();await p.waitForFunction(()=>!!testHost.releaseSign)
      await press('fold')
      await p.evaluate(()=>testHost.releaseSign())
      await p.waitForTimeout(70);await press('fold')
      assert.equal((await stats()).calls.filter(x=>x[0]==='POST').length,1)
      assert.ok(!await p.evaluate(()=>testHost.perf))
      await wait(d('switchMsg'),/撤回|重新读取/)
      await p.evaluate(()=>{testHost.pauseSign=false})
      await d('readSettings').click();await d('perfBtn').waitFor({state:'visible'})
      await p.evaluate(()=>{testHost.pauseSession=true})
      await d('perfBtn').click();await yes()
      await p.waitForFunction(()=>!!testHost.releaseSession)
      await p.evaluate(()=>{testHost.headers.authorization='OTHER-SESSION';testHost.releaseSession()})
      await wait(root.locator('#status'),/失效/)
      assert.equal((await stats()).calls.filter(x=>x[0]==='POST').length,1)
    }else if(id==='tools'){
      await d('adb').click();await wait(d('wireless'),/宿主报就绪/)
      await d('conn').click();await wait(d('connInfo'),/54/)
      await d('usb').click();await wait(d('usbInfo'),/480/)
      await details('usbPanel');await d('usbReadFlags').click();await yes()
      await wait(d('usbStatus'),/配置不同/)
      const c=await stats()
      assert.equal(c.calls.filter(v=>v[1].includes('adb_')&&v[0]!=='GET').length,0)
    }else if(id==='traffic'){
      const view=k=>root.locator('[data-tr-view='+k+']:visible').click()
      await view('stations');await x('stationsRead').click();await yes()
      await x('stationsOut').waitFor({state:'visible'})
      assert.doesNotMatch(await t(x('stationsRows')),/192\.0|synthetic/)
      await view('usage');await x('usageRead').click();await yes();await wait(x('usageCaveat'),/未返回/)
      await view('legacy');await x('legacyKind').selectOption('engine')
      await x('legacyRead').click();await no()
      assert.equal((await stats()).calls.filter(v=>v[0]==='POST').length,0)
      await x('legacyRead').click();await yes();await wait(x('legacyTitle'),/引擎快照/)
      const c=await stats();assert.equal(c.calls.filter(v=>v[0]==='POST').length,1)
      await view('stations')
      await x('stationsReveal').click();await yes()
      await wait(x('stationsRows'),/synthetic/)
      await press('pause')
      const callsAtPause=c.calls.length
      await p.evaluate(()=>{delete testHost.store.kano_sms_pwd})
      await wait(root.locator('#status'),/可信|登录/)
      assert.doesNotMatch(await t(x('stationsRows')),/synthetic|192\.0/)
      assert.equal((await stats()).calls.length,callsAtPause)
      assert.ok(c.calls.every(v=>v[0]!=='POST'||v[1]==='/api/user_shell'))
    }
    const verified=await stats()
    assert.deepEqual(verified.violations,[])
    assert.doesNotMatch(verified.storage,/AUTH-TEST|E2E-COOKIE|synthetic|192\.0\.2\./)
    assert.doesNotMatch(await root.locator('section.ql').innerText(),/AUTH-TEST|E2E-COOKIE/)
    await env.check(p)
    results.push({profile,id,mockedCalls:verified.calls.length})
    console.log('PASS synthetic host contract',profile,id)
   }catch(e){
     const info=await stats()
     console.error('Failed',profile,id,info.calls.slice(-5),info.violations)
     console.error((await root.locator('.ql').innerText()).slice(0,510))
     await p.screenshot({path:'qa/host-error.png'})
     throw e
   }finally{await p.close()}
  }
 }
 assert.equal(results.length,2*plugins.length)
 fs.writeFileSync('qa/host.json',JSON.stringify({results,external:env.attempts,errors:env.failures,device:false},null,2)+'\n')
 console.log('All network APIs were local fakes. Actual requests 0.')
}finally{await browser.close()}
