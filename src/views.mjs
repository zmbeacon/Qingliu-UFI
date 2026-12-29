import {format, statistics, basePoint, metricCsv, clock, signed, extremaTime, warningText} from './data.mjs'
import {icon} from './icons.mjs'
import {spotWindow,spotLabel,spotStamp,spotsCsv} from './spots.mjs'
import {installExtended,extendedMarkup,installNear,nearTemplate,pairs,at,windowQuality} from './details.mjs'
import {mountVitals,vitalsMarkup,pageHue} from './vitals.mjs'

const $=(root,k)=>root.querySelector('[data-q="'+k+'"]')
const put=(root,k,text)=>{const el=$(root,k);if(el && el.textContent!==String(text))el.textContent=text}
const attrs=(k)=>'data-q="'+k+'"'
const val=(n,u='')=>Number.isFinite(n)?format(n)+u:'—'
const field=(k,label)=>`<div class="ql-f"><small>${label}</small><strong ${attrs(k)}>—</strong></div>`
const disabled=(title,reason)=>`<div class="ql-na"><div class="between"><strong>${title}</strong><span>暂不支持</span></div><p>${reason}</p></div>`
const action=(k,title,cls='')=>`<button type="button" data-q="${k}" class="${cls}">${title}</button>`
const color=(type)=>type==='mem'?'#bd8227':type==='cpu'?'#9074d6':'var(--brand)'
function plotTemplate(labels,caption,extra='') {
  return `<div class="panel ql-trend"><div class="between"><div class="title">${caption}</div><div class="ql-seg" role="group" aria-label="选择指标">${labels.map(([k,name])=>`<button type="button" data-line="${k}">${name}</button>`).join('')}</div></div>
  <div class="between muted ql-legend"><span data-q="seriesLabel"></span><span data-q="count"></span></div>
  <div class="ql-plot"><svg viewBox="0 0 500 116" preserveAspectRatio="none" role="img" data-q="chart"><path d="M0 12H500M0 58H500M0 104H500" stroke="var(--line)" stroke-dasharray="4 5" fill="none"/>
  <path data-q="shade" opacity=".09" /><path data-q="curve" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" fill="none"/></svg><span data-q="endpt"></span><span class="muted" data-q="empty"></span></div>
  <div class="between ql-axis"><small data-q="first"></small><small data-q="last"></small></div>
  <div class="ql-fields">${field('min','最低')}${field('mean','平均')}${field('max','最高')}${field('delta','首尾变化')}</div>
  <p class="ql-extrema muted" data-q="peakTimes"></p>
  <div class="row ql-export">${action('report',icon('file',15)+'导出读数')+extra}</div></div>`
}
function drawChart(root,labels,kit,filename) {
  let type=labels[0][0],points=[]
  const render=(p=points)=>{
    points=p
    const [,title,unit,header]=labels.find(x=>x[0]===type)
    const vs=p.map(v=>v[type]),st=statistics(vs)
    for(const el of root.querySelectorAll('[data-line]'))el.setAttribute('aria-pressed',String(el.dataset.line===type))
    const head=kit.isPro()?header:title
    const peak=extremaTime(p,type)
    put(root,'peakTimes',st.n<2?'':st.min===st.max?'本段读数相同，未见变化。':'最低读数出现在 '+clock(peak.min)+'，最高读数出现在 '+clock(peak.max)+'。')
    const snap=vs.map((v,i)=>({v,i})).filter(z=>Number.isFinite(z.v))
    const V=(n)=>val(n,unit==='dBm'?' dBm':unit==='dB'?' dB':unit)
    put(root,'seriesLabel',head+' · '+unit);put(root,'count','最近 '+st.n+' 个有效读数')
    put(root,'first',snap.length?clock(p[snap[0].i].time):'');put(root,'last',snap.length>1?clock(p[snap[snap.length-1].i].time):'')
    for(const k of ['min','mean','max'])put(root,k,V(st[k]))
    put(root,'delta',st.delta===null?'—':signed(st.delta)+(unit==='dBm'?' dB':unit==='%'?' 个点':unit))
    const scale=Math.max(4,(st.max??0)-(st.min??0))
    const center=((st.max??0)+(st.min??0))/2
    let segs=[],next=[]
    for(const [i,v] of vs.entries()){
      if(!Number.isFinite(v)){if(next.length)segs.push(next);next=[];continue}
      next.push([p.length>1?+(8+i*484/(p.length-1)).toFixed(2):250,+(58-44*(v-center)/scale).toFixed(2)])
    }
    if(next.length)segs.push(next)
    const curve=segs.map(s=>'M'+s.join('L')+(s.length===1?'l.2 0':'')).join('')
    const shade=segs.map(s=>'M'+s.join('L')+'V112H'+s[0][0]+'Z').join('')
    $(root,'curve').setAttribute('d',curve);$(root,'curve').setAttribute('stroke',color(type))
    $(root,'shade').setAttribute('d',shade);$(root,'shade').setAttribute('fill',color(type))
    const dot=$(root,'endpt'),end=segs.length?segs[segs.length-1].slice(-1)[0]:null
    dot.hidden=!end
    if(end){dot.style.left=end[0]/5+'%';dot.style.top=end[1]/1.16+'%';dot.style.background=color(type)}
    put(root,'empty',st.n===0?'还没有可用读数':st.n===1?'等待下一次本页读数':'')
    $(root,'chart').setAttribute('aria-label',head+'，最低 '+V(st.min)+'，最高 '+V(st.max))
    $(root,'report').disabled=!labels.some(([k])=>p.some(r=>Number.isFinite(r[k])))
  }
  for(const el of root.querySelectorAll('[data-line]')) el.onclick=()=>{type=el.dataset.line;render()}
  $(root,'report').onclick=async()=>{
    const exportText=metricCsv(points,labels.map(([k,,u,name])=>[k,name+' ('+u+')']))
    if(await kit.confirm('导出本页读数？','CSV 仅含页面采样时间和各项数值。不含设备标识。请将文件保存在自己的设备上。','下载 CSV')) kit.download(filename,exportText,'text/csv;charset=utf-8')
  }
  return {render,reset(){type=labels[0][0];render()}}
}
const signalLabels=[['power','信号','dBm','接收功率 RSRP'],['snr','清晰度','dB','信噪比 SINR'],['quality','质量','dB','参考信号质量 RSRQ']]
const statLabels=[['temp','温度','℃','CPU 温度'],['mem','内存','%','内存占用'],['cpu','处理器','%','CPU 使用率']]
const radioFacts=(s)=>`<div class="panel"><h3>${s==='g4'?'4G · LTE':'5G · NR'} 后台字段</h3><div class="ql-fields">${field(s+'band','频段')+field(s+'power','RSRP')+field(s+'snr','SINR')+field(s+'quality','RSRQ')}</div></div>`
function signalLabel(v){
  if(v===null)return '暂无信号读数'
  return v>=-85?'信号较强':v>=-100?'信号适中':v>=-110?'信号偏弱':'信号较弱'
}
export function mountRadio(root,kit) {
  root.innerHTML=`<div class="stack">
  <div class="only-pro classic"><strong>01　射频性能增强</strong><span>可单独读取旧增强标记，不发射频控制指令</span></div>
  <div class="ql-radio-top">
   <div class="ql-hero">
    <div class="between"><span class="ql-eyebrow">${icon('network',17)} 接收信号</span><span class="ql-net" data-q="type"></span></div>
    <div class="ql-gauge-row"><div class="ql-arc"><svg viewBox="0 0 196 122" aria-hidden="true"><path d="M17 99A81 81 0 0 1 179 99" stroke="#ffffff2b" stroke-width="11" stroke-linecap="round" fill="none"/><path data-q="arc" d="M17 99A81 81 0 0 1 179 99" stroke="#8af0ce" stroke-width="11" pathLength="100" stroke-linecap="round" fill="none"/></svg><div><strong data-q="power">—</strong><small>dBm</small></div></div>
    <div class="ql-grade"><strong data-q="grade"></strong><span data-q="band"></span></div></div>
    <div class="ql-hero-footer"><span>越接近 0，接收越强</span><span>强弱为粗略参考</span></div>
   </div>
   <div class="panel ql-snapshot">
    <div class="between"><h3>连接概况</h3><span class="chip">后台读数</span></div>
    <div class="ql-fields">${field('snr','清晰度<span class="only-pro"> · SINR</span>')+field('quality','信号质量<span class="only-pro"> · RSRQ</span>')+field('clients','Wi-Fi 设备')+field('battery','剩余电量')}</div>
    <p class="muted" data-q="advice"></p>
    <small data-q="stability"></small>
   </div>
  </div>
  <div class="ql-radio-bottom">
    ${plotTemplate(signalLabels,'信号变化')}
    <div class="panel ql-compare"><div class="between"><h3>${icon('record')} 比一比放哪儿</h3>${action('wipe','清空','plain')}</div><p class="muted">等读数稳定后再记录。不用断网或测速。</p>
    <div class="between"><label class="row"><input type="checkbox" data-q="burst">每处连记 5 次，取中位数</label>${action('stopBurst','停止本轮','plain')}</div>
    <small data-q="progress" role="status" hidden></small>
    <div class="ql-pair">${['a','b'].map(k=>`<div><div><b>位置 ${k.toUpperCase()}</b><small data-q="${k}time">未记录</small></div><strong data-q="${k}power">—</strong>${action(k,'记下 '+k.toUpperCase(),k==='a'?'primary':'')}</div>`).join('')}</div>
    <div class="hint" data-q="cmp" aria-live="polite"></div>
    <div class="ql-pair-tools" hidden data-q="pairTools">${action('exportPair',icon('file',15)+'导出位置对比')}</div></div>
  </div>
  ${nearTemplate()}${extendedMarkup('radio')}
  <div class="only-pro stack"><div class="cols">${radioFacts('g5')+radioFacts('g4')}</div>
  <div class="ql-data" data-do="radioExtra"></div>
  <div class="panel stack"><h3>05　射频增强面版 · TurboACC</h3><p class="muted">可以读取已有参数，以下高权限控制仅列出限制。缓存可能同时包含两种制式的旧数据。</p>
  ${disabled('射频增强 / 测速锁','旧版需同时写入调制解调器与全局标记。上方读到的标记不能证明真实射频状态。普通性能模式在独立的温度与性能插件里。')}
  ${disabled('TCP 缓冲、拥塞算法与 DNS 缓存','修改内核参数或系统属性需要特权。此处不更改网络栈，预设值也不代表设备当前值。')}
  ${disabled('Flow 快速转发与硬件卸载','需要转发规则与硬件控制权限。可在流量账本观察整机速率，不以按钮判断卸载结果。')}
  ${disabled('一键加速、恢复节能、开机自启','批量写入和自启依赖设备权限。设置中的还原仅管本插件偏好。')}</div></div></div>`
  const chart=drawChart(root,signalLabels,kit,'qingliu-signal.csv')
  const near=installNear(root,kit),extra=installExtended(root,kit,'radio')
  let current=null,a=null,b=null,notice=''
  const series=spotWindow(),multi=$(root,'burst')
  const cancelRun=()=>{if(series.status()){series.cancel();notice='已停止本轮，原记录保留。';display()}}
  $(root,'stopBurst').onclick=cancelRun
  multi.onchange=()=>{notice='';display()}
  function display(){
    const live=series.status()
    multi.disabled=!!live
    $(root,'stopBurst').hidden=!live
    $(root,'progress').hidden=!multi.checked&&!notice
    put(root,'progress',live?'正在记录 '+live.place.toUpperCase()+' · '+live.count+' / 5。请保持位置，约每 '+kit.prefs().period+' 秒取样。若已暂停，请点「继续」。':
      notice||(multi.checked?'点记下后保持位置，自动再取 4 次。只读取页面缓存，数值可能重复。':''))
    for(const [k,pt] of [['a',a],['b',b]]){
      put(root,k+'time',pt?pt.network+' · '+clock(pt.time)+(pt.snr!==null?' · '+val(pt.snr,' dB'):'')+spotStamp(pt):'未记录')
      put(root,k+'power',pt?val(pt.power,' dBm'):'—')
      put(root,k,pt?'重记 '+k.toUpperCase():'记下 '+k.toUpperCase())
      $(root,k).disabled=!current||!!live
      $(root,k).classList.toggle('primary',k==='a'?!a:!!a&&!b)
    }
    put(root,'cmp',current||a||b?spotLabel(a,b):'需要可识别的 4G 或 5G 制式及对应信号值。')
    $(root,'wipe').disabled=!!live||!a&&!b
    $(root,'pairTools').hidden=!!live||!(a&&b)
  }
  $(root,'exportPair').onclick=async()=>{
    if(!a||!b)return
    const result=spotsCsv(a,b)
    if(await kit.confirm('导出 A、B 两处读数？','导出本页时间、制式、频段和信号数值。连续记录还会导出 5 次明细与各项中位数。不记录地理位置。','下载 CSV'))kit.download('qingliu-positions.csv',result,'text/csv;charset=utf-8')
  }
  for(const k of ['a','b'])$(root,k).onclick=async()=>{
    if(!current||series.status())return
    if(multi.checked){
      if((k==='a'?a:b)&&!await kit.confirm('重新连续记录位置 '+k.toUpperCase()+'？','集齐 5 次才替换这一处。中途取消会保留原记录。','重新记录'))return
      kit.fresh()
      if(!current||!kit.isLoggedIn()){notice='当前没有可记录的读数。';display();return}
      notice=''
      series.start(k,current)
      display()
      return
    }
    if((k==='a'?b:a)?.time===current.time)kit.fresh()
    const point=current
    if(!point)return
    if((k==='a'?a:b) && !await kit.confirm('替换位置 '+k.toUpperCase()+' 的读数？','仅覆盖本次比较中的一个位置，其他读数保留。','替换'))return
    notice='';if(k==='a')a=point;else b=point
    display()
  }
  $(root,'wipe').onclick=async()=>{if(await kit.confirm('清空两个位置的记录？','不会清空趋势曲线或改变网络设置。','清空')){a=null;b=null;notice='';display()}}
  function update(model) {
    const d=model.data
    current=basePoint(d,model.now)
    const captured=series.push(current)
    if(captured?.problem)notice=captured.problem
    else if(captured){
      if(captured.place==='a')a=captured.point
      else b=captured.point
      notice='位置 '+captured.place.toUpperCase()+' 已记满 5 次。数值为各指标中位数，时间为末次取样。'
    }
    put(root,'type',d.network||'制式未知');put(root,'power',val(d.power))
    put(root,'grade',signalLabel(d.power));put(root,'band',d.band?'频段 '+d.band:'频段未提供')
    const arc=$(root,'arc');arc.style.visibility=d.power===null?'hidden':'visible'
    arc.setAttribute('stroke-dasharray',Math.max(2,Math.min(100,(d.power+140)/.8))+' 100')
    put(root,'clients',val(d.clients,' 台'));put(root,'battery',val(d.battery,'%'))
    put(root,'snr',val(d.snr,' dB'));put(root,'quality',val(d.quality,' dB'))
    put(root,'advice',d.power===null?'当前后台未提供对应信号。没有主动查询设备。':d.snr!==null&&d.snr<3?'干扰可能较多，可比较开阔位置的信噪比。':d.power< -105?'可以比较窗边与室内，保持通风并避开阳光直晒。':'信号强度和网速是两回事。比较同一制式下的不同位置更有意义。')
    for(const q of ['g5','g4'])for(const f of ['power','snr','quality','band'])
      put(root,q+f,f==='band'?d[q][f]||'—':val(d[q][f],f==='power'?' dBm':' dB'))
    const stat=windowQuality(model.history)
    put(root,'stability',stat.n<2?'有两次以上读数后可比较波动。':'最近 '+stat.n+' 个有效读数 · 中位数 '+val(stat.median,' dBm')+' · 波动范围 '+val(stat.spread,' dB'))
    const detail=d.radioExtra
    pairs(at(root,'radioExtra'),[['5G 频点',val(detail.n)],['5G 带宽原值',detail.nWidth],['5G PCI',val(detail.nPci)],['5G RSSI',val(detail.nRssi,' dBm')],['4G 频点',val(detail.l)],['4G 带宽原值',detail.lWidth],['4G PCI',val(detail.lPci)],['4G RSSI',val(detail.lRssi,' dBm')]],true)
    chart.render(model.history);display();near.update();extra.update()
  }
  return {update,reset(){chart.reset();series.cancel();notice='';multi.checked=false;display()},
    conceal(reason){if(!reason)cancelRun();near.conceal(reason);extra.conceal(reason)},
    destroy(){series.cancel();near.conceal();extra.destroy()}}
}

