import {at,unit,text,bars,pairs,msg,showFlag,trigger,dataBox,elem} from './details.mjs'
import {numberIn,statistics,format,clock,metricCsv} from './data.mjs'

const VITAL_KEY='qingliu.v2.state.samples'
const backupPoints=(seq)=>{
  if(!Array.isArray(seq)||seq.length>60)return []
  let prev=0
  const out=[]
  for(const p of seq){
    if(!Number.isSafeInteger(p?.time)||p.time<=prev||p.time>Date.now()+10000)return []
    prev=p.time
    const temp=numberIn(p.temp,0,160),mem=numberIn(p.mem,0,100),cpu=numberIn(p.cpu,0,100)
    if(temp!==null||mem!==null||cpu!==null)out.push({time:p.time,temp,mem,cpu})
  }
  return out
}
export function oldVitals(raw){
  if(typeof raw!=='string'||!raw||raw.length>16384)throw Error('本浏览器没有可用的旧 03 历史。')
  let data
  try{data=JSON.parse(raw)}catch{throw Error('旧记录格式无法读取。')}
  if(!data||![data.temp,data.mem,data.time].every(a=>Array.isArray(a)&&a.length<=60))throw Error('旧历史格式不匹配。')
  const get=(values,cap)=>values.map(x=>numberIn(x,0,cap))
  const temp=get(data.temp,160),mem=get(data.mem,100)
  const validNumbers=temp.concat(mem).filter(Number.isFinite)
  const times=data.time.map(v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)?v:null)
  if(!validNumbers.length)throw Error('旧记录中没有有效温度或内存读数。')
  return {temp,mem,times,aligned:times.length>0&&times.every(Boolean)&&times.length===temp.length&&times.length===mem.length}
}
const styles=new Map([['red_solid','红灯常亮'],['blue_solid','蓝灯常亮'],['red_flash','红灯闪烁'],['blue_flash','蓝灯闪烁'],['bw_flash','蓝白闪烁'],['rw_flash','红白闪烁'],['rb_flash','蓝红闪烁']])
const models=new Map([['groupA','F50 / U30 / U20'],['groupB','V50'],['groupC','其他']])
const palette=[['amber','橙色'],['red','红色'],['blue','蓝色'],['bw','蓝白'],['rw','红白'],['rb','蓝红']]
const lampTone=new Map([['红灯常亮','red'],['红灯闪烁','red'],['蓝灯常亮','blue'],['蓝灯闪烁','blue'],['蓝白闪烁','bw'],['红白闪烁','rw'],['蓝红闪烁','rb']])
export function colorsFromLamp(plan){
  const midHue=lampTone.get(plan?.midEffect),highHue=lampTone.get(plan?.highEffect)
  return midHue&&highHue?{midHue,highHue}:null
}
export function pageHue(data,pref){
  if(!pref.alarm)return ''
  if(Number.isFinite(data.mem)&&data.mem>=pref.ram)return 'red'
  return !Number.isFinite(data.temp)||data.temp<pref.mid?'':data.temp>=pref.heat?pref.highHue:pref.midHue
}
export function oldLamp(raw){
  if(typeof raw!=='string'||!raw||raw.length>4096)return null
  try{
    const data=JSON.parse(raw)
    const mid=numberIn(data?.midTemp,25,95),heat=numberIn(data?.highTemp,35,100)
    if(!Number.isInteger(mid)||!Number.isInteger(heat)||mid>=heat)return null
    return {model:models.get(data.model)||'未知',mid,heat,midEffect:styles.get(data.midStyle)||'未知',highEffect:styles.get(data.highStyle)||'未知'}
  }catch{return null}
}
export function storageValue(bytes){
  if(!Number.isFinite(bytes)||bytes<0)return '—'
  return bytes<1048576?format(bytes/1024)+' KiB':bytes<1073741824?format(bytes/1048576)+' MiB':format(bytes/1073741824,2)+' GiB'
}
export function batteryValues(supply){
  const v=supply.mv===null?null:supply.mv/1e6
  const i=supply.ma===null||supply.ma===-1?null:supply.ma/1000
  const sec=Number.isFinite(supply.uptime)?Math.floor(supply.uptime/1000):null
  return {volts:v===null?'—':format(v,3)+' V',current:i===null?'—':format(i,1)+' mA',
    uptime:sec===null?'—':Math.floor(sec/86400)+' 天 '+Math.floor(sec/3600)%24+' 时 '+Math.floor(sec/60)%60+' 分'}
}
// The original 03 keeps min and max from the last explicit reset; the mean remains a 60-point series.
export function sessionStats(){
 const create=()=>({min:null,max:null,minAt:null,maxAt:null,values:[]})
 let records={temp:create(),mem:create()},last=null
 function feed(point){
  if(!point||!Number.isFinite(point.time)||point.time===last)return
  last=point.time
  for(const k of ['temp','mem']){
    const rec=records[k],v=point[k]
    if(!Number.isFinite(v))continue
    if(rec.min===null||v<rec.min){rec.min=v;rec.minAt=point.time}
    if(rec.max===null||v>rec.max){rec.max=v;rec.maxAt=point.time}
    rec.values.push(v)
    if(rec.values.length>60)rec.values.shift()
  }
 }
 function reset(clear=false){
  if(clear){last=null;records={temp:create(),mem:create()};return}
  for(const k of ['temp','mem'])records[k]={...create(),values:records[k].values}
 }
 function read(key){
  const rec=records[key],s=statistics(rec.values)
  return {min:rec.min,max:rec.max,minAt:rec.minAt,maxAt:rec.maxAt,mean:s.mean,n:s.n}
 }
 return {reset,feed,read}
}
export const vitalsMarkup=()=>`
 <details class="ql-details" data-do="extrema">
   <summary>本次峰谷统计 <small>重置峰谷时保留曲线</small></summary>
   <div class="stack">
    <p class="muted">最高和最低从本次打开或最近刷新统计时算起。平均值按最近 60 个有效读数计算，旧曲线独立保留。</p>
    <div class="ql-accum"><div class="stack"><h3>处理器温度</h3>${dataBox('tempStats')}</div><div class="stack"><h3>内存占用</h3>${dataBox('memStats')}</div></div>
    <div class="between"><span class="muted" data-do="resetWhen"></span>${trigger('resetExtrema','刷新峰谷统计')}</div>
   </div>
 </details>
 <details class="ql-details" data-do="resources">
   <summary>温区、内存、存储与供电 <small>查看详细读数</small></summary>
   <div class="stack">
    <div class="cols"><div><h3>各温区</h3><div data-do="zoneBars" class="ql-minilines"></div>
      <p class="muted">按温度从高到低排序，刻度上限 100 ℃。温区名称和可用数量以宿主为准。</p>
    </div><div class="stack">
     <h3>可用空间</h3><div data-do="memTable" class="ql-kv"></div>
     <p class="muted">可用内存包含可回收部分。读数不足或相互矛盾时保留未知。</p>
    </div></div>
    <h3>电池与本次开机</h3>${dataBox('batteryData')}
    <p class="muted">电流方向由机型定义。只根据充电标记显示状态，不将正负号解释成充放电。</p>
   </div>
 </details>
 <details class="ql-details" data-do="history">
   <summary>历史读数 <small>上次记录和旧 03</small></summary>
   <div class="stack">
    ${msg('saveInfo')}
    <div class="row">${trigger('savePrefs','管理本机留存')+trigger('exportKeep','导出保留记录')+trigger('clearKept','清空保留记录','plain danger')}</div>
    <div class="ql-kv" data-do="previous"></div>
    <div class="between"><h3>旧 03 浏览器历史</h3>${trigger('readOld','读取旧历史')}</div>
    <p class="muted">仅查看本机同站点原有记录。旧数据最多 60 次，只有时分，没有日期，不与新曲线混算。</p>
    ${msg('oldNote')}
    <div class="stack" data-do="oldData" hidden>
      <div class="ql-kv" data-do="oldStats"></div>
      <div data-do="pastPlot" class="ql-past"></div>
      <div class="row">${trigger('oldReport','导出旧读数')+trigger('oldClose','移除本页副本','plain')}</div>
    </div>
   </div>
 </details>
 <details class="ql-details" data-do="hues">
   <summary>页面提示灯 <small>自选两档温度颜色</small></summary>
   <div class="stack">
    <p class="ql-note">选择后立即保存本页配色。打开提醒后，读数旁的圆点会随温度变色。内存达到提醒值时优先亮红色。文字也会标出原因。</p>
    <div class="ql-hues">${[['midHue','预提醒'],['highHue','高温提醒']].map(([key,title])=>`<label><i data-do="${key}Sample" aria-hidden="true"></i><span>${title}</span><select data-do="${key}">${palette.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label>`).join('')}</div>
    <label class="row"><input type="checkbox" data-do="breathe">达到提醒值时缓慢呼吸</label>
    <p class="muted" data-do="hueState"></p>
    <p class="muted">只控制本页圆点，不改设备灯。不复刻快速闪烁。系统要求减少动态效果时始终静止。</p>
    <div class="row">${trigger('alarmPrefs','设置两档提醒')+trigger('resetHues','还原页面灯色','plain')}</div>
   </div>
 </details>
 <details class="ql-details" data-do="lampPrefs">
   <summary>借用原来的提醒温度 <small>旧 03 本机设置</small></summary>
   <div class="stack">
    <p class="ql-note">如果你在同一浏览器用过旧 03，可对照当时选择的机型与灯效，分别沿用两档温度或页面配色。不接管实体灯或开机脚本。</p>
    <div class="row">${trigger('readLamp','查看旧提醒设置')+trigger('applyLamp','沿用两个温度值','primary')+trigger('applyHues','沿用页面配色')}</div>
    ${msg('lampNote')}<div data-do="lampList" class="ql-kv"></div>
   </div>
 </details>
 <details class="ql-details" data-do="control">
   <summary>设备性能模式与指示灯 <small>需确认才会提交</small></summary>
   <div class="stack">
    <p class="ql-note">普通性能模式不等于射频增强或单核锁频，指示灯总开关也不是旧温控灯脚本。只使用 UFI 自带的普通设置，不打开高级功能。</p>
    <div class="row">${trigger('readSettings','读取两个开关','primary')}</div>
    ${msg('switchMsg')}
    <div class="cols" data-do="switchList" hidden>
      ${[['perf','设备性能模式','更改后可能发热或增加耗电。某些机型需重启才会实际生效。澄流不会执行重启。'],
         ['led','指示灯总开关','会改变设备指示灯，不代表温控灯已停用。如果另有灯控任务，读数可能随后变化。']].map(([k,note,warning])=>`
       <div class="ql-switch stack"><div class="between"><strong>${note}</strong><span class="chip" data-do="${k}Val"></span></div><p class="muted">${warning}</p>
        <div>${trigger(k+'Btn','')}</div></div>`).join('')}
    </div>
   </div>
 </details>`

export function mountVitals(root,kit){
 const q=k=>at(root,k)
 let stamp=null,history=[],previous=[],old=null,live=null,retainBefore=kit.prefs().retain,gen=0,pending=false,sent=false,after=0,noStore=false
 let lamp=null
 q('applyLamp').hidden=q('applyHues').hidden=true
 function renderHues(){
   const p=kit.prefs()
   for(const key of ['midHue','highHue']){
     if(q(key).value!==p[key])q(key).value=p[key]
     q(key+'Sample').dataset.hue=p[key]
   }
   q('breathe').checked=p.pulse
   text(root,'hueState',(p.alarm?'本页提醒已打开。':'提醒尚未开启，颜色只用于预览。')+'预提醒 '+p.mid+' ℃，高温提醒 '+p.heat+' ℃。'+(p.midHue===p.highHue?'两档目前同色，请留意提醒文字。':''))
 }
 function applyColors(change){
    kit.save(change);renderHues();kit.fresh()
 }
 for(const key of ['midHue','highHue'])q(key).onchange=()=>applyColors({[key]:q(key).value})
 q('breathe').onchange=()=>applyColors({pulse:q('breathe').checked})
 q('alarmPrefs').onclick=()=>kit.settings('heat')
 q('resetHues').onclick=()=>{applyColors({midHue:'amber',highHue:'red',pulse:false});kit.toast('已恢复橙色、红色和静态显示。')}
 q('applyHues').onclick=async()=>{
   const colors=colorsFromLamp(lamp)
   if(!colors||!await kit.confirm('只沿用两档页面颜色？','本页圆点使用原来的两组配色。不会开启提醒、复制闪烁频率或改动设备。','沿用配色'))return
   applyColors(colors);q('hues').open=true
   text(root,'lampNote','已在「页面提示灯」沿用旧配色。温度、呼吸效果和设备灯未改变。')
 }
 text(root,'lampNote','尚未读取旧设置。')
 q('readLamp').onclick=async()=>{
   if(!await kit.confirm('仅查看旧提醒设置？',(kit.simulation?'使用虚构的旧灯控偏好。':'只读取本浏览器同一站点的原 03 灯控偏好。')+'不会读取启动脚本、改变灯色或自动采用这些值。','查看'))return
   let raw=null
   try{raw=kit.simulation?'{"model":"groupA","midTemp":50,"highTemp":70,"midStyle":"bw_flash","highStyle":"rw_flash"}':localStorage.getItem('tm_led_config')}catch{}
   lamp=oldLamp(raw)
   q('lampList').replaceChildren()
   if(lamp)pairs(q('lampList'),[['原选择机型组',lamp.model],['原中温提醒',lamp.mid+'℃ · '+lamp.midEffect],['原高温提醒',lamp.heat+'℃ · '+lamp.highEffect]])
   q('applyLamp').hidden=!lamp
   q('applyHues').hidden=!colorsFromLamp(lamp)
   text(root,'lampNote',lamp?(kit.simulation?'模拟旧设置。':'仅为本浏览器历史偏好。')+'不代表硬件灯控的当前状态。':'没有可用的旧记录，或两档数值与本插件不兼容。')
 }
 q('applyLamp').onclick=async()=>{
   const plan=lamp
   if(!plan||!await kit.confirm('只替换本插件的两个提醒值？','预提醒 '+prefs().mid+' → '+plan.mid+' ℃，高温提醒 '+prefs().heat+' → '+plan.heat+' ℃。不会自动打开提醒、继承灯效或改动旧版。','沿用温度值'))return
   kit.save({mid:plan.mid,heat:plan.heat})
   kit.fresh()
   text(root,'lampNote','已采用两档温度值。'+(prefs().alarm?'本页提醒已开启。':'提醒仍关闭，你可以在设置中开启。'))
 }
 const keys=['perf','led'],say=s=>text(root,'switchMsg',s)
 const prefs=()=>kit.prefs()
 const totals=sessionStats()
 let startTime=null
 function statsView(key,unitName){
   const stats=totals.read(key)
   const panel=q(key+'Stats')
   const row=(label,num,t)=>{
     const container=elem('div')
     container.append(elem('small',label),elem('b',unit(num,unitName)),elem('span',t))
     return container
   }
   panel.replaceChildren(row('最低',stats.min,stats.minAt?clock(stats.minAt):'—'),row('平均',stats.mean,stats.n+' 次'),row('最高',stats.max,stats.maxAt?clock(stats.maxAt):'—'))
 }
 q('resetExtrema').onclick=async()=>{
   if(!await kit.confirm('刷新本次峰谷？','从当前读数重新统计最高、最低和出现时间。保留原来的曲线、滑动平均与本机历史。','刷新统计'))return
   totals.reset()
   startTime=null
   kit.fresh()
 }
 function refreshStats(m){
   if(m.status!=='ok'){totals.reset(true);startTime=null}
   else{
    if(startTime===null)startTime=m.now
    totals.feed({time:m.now,temp:m.data.temp,mem:m.data.mem})
   }
   text(root,'resetWhen',startTime?'开始于 '+clock(startTime):'等待数据')
   q('resetExtrema').disabled=startTime===null
   statsView('temp','℃');statsView('mem','%')
 }
 const readSaved=()=>{
   try{
     const s=localStorage.getItem(VITAL_KEY)
     if(!s||s.length>24576)return []
     return backupPoints(JSON.parse(s))
   }catch{return []}
 }
 if(retainBefore)previous=readSaved()
 function presentHistory(){
   const records=[...previous,...history].slice(-60)
   const line=(name,arr,suffix)=>{
     const a=statistics(arr)
     return [name,a.n?unit(a.min,suffix)+' 至 '+unit(a.max,suffix)+'　均值 '+unit(a.mean,suffix):'—']
   }
   text(root,'saveInfo',noStore?'本机浏览器未能保存或移除历史，请核对存储权限。':!prefs().retain?
      '默认只保留本页读数。勾选保留后，才会在浏览器存储最近的状态样本。':
      '已选择保留本机最近 60 次有效读数。这里有 '+records.length+' 次，其中页面打开前保留了 '+Math.min(previous.length,Math.max(0,60-history.length))+' 次。')
   q('previous').hidden=!records.length||!prefs().retain
   for(const key of ['clearKept','exportKeep'])q(key).disabled=!prefs().retain||!records.length
   if(!q('previous').hidden)pairs(q('previous'),[
     line('温区最高值',records.map(x=>x.temp),'℃'),line('内存',records.map(x=>x.mem),'%'),line('处理器',records.map(x=>x.cpu),'%')
   ])
 }
 function saveHistory(){
   try{
     if(!prefs().retain||!previous.length&&!history.length)localStorage.removeItem(VITAL_KEY)
     else localStorage.setItem(VITAL_KEY,JSON.stringify([...previous,...history].slice(-60)))
     noStore=false
   }catch{noStore=true}
   presentHistory()
 }
 function clear(){
   previous=[];history=[];after=Date.now()
   saveHistory()
 }
 q('savePrefs').onclick=()=>kit.settings('heat')
 q('exportKeep').onclick=async()=>{
   const csv=metricCsv([...previous,...history].slice(-60),[['temp','温度(℃)'],['mem','内存(%)'],['cpu','处理器(%)']])
   if(await kit.confirm('保存状态记录？','仅含时间、温度、内存占用和处理器负载。','下载 CSV'))kit.download('qingliu-vitals.csv',csv,'text/csv;charset=utf-8')
 }
 q('clearKept').onclick=async()=>{
   if(await kit.confirm('清空保留记录？','只删除澄流在此浏览器保留的状态样本。当前曲线与原 03 不变。若留存仍开启，之后的新样本会重新保存。','清空'))clear()
 }
 function removeOld(note='尚未读取旧记录。'){
   old=null
   q('oldData').hidden=true;q('pastPlot').replaceChildren();q('oldStats').replaceChildren()
   text(root,'oldNote',note)
 }
 q('oldClose').onclick=()=>removeOld('已移除临时副本，原数据未变。')
 q('readOld').onclick=async()=>{
   if(!await kit.confirm('查看原 03 的浏览器记录？',(kit.simulation?'本次显示 60 个虚构样本。':'仅读取当前浏览器同站点的旧温度、内存与时分序列。')+'不打开旧插件或修改原记录。','读取'))return
   try{
    const raw=kit.simulation?JSON.stringify({
       temp:Array.from({length:60},(_,i)=>40+i%6),mem:Array.from({length:60},(_,i)=>68-i%11),time:Array.from({length:60},(_,i)=>'16:'+String(i).padStart(2,'0'))
    }):localStorage.getItem('tm_history_data_v10')
    old=oldVitals(raw)
    const stats=(arr,suffix)=>{const st=statistics(arr);return st.n?st.n+' 次　均值 '+unit(st.mean,suffix)+'　最高 '+unit(st.max,suffix):'无可用记录'}
    pairs(q('oldStats'),[['温度',stats(old.temp,' ℃')],['内存',stats(old.mem,'%')]])
    const area=q('pastPlot')
    area.replaceChildren()
    for(const [name,arr] of [['温度',old.temp],['内存',old.mem]]){
      const bars=elem('div')
      for(const x of arr){
        const bar=elem('i');bar.style.height=(x===null?0:Math.min(x,100))+'%';bar.title=unit(x,name==='温度'?'℃':'%')
        bars.append(bar)
      }
      area.append(elem('small',name+'　按旧记录次序'),bars)
    }
    text(root,'oldNote',old.aligned?'旧序列长度一致，仅显示旧版记下的时分，无法核对确切日期和设备。':'旧版可能跳过了无效读数。各指标分别按原序列显示，不推测对应时刻。')
    q('oldData').hidden=false
   }catch{removeOld('没有可用的旧记录或浏览器禁止读取。本次没有修改原数据。')}
 }
 q('oldReport').onclick=async()=>{
   if(!old)return
   const list=['指标,旧序列序号,当时时分,数值']
   for(const [name,seq] of [['温度(℃)',old.temp],['内存(%)',old.mem]])
     seq.forEach((v,i)=>list.push([name,i+1,old.aligned?old.times[i]:'',v??''].join(',')))
   if(await kit.confirm('导出旧 03 读数？','只含指标、序号、可对应的时分与数值，不推测日期。','下载 CSV'))
     kit.download('qingliu-03-history.csv','\uFEFF'+list.join('\r\n'),'text/csv;charset=utf-8')
 }

 function drawState(){
   q('readSettings').disabled=pending||!kit.isLoggedIn()
   q('switchList').hidden=!live
   for(const k of keys){
     const flag=live?.[k]
     q(k+'Btn').hidden=typeof flag!=='boolean'
     q(k+'Btn').disabled=pending||!kit.isLoggedIn()
     text(root,k+'Val',showFlag(flag));text(root,k+'Btn',(flag?'关闭':'开启')+(k==='perf'?'性能模式':'指示灯'))
   }
 }
 q('readSettings').onclick=async()=>{
   if(pending||!kit.isLoggedIn())return
   const mark=++gen;pending=true;drawState();say('正在核对当前两个普通开关…')
   try{
      const result=await kit.readSwitches()
      if(mark!==gen)return
      live=result
      say(keys.every(k=>result[k]===null)?'当前设备没有提供这些普通设置。':
        '读取于 '+clock(Date.now())+'。只显示可识别的开关。尚未提交修改。')
   }catch{if(mark===gen){live=null;say('无法确认两个开关的状态。没有提交修改。')}}
   finally{if(mark===gen){pending=false;drawState()}}
 }
 for(const key of keys)q(key+'Btn').onclick=async()=>{
   const prior=live?.[key]
   if(pending||typeof prior!=='boolean'||!kit.isLoggedIn())return
   const mark=++gen,name=key==='led'?'指示灯总开关':'设备性能模式',target=prior?'关闭':'开启'
   const warning=key==='led'?'灯光可能立即改变，且可能与旧灯控任务冲突。':'可能影响能耗、温度及稳定性。部分设备的设置需重启才会生效。本插件不会执行重启。'
   pending=true;drawState()
   try{
     if(!await kit.confirm((kit.simulation?'模拟':'确认')+target+name+'？',
       (kit.simulation?'只改变本地虚构数据。':'会将普通设置提交给正在使用的设备。')+warning+'仅在你确实需要、能够承担影响时确认。提交后关闭页面不能撤回。',
       (kit.simulation?'模拟':'确认')+target)||gen!==mark)return
     sent=true
     live=null;say('提交前将核对原状态，之后回读一次。请稍候。')
     const result=await kit.changeSetting(key,prior)
     if(gen!==mark)return
     live=result
     say((kit.simulation?'模拟回读已确认':'设备设置值回读为')+'「'+name+' · '+showFlag(result[key])+'」。'+(key==='perf'?'这不能证明实际频率或射频发生变化。':'请以实际灯光表现为准。'))
   }catch{if(gen===mark){live=null;say('未能确认修改结果。可能是状态已变、会话失效或提交未生效。请先重新读取，避免重复提交。')}}
   finally{if(gen===mark){pending=sent=false;drawState()}}
 }
 function update(m){
  const d=m.data,s=d.supply,mem=d.physical,p=prefs()
  refreshStats(m);renderHues()
  const temperature=d.zones
  if(temperature.length)bars(q('zoneBars'),temperature.map(z=>[z.name,z.temp,100,unit(z.temp,'℃')]))
  else text(root,'zoneBars','后台无可用温区明细。')
  const amount=(a,b,mul=1)=>Number.isFinite(a)&&Number.isFinite(b)&&b>0&&a<=b?storageValue(a*mul)+' / '+storageValue(b*mul):'—'
  pairs(q('memTable'),[
    ['内存可用 / 总量',amount(mem.free,mem.total,1024)],['交换空间可用 / 总量',mem.swap===0?'未分配':amount(mem.swapFree,mem.swap,1024)],
    ['内置可用 / 总量',amount(d.disk.free,d.disk.total)],['外置可用 / 总量',amount(d.disk.externalFree,d.disk.external)]
  ])
  const battery=batteryValues(s)
  pairs(q('batteryData'),[['剩余电量',unit(d.battery,'%')],['充电标记',showFlag(d.charging)],['电压',battery.volts],['电流',battery.current],['已运行',battery.uptime]],true)
  if(retainBefore!==p.retain){retainBefore=p.retain;if(!p.retain)clear()}
  if(m.now!==stamp&&p.retain&&m.status==='ok'&&m.now>after){
    stamp=m.now
    if(previous.length&&previous[previous.length-1].time>=stamp)previous=[]
    if(history.length&&history[history.length-1].time>=stamp)history=[]
    if([d.temp,d.mem,d.cpu].some(Number.isFinite)){
      history=[...history,{time:stamp,temp:d.temp,mem:d.mem,cpu:d.cpu}].slice(-60)
      saveHistory()
    }
  }
  if(!kit.isLoggedIn()&&live){live=null;say('会话已改变，请重新读取。')}
  drawState()
 }
 removeOld();presentHistory();say('默认不读取、不写入。请先查看两个开关的当前状态。');drawState()
 return {update,reset(){
   if(retainBefore)clear()
   retainBefore=false;lamp=null;q('lampList').replaceChildren();q('applyLamp').hidden=q('applyHues').hidden=true;renderHues();text(root,'lampNote','已恢复澄流默认提醒，旧记录不变。')
 },conceal(reason){
   gen++
   if(sent){live=null;say('已中止页面等待，已发出的操作无法撤回。请重新读取结果。')}
   else if(pending){live=null;say('本次请求已取消。')}
   else if(!reason&&live){live=null;say('已收起开关状态，请重新读取。')}
   pending=sent=false;drawState()
 },destroy(){gen++;previous=[];history=[];old=null;live=null}}
}
