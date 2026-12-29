// 固定的只读采样。输出里没有任意参数，用户输入绝不进入指令。
// 应用通道与已授权调试终端分开构建。所有受保护的读取都在同一进程内判断身份后进行。
const SYS = '/system/bin/'
const cpu = '/sys/devices/system/cpu/'
const columns = [
  ['rf','settings get global perfermance_enhancement'],
  ['offload','getprop persist.sys.tether.offload'],
  ['tether','settings get global tether_offload_serving_default'],
  ['dns_size','getprop net.dns.cache_size'],
  ['dns_ttl','getprop net.dns.cache_ttl'],
  ['cc','cat /proc/sys/net/ipv4/tcp_congestion_control'],
  ['available','cat /proc/sys/net/ipv4/tcp_available_congestion_control'],
  ['window','cat /proc/sys/net/ipv4/tcp_window_scaling'],
  ['rmem','cat /proc/sys/net/ipv4/tcp_rmem'],
  ['wmem','cat /proc/sys/net/ipv4/tcp_wmem']
]
const coreColumns=[
  ['online','online'], ['cur','cpufreq/scaling_cur_freq'],['max','cpufreq/cpuinfo_max_freq'],
  ['governor','cpufreq/scaling_governor'],['policies','cpufreq/scaling_available_governors'],
  ['freqs','cpufreq/scaling_available_frequencies']
]
const guard='u=$('+SYS+'id -u) || exit 1; case "$u" in 1[0-9][0-9][0-9][0-9]) ;; *) echo QL2-DENIED; exit 1;; esac; '
const usbChecks=()=>['config','state'].map(key=>'case ",$(' + SYS+'getprop sys.usb.'+key+' 2>/dev/null)," in *,adb,*) echo usb_'+key+'=1;; ",,") echo usb_'+key+'=;; *) echo usb_'+key+'=0;; esac')
export const appUsbReadout=()=>guard+'echo QL2-APP-2; '+usbChecks().join('; ')+'; echo QL2-END'
function dataScript(section,shared=false) {
  const all=section==='all', items=[]
  if(!all && section!=='radio' && section!=='cpu')throw Error('未知采样项目。')
  if(shared!==all)throw Error('不支持此采样来源。')
  if(shared)items.push('if [ "$('+SYS+'id -u)" = 2000 ]; then echo QL2-SHELL-2')
  else items.push(guard+'echo QL2-APP-2')
  if((typeof __QL_GROUP__==='undefined'||__QL_GROUP__==='sim')&&all)items.push(...usbChecks())
  if((typeof __QL_GROUP__==='undefined'||__QL_GROUP__!=='state')&&(all||section==='radio')){
    for(const [key,op] of columns)items.push('echo "'+key+'=$('+SYS+op+' 2>/dev/null)"')
  }
  if((typeof __QL_GROUP__==='undefined'||__QL_GROUP__!=='network')&&(all||section==='cpu')){
    const inner=coreColumns.map(([key,p])=>'echo "cpu$N.'+key+'=$('+SYS+'cat '+cpu+'cpu$N/'+p+' 2>/dev/null)"').join('; ')
    items.push('for N in 0 1 2 3 4 5 6 7; do if [ -d '+cpu+'cpu$N ]; then '+inner+'; fi; done')
  }
  items.push('echo QL2-END')
  return items.join('; ')+(shared?'; else echo QL2-DENIED; fi':'')
}
export const terminalReadout=()=>dataScript('all',true)
export const appReadout=type=>{
  if(type!=='cpu' && type!=='radio')throw Error('仅支持只读网络或核心采样。')
  return dataScript(type,false)
}

