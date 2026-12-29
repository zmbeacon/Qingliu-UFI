// Host engineering fixtures. There is no network or process transport in these tests.
import test from 'node:test'
import assert from 'node:assert/strict'
import {makeHost,usageRange,isLanPage,markedSession,usbFields,connFields,stationFields} from '../src/host.mjs'
import {appReadout,appUsbReadout,terminalReadout,parseReadout,trafficReadCommand,unwrapOrdinary,parseTrafficResult} from '../src/device-read.mjs'
const json=(v,status=200)=>new Response(JSON.stringify(v),{status})
const privateUI=()=>{const w={location:{protocol:'http:',hostname:'10.20.30.40',port:'2333',origin:'http://10.20.30.40:2333'}};w.top=w;return w}
test('只能在顶层、已知端口、私有 IPv4 的 UFI 页面启用适配器',()=>{
 const w=privateUI();assert.ok(isLanPage(w))
 for(const hostname of ['192.0.2.1','198.51.100.42','203.0.113.19','10.20.30.256','10.1.2','router.invalid','10.2.3.001','10.0.0.1.invalid','2001:db8::1']){
  w.location.hostname=hostname;assert.equal(isLanPage(w),false)
 }
 for(const hostname of ['172.16.2.3','172.31.2.3','192.168.20.3']){
  w.location.hostname=hostname;assert.ok(isLanPage(w))
 }
 w.location.port='80';assert.equal(isLanPage(w),false)
 w.location.port='2333';w.top={};assert.equal(isLanPage(w),false)
})
test('手动日账使用本地日历，拒绝倒序、重复日期、非法日期、未来和超过 90 天',async()=>{
 const [start,end]=usageRange('2024-02-29','2024-02-29')
 assert.equal(new Date(start).getHours(),0);assert.equal(new Date(end).getHours(),23)
 for(const [a,b] of [['2024-03-01','2024-02-29'],['2023-02-29','2024-03-01'],['2024-01-01','2024-04-01'],['2099-01-01','2099-01-01'],['2024-02-29?','2024-02-29']])assert.throws(()=>usageRange(a,b))
 let items=[{date:'2024-02-29',usage:'0',extra:'private'}]
 const api=makeHost('traffic',{logged:()=>true,visible:()=>true},{request:async()=>json({result:'success',usage:items})})
 const get=()=>api.readUsage('2024-02-29','2024-02-29')
 assert.deepEqual(await get(),[{date:'2024-02-29',usage:'0'}])
 items.push(items[0]);await assert.rejects(get())
 items=[{date:'2024-02-28',usage:'1'}];await assert.rejects(get())
})
test('接入名单只保留必要字段，拒绝过多条目，USB 不返回产品、序列号或路径',()=>{
 const data={station_list:[{hostname:'a',mac_addr:'aa',address:'secret'}],lan_station_list:[],devices:[{hostname:'b',mac:'b',unused:'secret'}],serial:'secret'}
 assert.doesNotMatch(JSON.stringify(stationFields(data)),/secret/)
 for(const o of [null,{}, {station_list:[null]}, {station_list:Array(1100).fill({})}])assert.throws(()=>stationFields(o))
 assert.deepEqual(usbFields({maxSpeed:0,details:{typec_mode:'host',gadget_speed:'USB 3.0 (5Gbps)',devices:[{product:'secret',speed:480}]}}),{maxSpeed:null,role:'host',speed:'USB 3.0 (5Gbps)',devices:[480]})
})
test('连接数 -1 为未知，没有权限不显示为零',()=>{
 const a=connFields({result:'success',data:{tcp:'0',tcp6:'-1',unix:8}})
 assert.equal(a.tcp,0);assert.equal(a.tcp6,null);assert.equal(a.unix,8)
 assert.throws(()=>connFields({result:'success',data:{tcp:'-1'}}))
})
test('应用和终端只读记录分源，识别射频标记、窗口、内核和策略，拒绝伪造和未知项',()=>{
 const sample='QL2-SHELL-2\nrf=0\ncc=cubic\navailable=cubic reno\nwindow=1\nrmem=4096 1048576 4194304\ncpu0.online=1\ncpu0.cur=925000\ncpu0.policies=powersave schedutil\nQL2-END'
 const info=parseReadout(sample)
 assert.equal(info.radio.rf,false);assert.equal(info.cores[0].cur,925000)
 assert.deepEqual(info.radio.available,['cubic','reno'])
 assert.deepEqual(info.radio.rmem,[4096,1048576,4194304])
 for(const x of [sample.replace('SHELL','APP'),sample.replace('rf=0','rf=0\nrf=1'),sample.replace('rf=0','extra=private'),sample.replace('END',''),sample.replace('cc=cubic','cpu9.cur=123'), 'QL2-SHELL-2\nrf=null\nQL2-END','QL2-DENIED','a'.repeat(33000)])assert.throws(()=>parseReadout(x))
})
test('普通应用命令模板不接受用户参数或调用其他权限，终端只读模板仅接受 UID 2000',()=>{
 const s=terminalReadout()
 assert.match(s,/id -u\)" = 2000/);assert.match(s,/QL2-SHELL-2/)
 for(const val of [s,appUsbReadout(),appReadout('cpu'),appReadout('radio'),...['engine','stats','daily','snapshots'].map(trafficReadCommand)]){
  assert.doesNotMatch(val.replaceAll('*,adb,*)','*FLAG*)'),/\b(?:adb|su|root|chmod|install|reboot|kill|rm|mv|curl|wget|service|start|stop|sendat|FOTA|OTA|netcat|nc|tee|dd|touch|setprop|pm|am|mount|chown)\b|settings put|[0-9]?\s*>>(?!\s*\/dev\/null)/i)
  if(val!==s)assert.match(val,/^u=\(\$|^u=\$\(\/system\/bin\/id -u\)/)
 }
 for (const invalid of ['__proto__','all','',{},'engine; test','../abc','constructor']) {
  assert.throws(()=>trafficReadCommand(invalid));assert.throws(()=>appReadout(invalid))
 }
})
test('流量文件结果必须带完整头尾和大小，拒绝非普通身份、坏响应以及读取中断',()=>{
 const payload='{"name":"练习"}'
 const n=new TextEncoder().encode(payload).length
 const response={result:{done:true,content:'QL2-FILE-2 1700000000 '+n+'\n'+payload+'\nQL2-END'}}
 assert.deepEqual(parseTrafficResult(unwrapOrdinary(response)),{text:payload,mtime:1700000000000})
 for(const v of [{result:{done:false,content:'abc'}},{result:{done:true,content:'QL2-DENIED'}},{result:{done:true}},{error:'SECRET'}])assert.throws(()=>unwrapOrdinary(v))
 for(const t of [payload,response.result.content.slice(0,-5),response.result.content.replace(payload,payload+'x')])assert.throws(()=>parseTrafficResult(t))
})
test('各插件的主动能力互相隔离，初始化、未登录、不可见时零调用',async()=>{
 let calls=0,login=false,view=true
 const stub={request:()=>{calls++;return json({})}}
 const api=k=>makeHost(k,{logged:()=>login,visible:()=>view},stub)
 assert.equal(api('traffic').changeSetting,undefined);assert.equal(api('tools').readTrafficFile,undefined);assert.equal(api('network').readUsage,undefined)
 assert.equal(api('state').readRadio,undefined);assert.equal(api('network').changeSetting,undefined)
 await assert.rejects(api('traffic').readStations())
 login=true;view=false;await assert.rejects(api('network').readExtended())
 assert.equal(calls,0)
})
test('只读 ADB 标记保留未知值，不能用无线偏好推断连接',async()=>{
 const ops=[],kit=makeHost('tools',{logged:()=>true,visible:()=>true},{request:async(p,b)=>{assert.equal(b,null);ops.push(p);return p.endsWith('alive')?json({result:'true'}):json({enabled:false})}})
 assert.deepEqual(await kit.readAdb(),{active:true,automatic:false})
 assert.deepEqual(ops,['/api/adb_alive','/api/adb_wifi_setting'])
})
test('开关提交前先比对，提交后回读，状态冲突/缺项不会发出写入',async()=>{
 const events=[];let led=false
 const kit=makeHost('state',{logged:()=>true,visible:()=>true},{request:async()=>{events.push('r');return json({indicator_light_switch:led})},setting:async f=>{events.push(f);led=true;return json({result:'success'})}})
 await assert.rejects(kit.changeSetting('led',true))
 await assert.rejects(kit.changeSetting('perf',false))
 assert.deepEqual(events,['r','r'])
 assert.equal((await kit.changeSetting('led',false)).led,true)
 assert.deepEqual(events.slice(2),['r',{goformId:'INDICATOR_LIGHT_SETTING',indicator_light_switch:'1'},'r'])
 await assert.rejects(kit.changeSetting('other',true))
})
test('提交不重复，回读不符时返回未知而非成功，退场后丢弃迟到回复',async()=>{
 let sent=0,finish
 const app=makeHost('state',{logged:()=>true,visible:()=>true},{request:async()=>json({performance_mode:'0'}),setting:()=>new Promise(resolve=>{sent++;finish=()=>resolve(json({result:'success'}))})})
 const attempt=app.changeSetting('perf',false)
 while(!finish)await new Promise(r=>setImmediate(r))
 await assert.rejects(app.changeSetting('perf',false))
 finish();await assert.rejects(attempt,/未能确认/);assert.equal(sent,1)
 const second=app.changeSetting('perf',false)
 app.cancel();await assert.rejects(second);assert.equal(sent,1)
})
test('超限、重定向、未认证、格式错误和活动响应流取消均不泄漏返回文本',async()=>{
 let cancelled=0, invalid=0,current,opened=false
 const kit=makeHost('tools',{logged:()=>true,visible:()=>true,invalidate:()=>{invalid++}},{request:async()=>current})
 for(const result of [json({error:'SECRET'}),json({text:'SECRET'},401),{ok:true,redirected:true},new Response('bad SECRET'),new Response('x'.repeat(787000))]){
    current=result;await assert.rejects(kit.readUsb(),err=>!err.message.includes('SECRET'))
 }
 assert.equal(invalid,1)
 current=new Response(new ReadableStream({start(){opened=true},cancel(){cancelled++}}))
 const action=kit.readUsb();await new Promise(r=>setImmediate(r));assert.ok(opened)
 kit.cancel();await assert.rejects(action);assert.equal(cancelled,1)
})
test('模拟普通宿主会话，过期缓存、晚到授权均不能触发设备设置',async t=>{
 const prior={}
 const win=privateUI();let calls=[],grant;let status='no'
 const fake={
   common_headers:{authorization:'session-a'},window:win,document:{baseURI:win.location.origin+'/',getElementById:()=>null},KANO_baseURL:'/api',KANO_COOKIE:'demo-session',
   localStorage:{kano_sms_pwd:true},processAD:()=>new Promise(resolve=>{grant=resolve}),
   mockRequest:async(path,options)=>{
    calls.push([path,options.method,options.redirect])
    if(path.includes('cmd=loginfo'))return json({loginfo:status})
    if(path.includes('performance_mode'))return json({performance_mode:'0'})
    throw Error('unexpected')
   }
 }
 win.fetch=fake.mockRequest
 for(const k of Object.keys(fake)){prior[k]=Object.getOwnPropertyDescriptor(globalThis,k);Object.defineProperty(globalThis,k,{value:fake[k],configurable:true,writable:true})}
 t.after(()=>{for(const k of Object.keys(fake)){if(prior[k]===undefined)delete globalThis[k];else Object.defineProperty(globalThis,k,prior[k])}})
 const kit=makeHost('state',{logged:()=>true,visible:()=>true})
 assert.ok(markedSession())
 await assert.rejects(kit.changeSetting('perf',false));assert.equal(calls.length,1)
 status='ok'
 const pending=kit.changeSetting('perf',false)
 for(let n=0;n<30&&!grant;n++)await new Promise(r=>setImmediate(r))
 assert.equal(typeof grant,'function')
 kit.cancel();grant('synthetic');await assert.rejects(pending)
 await new Promise(r=>setImmediate(r));assert.ok(calls.every(row=>row[1]==='GET'&&row[2]==='error'))
 delete globalThis.localStorage.kano_sms_pwd
 assert.equal(markedSession(),false)
 const count=calls.length;await assert.rejects(kit.readSwitches());assert.equal(calls.length,count)
})
