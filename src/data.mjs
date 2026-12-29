// 仅从宿主的既有内存对象逐字段读取。绝不枚举或保留整份原始响应。
const hasIndicator=typeof __QL_GROUP__==='undefined'||__QL_GROUP__==='state'
const standardLight=hasIndicator?{midHue:'amber',highHue:'red'}:{}
const validHue=(value,fallback)=>['amber','blue','red','bw','rw','rb'].includes(value)?value:fallback
export const DEFAULTS=Object.freeze({pro:false,period:5,budget:0,alarm:false,heat:65,mid:55,ram:90,retain:false,pulse:false,...standardLight})
export function preferences(obj) {
  const p = obj && typeof obj==='object' ? obj : {}
  const bound = (k,lo,hi) => Number.isFinite(p[k]) && p[k]>=lo && p[k]<=hi ? p[k] : DEFAULTS[k]
  return Object.freeze({pro:p.pro===true,period:[2,5,10,30].includes(p.period)?p.period:5,
    budget:bound('budget',0,1e6),alarm:p.alarm===true, heat:bound('heat',35,100),mid:Math.min(bound('mid',25,95),bound('heat',35,100)-1),ram:bound('ram',50,100),retain:p.retain===true,pulse:p.pulse===true,
    ...(hasIndicator?{midHue:validHue(p.midHue,'amber'),highHue:validHue(p.highHue,'red')}:{})})
}
export function numberIn(v,min=0,max=Number.MAX_SAFE_INTEGER) {
  if (typeof v==='string') {
    v=v.trim()
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(v) || v.length>30) return null
    v=Number(v)
  }
  return Number.isFinite(v) && v>=min && v<=max ? v : null
}
function key(obj,k) {
  try {return obj && Object.prototype.hasOwnProperty.call(obj,k) ? obj[k] : undefined} catch {return undefined}
}
const text=(v,pattern=/^[\w .-]{1,64}$/) => {
  if(typeof v==='number' && Number.isFinite(v)) v=String(v)
  if(typeof v!=='string' || !pattern.test(v.trim()) || /^(?:unknown|undefined|null|n\/a|none|[-.]+)$/i.test(v.trim()))return null
  return v.trim()
}
const bool01=v=>v===1||v==='1'||v===true?true:v===0||v==='0'||v===false?false:null
function readBand(value,standard) {
  const v=text(value,/^[nNbB]?\d{1,3}(?:[+,/ ][nNbB]?\d{1,3}){0,4}$/)
  if (!v) return null
  const list=v.split(/[+,/ ]/)
  if(list.some(x=>!numberIn(x.replace(/^[nNbB]/,''),1,511)))return null
  return list.map(x=>standard+x.replace(/^[nNbB]/,'')).join(' + ')
}
function cores(raw,loads) {
  const values=[]
  for(let i=0;i<32;i++) {
    const item=key(raw,'cpu'+i)
    const load=numberIn(key(loads,'cpu'+i),0,100)
    if((!item||typeof item!=='object')&&load===null)continue
    const cur=numberIn(key(item,'cur'),1),max=numberIn(key(item,'max'),1)
    values.push({id:i,cur,max,load,pct:cur!==null&&max!==null&&cur<=max?Math.round(100*cur/max):null})
  }
  return values
}
function zones(data){
  if(!Array.isArray(data))return []
  const valid=[]
  for(let i=0;i<Math.min(64,data.length);i++){
    const row=key(data,i), temp=numberIn(key(row,'temp'),0,124000)
    const name=text(key(row,'type'),/^[A-Za-z0-9_. +()-]{1,44}$/)
    if(temp!==null)valid.push({name:name||'温区 '+(i+1),temp:temp/1000})
  }
  return valid.sort((a,b)=>b.temp-a.temp)
}
export function readOnlySnapshot(host) {
  const kind=key(host,'loginfo')
  let status=!host||typeof host!=='object'?'absent':kind==='ok'?'ok':kind==null||kind===''?'unknown':'locked'
  const obj=status==='ok'?host:null
  const get=k=>key(obj,k)
  const n=(k,a,b)=>numberIn(get(k),a,b)
  const nt=text(get('network_type'))?.toUpperCase()
  const network=['20','5G','NR','NR5G','5G NSA','5G SA'].includes(nt)?'5G':['13','4G','LTE','LTE-A','4G+'].includes(nt)?'4G':null
  const readRadio=(power,ratio,quality,bands,pre)=>({
    power:n(power,-156,-30),snr:n(ratio,-40,60),quality:n(quality,-45,10),band:readBand(get(bands),pre)
  })
  const g5=readRadio('Z5g_rsrp','Nr_snr','nr_rsrq','Nr_bands','N')
  const g4=readRadio('lte_rsrp','Lte_snr','lte_rsrq','Lte_bands','B')
  const chosen=network==='5G'?g5:network==='4G'?g4:null
  const temp=n('cpu_temp',1000,160000)
  const date=k=>text(get(k),/^[\d :./-]{4,28}$/)
  const memf=k=>numberIn(key(get('memInfo'),k),0,2**36)
  const data={
    network,g5,g4,power:chosen?.power??null,snr:chosen?.snr??null,quality:chosen?.quality??null,band:chosen?.band??null,
    temp:temp===null?null:temp/1000, cpu:n('cpu_usage',0,100),
    mem:n('mem_usage',0,100)??numberIn(key(get('memInfo'),'mem_usage_percent'),0,100),
    cores:cores(get('cpuFreqInfo'),get('cpuUsageInfo')), zones:zones(get('cpu_temp_list')),
    physical:{total:memf('mem_total_kb'),free:memf('mem_available_kb'),used:memf('mem_used_kb'),swap:memf('swap_total_kb'),swapFree:memf('swap_free_kb')},
    disk:{free:n('internal_available_storage'),total:n('internal_total_storage',1),external:n('external_total_storage',1),externalFree:n('external_available_storage')},
    supply:{mv:n('voltage_now',100000,50000000),ma:n('current_now',-30000000,30000000),uptime:n('boot_time',0,315360000000)},
    radioExtra:{n:n('Nr_fcn',1,3279165),l:n('Lte_fcn',0,262143),nWidth:text(get('Nr_bands_widths'),/^[0-9 +.,xXMmhHzZ]{1,36}$/),lWidth:text(get('Lte_bands_widths'),/^[0-9 +.,xXMmhHzZ]{1,36}$/),nPci:n('Nr_pci',0,1007),lPci:n('Lte_pci',0,503),nRssi:n('nr_rssi',-160,-1),lRssi:n('lte_rssi',-160,-1)},
    battery:n('battery',0,100)??n('battery_value',0,100)??n('battery_vol_percent',0,100),
    charging:bool01(get('battery_charging')),usb:bool01(get('usb_port_switch')),
    // 不读取设备序列号、手机号码、SIM 标识、客户端列表、授权信息或原始版本标识。
    clients:n('wifi_access_sta_num',0,2048),rx:n('realtime_rx_thrpt'), tx:n('realtime_tx_thrpt'),
    monthlyRx:n('monthly_rx_bytes'),monthlyTx:n('monthly_tx_bytes'),daily:n('daily_data'),monthly:n('monthly_data'),
    cycle:n('billing_cycle_data'),cycleStart:date('billing_cycle_start'), cycleEnd:date('billing_cycle_end')
  }
  if (!Number.isInteger(data.clients)) data.clients=null
  return {data,status}
}
export function statistics(values) {
  const vs=values.filter(Number.isFinite)
  if(!vs.length)return {n:0,min:null,max:null,mean:null,delta:null}
  return {n:vs.length,min:Math.min(...vs),max:Math.max(...vs),mean:vs.reduce((s,n)=>s+n,0)/vs.length,delta:vs.length>1?vs[vs.length-1]-vs[0]:null}
}
export function seriesState() {
  let history=[],signature='',lastChange=0,mode='',lastStatus=''
  const clear=()=>{history=[];signature='';lastChange=0;mode='';lastStatus=''}
  const sample=(host,now=Date.now())=>{
    const {data:d,status}=readOnlySnapshot(host)
    if(status!=='ok'||status!==lastStatus)clear()
    const last=history[history.length-1]
    if(last&&(now<last.time||now-last.time>95000))history=[]
    lastStatus=status
    const next=JSON.stringify(d)
    if(next!==signature){lastChange=now;signature=next}
    if(status==='ok'){
      if(mode!==d.network) {
        // 换网时只断开无线曲线，保持温度和流量历史。
        history=history.map(pt=>({...pt,power:null,snr:null,quality:null}))
        mode=d.network
      }
      history=[...history,{time:now,power:d.power,snr:d.snr,quality:d.quality,temp:d.temp,mem:d.mem,cpu:d.cpu,rx:d.rx,tx:d.tx}].slice(-60)
    }
    return {now,data:d,history,status,still:now-lastChange>=60000}
  }
  return {sample,clear}
}
export function basePoint(data,time) {
  if(!data?.network || !Number.isFinite(data.power))return null
  const {network,power,snr,quality,band}=data
  return {time,network,power,snr,quality,band}
}
export function compareSpots(a,b) {
  if(!a||!b)return '先在当前位置记下 A，再换个位置，等后台读数变化后记下 B。'
  if(a.network!==b.network)return '网络制式已改变，两次读数不宜直接比较。'
  const diff=b.power-a.power
  const detail=Number.isFinite(b.snr)&&Number.isFinite(a.snr)?'，信噪比变化 '+signed(b.snr-a.snr)+' dB':''
  return 'B 相比 A，接收功率'+(diff===0?'相同':(diff>0?'增加 ':'降低 ')+format(Math.abs(diff))+' dB')+detail+'。'+
    (a.band!==b.band?'频段有变化，比较仅供参考。':'瞬时信号不能代表上网速度。')
}
export const format=(v,digits=1)=>Number.isFinite(v)?String(Number(v.toFixed(digits))):'—'
export const signed=v=>!Number.isFinite(v)?'—':(v>0?'+':'')+format(v)
export const clock=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'})
export function metricCsv(history,fields) {
  const rows=[['页面时间(UTC)',...fields.map(x=>x[1])].join(',')]
  for (const r of history)rows.push([new Date(r.time).toISOString(),...fields.map(([k])=>Number.isFinite(r[k])?r[k]:'')].join(','))
  return '\uFEFF'+rows.join('\r\n')+'\r\n'
}
export function comparisonCsv(a,b) {
  // Only numbers and fixed labels are exported. Never interpolate arbitrary host strings as spreadsheet cells.
  const safe=n=>Number.isFinite(n)?String(n):''
  const radio=p=>['4G','5G'].includes(p.network)?p.network:''
  const band=p=>typeof p.band==='string'&&/^[NB]\d{1,3}(?: \+ [NB]\d{1,3}){0,4}$/.test(p.band)?p.band:''
  const rows=[['位置','本页时间(UTC)','制式','频段','接收功率(dBm)','信噪比(dB)','参考信号质量(dB)']]
  for(const [name,pt] of [['A',a],['B',b]])if(pt)
    rows.push([name,new Date(pt.time).toISOString(),radio(pt),band(pt),safe(pt.power),safe(pt.snr),safe(pt.quality)])
  return '\uFEFF'+rows.map(row=>row.join(',')).join('\r\n')+'\r\n'
}
export function extremaTime(points, key) {
  let min=null,max=null
  for(const item of points) {
    if(!Number.isFinite(item[key]))continue
    if(!min||item[key]<min[key])min=item
    if(!max||item[key]>max[key])max=item
  }
  return {min:min?.time??null,max:max?.time??null}
}
export function warningText(data,settings) {
  const notes=[]
  if(settings.alarm&&data){
    if(Number.isFinite(data.temp)&&data.temp>=settings.heat)notes.push('温度 '+format(data.temp)+'℃')
    else if(Number.isFinite(data.temp)&&data.temp>=settings.mid)notes.push('温度预提醒 '+format(data.temp)+'℃')
    if(Number.isFinite(data.mem)&&data.mem>=settings.ram)notes.push('内存 '+format(data.mem)+'%')
  }
  return notes.join(' / ')
}