const files=/* @__PURE__ */Object.freeze({engine:'kano_engine.json',daily:'traffic_daily',snapshots:'traffic_snapshots',stats:'traffic_device_stats'})
export function trafficReadCommand(kind){
  if(typeof kind!=='string'||!Object.hasOwn(files,kind))throw Error('不支持的统计记录。')
  // 只允许固定包目录里的普通文件。不创建、不修改文件，读取前后均检查文件是否为符号链接。
  return guard+'F=/data/data/com.minikano.f50_sms/'+files[kind]+'; '+
  '[ -f "$F" ] && [ ! -L "$F" ] && [ -r "$F" ] || exit 1; '+
  'B=$('+SYS+'stat -c %s "$F") || exit 1; [ "$B" -gt 0 ] && [ "$B" -le 1048576 ] || exit 1; '+
  'T=$('+SYS+'stat -c %Y "$F") || exit 1; echo "QL2-FILE-2 $T $B"; '+
  SYS+'head -c 1048576 "$F" || exit 1; echo; '+
  '[ "$B" = "$('+SYS+'stat -c %s "$F")" ] && [ "$T" = "$('+SYS+'stat -c %Y "$F")" ] && [ ! -L "$F" ] && echo QL2-END'
}
export function unwrapOrdinary(result) {
  const value=result?.result
  if(result?.error||value?.done!==true||typeof value.content!=='string'||value.content.length>1050600)throw Error('普通应用权限读取失败，未用其他权限重试。')
  if(/^QL2-DENIED(\s|$)/.test(value.content))throw Error('当前进程不是预期的普通应用身份，已拒绝读取。')
  return value.content
}
export function parseTrafficResult(text) {
  if(typeof text!=='string'||text.length>1050600)throw Error('文件读取失败或超过限制。')
  const m=/^QL2-FILE-2 (\d{9,11}) (\d{1,7})\n([\s\S]+)\nQL2-END(?:\n)?$/.exec(text)
  if(!m || +m[2]>1048576 || +m[2]<1 || new TextEncoder().encode(m[3]).length!==+m[2])
    throw Error('未取得完整原件。请改用本地文件，勿修改文件权限。')
  return {text:m[3],mtime:Number(m[1])*1000}
}
function positive(raw,low=0,high=1e8) {
  if(!/^\d{1,10}$/.test(raw||''))return null
  const n=Number(raw)
  return n>=low&&n<=high?n:null
}
function flag(s){return s==='1'||s==='true'?true:s==='0'||s==='false'?false:null}
const words=s=>/^[a-z0-9_-]{1,32}(?:[ \t]+[a-z0-9_-]{1,32}){0,31}$/i.test(s||'')?s.split(/[ \t]+/):[]
const numbers=(s,limit=96,min=1,max=1e8)=>{
  if(!s)return []
  const list=s.split(/\s+/)
  if(list.length>limit)return []
  const values=list.map(v=>positive(v,min,max))
  return values.includes(null)?[]:values
}
const triple=s=>{
  const a=numbers(s,3,0,2147483647)
  return a.length===3&&a[0]<=a[1]&&a[1]<=a[2]?a:null
}
export function parseReadout(text,source='shell') {
  if(!['shell','app'].includes(source)||typeof text!=='string'||text.length>32768)throw Error('只接受不超过 32 KiB 的澄流只读记录。')
  const rows=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim().split('\n')
  const begin=source==='shell'?'QL2-SHELL-2':'QL2-APP-2'
  if(rows.shift()!==begin||rows.pop()!=='QL2-END'||rows.length>60||rows.length===0)throw Error('记录缺少正确的头尾或来源不匹配。请保留从 QL2 到 END 的完整内容。')
  const values=Object.create(null)
  for(const row of rows){
    const m=/^([a-z0-9_.]{1,24})=([\x20-\x7e\t]{0,1024})$/.exec(row)
    if(!m||Object.hasOwn(values,m[1]))throw Error('行格式不正确或字段重复，保留原有记录。')
    const key=m[1]
    if(!/^(?:rf|offload|tether|dns_size|dns_ttl|cc|available|window|rmem|wmem|usb_config|usb_state)$/.test(key)&&!/^cpu[0-7]\.(?:online|governor|cur|max|policies|freqs)$/.test(key))throw Error('有不属于此格式的字段，请核对文件。')
    values[key]=m[2].trim()
  }
  const radio={
    rf:flag(values.rf),offload:flag(values.offload),tether:flag(values.tether),window:flag(values.window),
    dnsSize:positive(values.dns_size),dnsTtl:positive(values.dns_ttl),
    cc:words(values.cc).length===1?values.cc:null,available:words(values.available),
    rmem:triple(values.rmem),wmem:triple(values.wmem)
  }
  const cores=[]
  for(let i=0;i<8;i++){
    const get=k=>values['cpu'+i+'.'+k]
    const entry={id:i,online:flag(get('online')),cur:positive(get('cur'),1),max:positive(get('max'),1),governor:words(get('governor')).length===1?get('governor'):null,
      policies:words(get('policies')),freqs:numbers(get('freqs'))}
    if(entry.online!==null||entry.cur!==null||entry.max!==null||entry.governor||entry.policies.length||entry.freqs.length)cores.push(entry)
  }
  const radioCount=Object.values(radio).filter(x=>x!==null&&(!Array.isArray(x)||x.length)).length
  const usb={config:flag(values.usb_config),state:flag(values.usb_state)}
  if(!radioCount&&!cores.length&&usb.config===null&&usb.state===null)throw Error('未取得有效采样。固件可能限制读取，未尝试提升权限。')
  return {source,radio,cores,radioCount,usb}
}
