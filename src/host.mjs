// A single, closed set of UFI contracts. Nothing here logs in, reconnects ADB,
// opens an advanced dialog, refreshes the host page or polls a service.
import {appReadout,appUsbReadout,parseReadout,trafficReadCommand,parseTrafficResult,unwrapOrdinary} from './device-read.mjs'
export const isLanPage=(win)=>{
  try{
    const loc=win.location, nums=loc.hostname.split('.').map(Number)
    return win===win.top && /^https?:$/.test(loc.protocol) && loc.port==='2333' &&
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(loc.hostname) && nums.join('.')===loc.hostname &&
      nums.every(v=>v>=0&&v<=255) && (nums[0]===10 || nums[0]===172&&nums[1]>=16&&nums[1]<=31 || nums[0]===192&&nums[1]===168)
  }catch{return false}
}
const deny=message=>{throw Error(message)}
const object=v=>v!==null && typeof v==='object' && !Array.isArray(v)
const yesno=v=>v===true||v===1||v==='1'||v==='true'?true:v===false||v===0||v==='0'||v==='false'?false:null
const uint=v=>(typeof v==='string'?/^\d{1,15}$/.test(v):Number.isSafeInteger(v)&&v>=0)?Number(v):null
function strictDay(day) {
  if(typeof day!=='string'||!/^20\d\d-\d\d-\d\d$/.test(day))return null
  const [y,m,d]=day.split('-').map(Number)
  const date=new Date(y,m-1,d)
  return date.getFullYear()===y&&date.getMonth()===m-1&&date.getDate()===d?date:null
}
export function usageRange(a,b,now=new Date()) {
  const start=strictDay(a),end=strictDay(b)
  if(!start||!end||end<start||end>now||Math.round((end-start)/86400000)>89)deny('请选择不含未来日期的 1 至 90 个自然日。')
  end.setHours(23,59,59,999)
  return [start.getTime(),end.getTime()]
}
function select(o,fields) {
  const out={}
  for(const k of fields)if(o&&Object.hasOwn(o,k)){
    const v=o[k]
    if(typeof v==='string'&&v.length<=260||typeof v==='number'&&Number.isFinite(v)||typeof v==='boolean')out[k]=v
  }
  return out
}
function list(a,fields,max=1024) {
  if(a===undefined||a===null)return undefined
  if(!Array.isArray(a)||a.length>max||a.some(x=>!object(x)))deny('宿主返回的列表格式不匹配或超长。')
  return a.map(o=>select(o,fields))
}
export function stationFields(json){
  if(!object(json)||![json.station_list,json.lan_station_list].some(Array.isArray))deny('宿主没有提供接入列表。')
  const fields=['hostname','mac_addr','ip_addr']
  return {station_list:list(json.station_list,fields),lan_station_list:list(json.lan_station_list,fields),devices:list(json.devices,['mac','hostname'])}
}
export function connFields(json) {
  if(json?.result!=='success'||!object(json.data))deny('宿主没有提供连接统计。')
  const out={}
  for(const k of ['tcp','tcp_active','tcp_other','udp','tcp6','udp6','unix'])out[k]=uint(json.data[k])
  if(Object.values(out).every(v=>v===null))deny('当前权限无法读取连接数。')
  return out
}
export function usbFields(json) {
  if(!object(json?.details))deny('没有取得有效 USB 接口资料。')
  const {typec_mode,gadget_speed,devices}=json.details
  const speed=typeof gadget_speed==='string'&&/^(?:USB [1-3]\.[0-2] \([\d.]+[MG]bps\)|(?:low|full|high|super)-speed(?:-plus)?)$/.test(gadget_speed)?gadget_speed:null
  return {maxSpeed:uint(json.maxSpeed)||null,role:['host','gadget'].includes(typec_mode)?typec_mode:null,speed,
    devices:list(devices,['speed'],128)?.map(o=>uint(o.speed)||null)}
}
function release(response){
  try{response?.body?.cancel?.().catch(()=>{})}catch{}
}
async function jsonResponse(r,limit,signal) {
  if(signal.aborted){ release(r);deny('已取消。') }
  if(!r||r.status===401||r.status===403){release(r);deny('登录过期或接口拒绝访问。')}
  if(!r.ok||r.redirected){release(r);deny('接口不可用或响应被拒绝。')}
  if(Number(r.headers?.get?.('content-length')||0)>limit){release(r);deny('返回内容过大。')}
  let body=''
  if(!r.body?.getReader)deny('当前浏览器不支持安全读取此响应。')
  const reader=r.body.getReader(),codec=new TextDecoder('utf-8',{fatal:true})
  const cancelStream=()=>{try{reader.cancel().catch(()=>{})}catch{}}
  signal.addEventListener('abort',cancelStream,{once:true})
  try{
    for(let n=0;;){
      const {value,done}=await reader.read()
      if(signal.aborted)deny('读取已取消。')
      if(done)break
      if((n+=value.byteLength)>limit){reader.cancel().catch(()=>{});deny('返回内容过大。')}
      body+=codec.decode(value,{stream:true})
    }
    body+=codec.decode()
  }catch(e){cancelStream();throw e}finally{signal.removeEventListener('abort',cancelStream);reader.releaseLock()}
  let o
  try{o=JSON.parse(body)}catch{deny('宿主返回的内容无法识别。')}
  if(!object(o)||o.error||o.result==='failure'||o.result==='fail')deny('当前权限或接口不支持此次操作。')
  return o
}
export function markedSession(){
  try{
    const has=k=>Object.prototype.hasOwnProperty.call(localStorage,k)
    if(!has('kano_sms_pwd')||typeof isNeedToken!=='undefined'&&isNeedToken&&!has('kano_sms_token'))return false
    const login=document.getElementById('tokenModal')
    return !(login&&login.getClientRects().length&&getComputedStyle(login).visibility!=='hidden')
  }catch{return false}
}
function hostReady(){
  try{
    if(!isLanPage(window)||!markedSession()||typeof KANO_baseURL!=='string'||typeof window.fetch!=='function'||typeof common_headers!=='object'||!common_headers)return false
    const base=new URL(KANO_baseURL,document.baseURI)
    return base.href===window.location.origin+'/api' && new URL('/api',document.baseURI).origin===window.location.origin
  }catch{return false}
}
function sessionBound(){
  // Lifetime is limited to the read/commit transaction, never persisted or returned to the UI.
  if(!hostReady()||typeof KANO_COOKIE!=='string'||!KANO_COOKIE)return ()=>false
  const session=KANO_COOKIE,credential=common_headers.authorization
  return ()=>hostReady()&&typeof KANO_COOKIE==='string'&&session===KANO_COOKIE&&common_headers.authorization===credential
}
function nativeReader(path,options,signal) {
  // UFI 4.1.5 fetchWithTimeout replaces caller headers. Use the authenticated
  // same-origin host fetch wrapper, preserving the host's own session and signature logic.
  if(!hostReady()||signal.aborted)deny('普通 UFI 会话不可用。请用已保存的资料，不要打开高级功能。')
  const route=path.split('?')[0]
  const reads=['/api/goform/goform_get_cmd_process'],posts=['/api/user_shell']
  if(typeof __QL_GROUP__==='undefined'||__QL_GROUP__==='tools')reads.push('/api/connInfo','/api/usb_status','/api/adb_alive','/api/adb_wifi_setting')
  if(typeof __QL_GROUP__==='undefined'||__QL_GROUP__==='traffic')reads.push('/api/cellularUsage')
  if(typeof __QL_GROUP__==='undefined'||__QL_GROUP__==='state')posts.push('/api/goform/goform_set_cmd_process')
  if(options.method==='GET'?!reads.includes(route):options.method!=='POST'||!posts.includes(route))deny('未知宿主操作。')
  const target=new URL(path,document.baseURI)
  if(target.origin!==window.location.origin||target.pathname!==route||target.username||target.password||target.hash)deny('不是预期的 UFI 来源。')
  const headers=new Headers(options.headers||{})
  if(common_headers.authorization)headers.set('authorization',common_headers.authorization)
  if(!route.startsWith('/api/goform/'))headers.delete('kano-cookie')
  return window.fetch(path,{...options,signal,headers,mode:'same-origin',redirect:'error',credentials:'same-origin',referrerPolicy:'no-referrer'})
}
function checkSession(signal){
  if(!hostReady()||typeof KANO_COOKIE!=='string'||!KANO_COOKIE)deny('当前宿主无有效会话。')
  return nativeReader('/api/goform/goform_get_cmd_process?isTest=false&cmd=loginfo&_='+Date.now(),
    {method:'GET',headers:{'kano-cookie':KANO_COOKIE},cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',credentials:'same-origin'},signal)
}
async function nativeSetting(form,allowed,signal){
  // Let the host authenticate its own form. Never retrieve stored passwords or sign a request locally.
  if(!hostReady()||typeof processAD!=='function'||typeof KANO_COOKIE!=='string'||!KANO_COOKIE||!allowed())
    deny('没有可用的原厂会话。未重新登录。')
  const active=KANO_COOKIE
  const ad=await processAD(active)
  if(!allowed()||!hostReady()||active!==KANO_COOKIE||typeof ad!=='string'||!ad||ad.length>256)deny('会话失效，已取消提交。')
  const data=new URLSearchParams({...form,isTest:'false',AD:ad})
  return nativeReader('/api/goform/goform_set_cmd_process',{
    method:'POST',body:data,cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',credentials:'same-origin',
    headers:{'Content-Type':'application/x-www-form-urlencoded','kano-cookie':active}
  },signal)
}
export const fields={
  radio:'net_select,lte_band_lock,nr_band_lock,neighbor_cell_info,locked_cell_info',
  stations:'station_list,lan_station_list,hostNameList',
  switches:'performance_mode,indicator_light_switch'
}
const formFor=(key,value)=>{
  if(typeof value!=='boolean')deny('普通设置值错误。')
  const v=value?'1':'0'
  if(key==='led')return {goformId:'INDICATOR_LIGHT_SETTING',indicator_light_switch:v}
  if(key==='perf')return {goformId:'PERFORMANCE_MODE_SETTING',performance_mode:v}
  deny('不支持此操作。')
}
function identityState(json) {
  return {led:yesno(json.indicator_light_switch),perf:yesno(json.performance_mode)}
}
const calendar=(json,a,b)=>{
  const seen=new Set()
  if(json.result!=='success'||!Array.isArray(json.usage)||json.usage.length>92)deny('没有取得可核对的按日记录。')
  return json.usage.map(item=>{
    const usage=uint(item?.usage)
    if(!strictDay(item?.date)||usage===null||item.date<a||item.date>b||seen.has(item.date))deny('日历记录重复或超出范围，请核对时区。')
    seen.add(item.date)
    return {date:item.date,usage:String(usage)}
  })
}
export function makeHost(group,access,stub=null) {
  // The stub is supplied only by the file:/about: demonstration wrapper.
  const simulation=!!stub
  const permitted=()=>access.logged()&&access.visible()
  let generation=0,writing=false
  const pending=new Set()
  function cancel(){generation++;for(const ctl of pending)ctl.abort();pending.clear()}
  const safeRead=async (call,large=false,write=false)=>{
    if(!permitted())deny('当前没有可用的登录会话，未发起操作。')
    const before=generation,limit=large?2300000:786432
    let timer
    const controller=new AbortController(),signal=controller.signal
    pending.add(controller)
    const same=simulation?()=>true:sessionBound()
    const current=()=>!signal.aborted&&before===generation&&permitted()
    const allowed=()=>current()&&same()
    const doIt=async()=>{
      try{
        if(!simulation){
          if(!allowed())deny('当前会话无效。')
          const response=await checkSession(signal)
          if((response.status===401||response.status===403)&&allowed())access.invalidate?.()
          const session=await jsonResponse(response,4096,signal)
          if(!same()||session.loginfo!=='ok'){
            if(current())access.invalidate?.()
            deny('无法确认已登录。')
          }
        }
        if(!allowed())deny('请求不再有效。')
        const raw=await call(allowed,signal)
        if(!allowed()){release(raw);if(current())access.invalidate?.();deny('请求过期。')}
        if(raw?.status===401||raw?.status===403)access.invalidate?.()
        return await jsonResponse(raw,limit,signal)
      }catch{
        deny(write?'未确认提交结果。请重新读取状态，不要重复提交。':'未读到所需数据。可能未授权、接口不兼容或连接中断。')
      }
    }
    try{
      const value=await Promise.race([doIt(),new Promise((_,reject)=>{
        signal.addEventListener('abort',()=>reject(Error(write?'已离开，提交结果未知。请先重新读取。':'操作已取消，原数据未替换。')),{once:true})
        timer=setTimeout(()=>{reject(Error(write?'提交超时，结果未知。请先重新读取。':'单次读取超时，没有继续尝试。'));controller.abort()},large?15000:12000)
      })])
      if(!allowed()){if(current())access.invalidate?.();deny('会话已改变，已忽略返回结果。')}
      return value
    }finally{clearTimeout(timer);pending.delete(controller)}
  }
  const read=(path,body=null,large=false)=>safeRead((allowed,signal)=>{
    if(simulation)return stub.request(path,body)
    const opts={method:body?'POST':'GET',redirect:'error',cache:'no-store',credentials:'same-origin',referrerPolicy:'no-referrer'}
    if(body){opts.body=JSON.stringify(body);opts.headers={'Content-Type':'application/json'}}
    else if(path.startsWith('/api/goform/goform_get_cmd_process?')&&typeof KANO_COOKIE==='string'&&KANO_COOKIE)opts.headers={'kano-cookie':KANO_COOKIE}
    return nativeReader(path,opts,signal)
  },large)
  const query=typeof __QL_GROUP__!=='undefined'&&__QL_GROUP__==='tools'?null:cmd=>read('/api/goform/goform_get_cmd_process?'+new URLSearchParams({isTest:'false',multi_data:'1',cmd,_:String(Date.now())}))
  const ordinary=async(command,large=false)=>unwrapOrdinary(await read('/api/user_shell',{command},large))
  const api={simulation,cancel,isLoggedIn:access.logged}
  if((typeof __QL_GROUP__==='undefined'||__QL_GROUP__==='network'||__QL_GROUP__==='state')&&(group==='network'||group==='state')){
    const section=group==='network'?'radio':'cpu'
    api.readExtended=async()=>parseReadout(await ordinary(appReadout(section)),'app')
  }
  if((typeof __QL_GROUP__==='undefined'||__QL_GROUP__==='network')&&group==='network'){
    api.readRadio=async()=>{
      const o=await query(fields.radio)
      const v={...select(o,['net_select','lte_band_lock','nr_band_lock']),
        neighbors:list(o.neighbor_cell_info,['band','earfcn','pci','rsrp','rsrq','sinr'],160),
        locked:list(o.locked_cell_info,['earfcn','pci','rat'],160)}
      if(!Object.values(v).some(x=>x!==undefined))deny('当前 UFI 未返回无线列表。')
      return v
    }
  }
  if((typeof __QL_GROUP__==='undefined'||__QL_GROUP__==='tools')&&group==='tools'){
    api.readUsbFlags=async()=>parseReadout(await ordinary(appUsbReadout()),'app').usb
    api.readConnections=async()=>connFields(await read('/api/connInfo'))
    api.readUsb=async()=>usbFields(await read('/api/usb_status'))
    api.readAdb=async()=>{
      const [a,b]=await Promise.allSettled([read('/api/adb_alive'),read('/api/adb_wifi_setting')])
      const active=yesno(a.value?.result),automatic=yesno(b.value?.enabled)
      if(active===null&&automatic===null)deny('没有可用的调试状态字段。不会尝试开启调试。')
      return {active,automatic}
    }
  }
  if((typeof __QL_GROUP__==='undefined'||__QL_GROUP__==='state')&&group==='state'){
    api.readSwitches=async()=>identityState(await query(fields.switches))
    api.changeSetting=async(key,prior)=>{
      if(writing||typeof prior!=='boolean')deny('状态不明或已有操作进行中。')
      const form=formFor(key,!prior),before=generation,same=simulation?()=>true:sessionBound()
      writing=true
      try{
        const fresh=await api.readSwitches()
        if(before!==generation||!permitted()||!same()||fresh[key]!==prior)deny('设置已经变化或无法确认。未提交，请重新读取。')
        const result=await safeRead((allowed,signal)=>simulation?stub.setting(form):nativeSetting(form,()=>same()&&allowed(),signal),false,true)
        if(result.result!=='success'||before!==generation||!same())deny('宿主未明确接受操作，请重新读取状态。')
        try{
          const check=await api.readSwitches()
          if(check[key]===!prior&&before===generation&&same())return check
        }catch{}
        deny('已提交，但回读未能确认新值。请勿连续切换。')
      }finally{writing=false}
    }
  }
  if((typeof __QL_GROUP__==='undefined'||__QL_GROUP__==='traffic')&&group==='traffic'){
    api.readStations=async()=>stationFields(await query(fields.stations))
    api.readUsage=async(a,b)=>{
      const [startTime,endTime]=usageRange(a,b)
      return calendar(await read('/api/cellularUsage?'+new URLSearchParams({startTime,endTime,method:'date-range'})),a,b)
    }
    api.readTrafficFile=async kind=>parseTrafficResult(await ordinary(trafficReadCommand(kind),true))
  }
  return api
}