function meter(k,title,u) {
  return `<div class="panel ql-vital"><div class="ql-meter" data-q="${k}Ring"><div><b data-q="${k}">—</b><small>${u}</small></div></div><div><h3>${title}</h3><div class="muted" data-q="${k}Text">暂无数据</div></div></div>`
}
export function mountState(root,kit) {
  root.innerHTML=`<div class="stack">
  <div class="only-pro classic"><strong>03　温度内存监管</strong><span>多温区 · 两级温度提醒 · 本机历史</span></div>
  <div class="ql-vitals">${meter('temp','处理器温度','℃')+meter('mem','内存占用','%')+meter('cpu','处理器负载','%')}</div>
  <div class="hint between" data-q="alertbox"><span class="ql-alert-line"><i data-q="lamp"></i><span data-q="alert" aria-live="polite"></span></span>${action('alarmConfig','提醒设置')}</div>
  <div class="cols">${plotTemplate(statLabels,'本页趋势',action('clearStats','清空趋势','plain'))}
  <div class="panel ql-cores"><div class="between"><h3><span class="only-pro">04　CPU 调节器 · </span>核心频率</h3><span class="chip">只读</span></div>
  <p class="muted">横条是当前频率占该核心最高频率的百分比，负载请看上方。</p>
  <div data-q="cores"></div><small data-q="coreNote"></small></div></div>
  ${vitalsMarkup()}${extendedMarkup('cpu')}
  <div class="only-easy muted">提醒只在本页显示，不控制散热、不结束后台进程。占用高不一定需要清缓存。</div>
  <div class="only-pro cols">
    <div class="panel stack"><h3>03　温度与内存操作</h3>
     ${disabled('清理内存 / 点击能量球降温','原功能会结束进程、改调速器或清理缓存。可用上方曲线观察趋势并在设置中开启本页提醒。')}
     ${disabled('温控灯部署、灯效、卸载与开机运行','普通灯光开关不能控制温控脚本。「页面提示灯」能自选两档颜色与呼吸效果，只在网页中显示。')}
    </div>
    <div class="panel stack"><h3>04　CPU 高级性能调节器</h3>
    ${disabled('大小核开关、调速器与手动锁频','调速器和频率可按权限读取，修改核心和策略依赖系统权限。频率为零也不代表关闭。')}
    ${disabled('提交设置 / 取消 CPU 自启','系统调节和开机持久化均需设备权限。还原本地偏好不会移除旧脚本。')}</div>
  </div></div>`
  const trend=drawChart(root,statLabels,kit,'qingliu-state.csv')
  const vitals=mountVitals(root,kit),extra=installExtended(root,kit,'cpu')
  let latest=null,after=-1,prev=''
  $(root,'alarmConfig').onclick=()=>kit.settings('heat')
  $(root,'clearStats').onclick=async()=>{
    if(await kit.confirm('清空本页状态趋势？','当前温度、内存、处理器的图表将重新开始。不会清理设备内存或改变其他页面。','清空趋势')){
      after=latest.now;update(latest)
    }
  }
  function update(m) {
    latest=m
    const d=m.data,p=kit.prefs(),current=m.history.filter(pt=>pt.time>after)
    const hits=[]
    const warning=warningText(d,p)
    if(warning)hits.push(warning)
    for(const [k,ceiling] of [['temp',100],['mem',100],['cpu',100]]) {
      const ring=$(root,k+'Ring')
      ring.style.setProperty('--amount',Math.min(100,100*(d[k]??0)/ceiling)+'%')
      ring.style.setProperty('--tone',color(k))
      put(root,k,val(d[k]));put(root,k+'Text',d[k]===null?'后台未提供':k==='temp'?'宿主温区最高值':k==='mem'?'系统总体占用':'当前使用率')
    }
    put(root,'alert',p.alarm?
      (hits.length?'达到提醒值 · '+hits.join(' / '):'本页提醒已开启 · '+p.heat+'℃ / '+p.ram+'%'+(d.temp===null||d.mem===null?' · 缺失指标不判断':'')):
      '温度与内存提醒默认关闭，开启后仅在本页提示。')
    $(root,'alertbox').classList.toggle('ql-warn',p.alarm&&hits.length>0)
    const lamp=$(root,'lamp')
    const high=(Number.isFinite(d.temp)&&d.temp>=p.heat)||(Number.isFinite(d.mem)&&d.mem>=p.ram)
    lamp.dataset.light=!p.alarm||d.temp===null&&d.mem===null?'neutral':high?'hot':hits.length?'warm':'ok'
    lamp.dataset.hue=pageHue(d,p)
    lamp.classList.toggle('ql-pulsing',Boolean(warning)&&p.pulse)
    vitals.update(m);extra.update()
    const serial=JSON.stringify(d.cores)
    if(prev!==serial){
      prev=serial
      const parent=$(root,'cores')
      parent.replaceChildren()
      for(const c of d.cores){
        const row=document.createElement('div');row.className='ql-core'
        const name=document.createElement('span'),num=document.createElement('b'),line=document.createElement('span'),fill=document.createElement('i')
        line.className='ql-track'
        name.textContent='CPU '+c.id;num.textContent=val(c.pct,'%')
        fill.style.width=(c.pct??0)+'%';line.append(fill)
        row.append(name,line,num)
        const detail=document.createElement('small')
        const mhz=c.max!==null&&c.max<=10000&&c.cur!==null&&c.cur<=c.max
        detail.textContent='负载 '+val(c.load,'%')+'　'+(mhz?'频率 ':'原始 ')+val(c.cur)+' / '+val(c.max)+(mhz?' MHz':'')
        row.append(detail);parent.append(row)
      }
      put(root,'coreNote',d.cores.length?'频率按公开实现以 MHz 显示，异常值按原数列出。0 不代表关核。':'当前后台没有提供核心频率。仍可查看已有的温度与占用。')
    }
    $(root,'clearStats').disabled=!current.length
    trend.render(current)
  }
  return {update,reset(){trend.reset();vitals.reset()},conceal(reason){vitals.conceal(reason);extra.conceal(reason)},destroy(){vitals.destroy();extra.destroy()}}
}
