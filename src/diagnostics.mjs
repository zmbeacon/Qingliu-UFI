import {parseReadout} from './device-read.mjs'
import {inventory,inventoryText} from './inventory.mjs'
import {differenceMarkup,mountDifference} from './difference.mjs'
import {elem,at,text,showFlag,trigger,msg,pairs,dataBox,unit,bars} from './details.mjs'
import {clock} from './data.mjs'
import {icon} from './icons.mjs'
const checkList=[
 ['网络信号',['network','power','snr','quality','band']],['设备状态',['temp','mem','cpu','battery']],
 ['流量字段',['rx','tx','monthlyRx','monthlyTx','daily','monthly','clients']],['USB 调试',['usb']]
]
export function mountTools(root,kit){
  root.innerHTML=`<div class="stack">
   <div class="classic only-pro"><strong>02　调试服务与 USB</strong><span>仅读取标记，不启动调试</span></div>
   <div class="panel stack">
     <div class="between"><h3>${icon('tools')} 调试状态</h3>${trigger('adb','读取无线状态','primary')}</div>
     <div class="ql-checks ql-three">${[['usbFlag','USB 调试开关'],['wireless','无线调试就绪'],['boot','无线自启偏好']].map(([key,name])=>`<div class="ql-f"><small>${name}</small><strong data-do="${key}">未读取</strong></div>`).join('')}</div>
     ${msg('adbMsg')}
     <p class="muted">右侧两项来自 UFI 本身的状态记录。就绪不等于此手机或电脑已授权。未就绪也不会触发重新连接。</p>
   </div>
   <details class="ql-details" data-do="usbPanel">
     <summary>核对 USB 的实际功能 <small>无需启动调试</small></summary>
     <div class="stack">
       <p>对照原厂开关、USB 配置和已启用功能中的 ADB 标记。只读取结果，不改变 USB 模式。</p>
       <div class="row">${trigger('usbReadFlags','核对 USB 功能','primary')+trigger('usbReadFile','导入只读记录')+trigger('usbReset','清除核对结果','plain')}</div>
       <input hidden type="file" accept=".log,.txt" data-do="usbFile" aria-label="USB 只读记录">
       ${msg('usbStatus')}
       <div data-do="usbFlags" class="ql-kv" hidden></div>
     </div>
   </details>
   <div class="cols">
    <section class="panel stack"><div class="between"><h3>USB 接口</h3>${trigger('usb','查看 USB 信息')}</div>
      ${msg('usbMsg')}<div class="ql-kv" data-do="usbInfo"></div>
      <p class="muted">角色由宿主推断。主机角色也可能仅表示接口未接线。速率是协商上限，不能当作实测网速。</p>
    </section>
    <section class="panel stack"><div class="between"><h3>整机连接数</h3>${trigger('conn','读取连接数')}</div>
      ${msg('connMsg')}<div data-do="connInfo" class="ql-minilines"></div>
      <p class="muted">只读整机各类连接计数，不读取网页、目的地址或具体应用。连接数和设备台数是不同概念。</p>
    </section>
   </div>
   <div class="panel stack">
     <div class="between"><h3>本页数据覆盖</h3>${trigger('diag','导出兼容摘要')}</div>
     ${dataBox('available')}
     <p class="muted">分子表示当前页面可用字段的数量，分母表示本插件关注的字段数量。缺少字段不代表设备故障。</p>
   </div>
   <section class="panel stack">
     <div class="between"><h3>检查旧插件文件</h3><span class="chip">离线 · 只看文本</span></div>
     <p>可找出同名条目、嵌套标记和脚本未闭合等问题。只查看以前已导出的 TXT，不进入设备后台。</p>
     <div class="row">${trigger('pick','选择插件 TXT','primary')+trigger('sample','查看虚构示例')+trigger('save','导出匿名清单')+trigger('forget','清空本页','plain danger')}</div>
     <input type="file" data-do="file" aria-label="旧插件清单 TXT" accept=".txt" hidden>
     ${msg('auditMsg')}
     <div data-do="auditResults" hidden>
       <div class="between"><label class="row"><input type="checkbox" data-do="filter">只看结构提醒</label>${trigger('names','显示条目名')}</div>
       <div data-do="pluginCards" class="ql-audit"></div>
     </div>
     <p class="muted">关键词只是线索，不说明脚本实际执行过，也不能证明文件安全。不会展开编码内容，可能漏报或误报。文件最大 2 MiB。</p>
   </section>
   ${differenceMarkup()}
   <div class="only-pro cols">
     <section class="panel stack">
       <h3>02　调试操作</h3>
       <div class="ql-na"><div class="between"><strong>切换有线调试、无线端口和服务重启</strong><span>暂不支持</span></div>
       <p>可能触发宿主高级服务、改变 USB 连接或影响当前网络。仅展示上方三种独立状态。已有普通终端采样可在信号或温度插件中导入。</p></div>
       <h3>07　权限与保护</h3>
       <div class="ql-na"><div class="between"><strong>Root、Magisk、FOTA 补丁检测</strong><span>暂不支持</span></div>
        <p>高级功能有可能提供临时高权限，这不能证明是否安装 Magisk。这里不扫描权限、补丁、系统包或启动脚本。</p></div>
     </section>
     <section class="panel stack">
      <h3>08　系统保护边界</h3>
      <div class="ql-na"><div class="between"><strong>启用、禁用、恢复及查询系统更新</strong><span>暂不支持</span></div><p>不改变现有保护，也不会打开、下载、应用或检查系统更新。不要求重启。</p></div>
      <div class="ql-na"><strong>UFI-TOOLS 软件</strong><p>管理软件与系统固件分别维护。本插件不处理它们的升级，也无法约束其他脚本自行联网。</p></div>
      <div class="ql-na"><strong>流量统计引擎</strong><p>统计引擎独立运行。这里不下载组件、不管理进程，不替换旧插件。</p></div>
     </section>
    </div>
  </div>`
  const q=k=>at(root,k), say=(k,msg)=>text(root,k,msg)
  let entries=null,revealed=false,revision=0,readSeq=0,loading=false,alive=true,summary='',lastOk=false
  const pending=new Set()
  const comparison=mountDifference(root,kit,example)
  const info={
   adb:'未读取无线状态。不会开启或唤醒调试。',
   usb:'尚未读取接口资料。',
   conn:'尚未读取连接计数。'
  }
  const names=Object.keys(info)
  let usbFlagSource='',usbGen=0,currentFlag=null
  function buttons(){
    for(const k of names)q(k).disabled=pending.has(k)||!kit.isLoggedIn()
    q('usbReadFlags').disabled=pending.has('flags')||!kit.isLoggedIn()
    q('usbReadFile').disabled=pending.has('flags')
    q('usbReset').disabled=pending.has('flags')||!usbFlagSource
  }
  function removeUsb(){
    usbFlagSource=''
    q('usbFlags').replaceChildren();q('usbFlags').hidden=true
    say('usbStatus','原厂开关和当前 USB 配置可能不同。记录不代表无线调试是否在线。')
    buttons()
  }
  async function readUsbFlags(file){
    if(pending.has('flags')||document.hidden||root.closest('[hidden]'))return
    const seq=++usbGen
    pending.add('flags');buttons()
    try{
      if(file&&(!/\.(txt|log)$/i.test(file.name)||!file.size||file.size>32768))throw Error()
      if(!file&&(!await kit.confirm('只核对两个 USB 标志？',(kit.simulation?'使用虚构状态。':'通过普通应用读取配置与当前功能中有没有 ADB，宿主可能记录返回值。')+'不会开启调试、改变连接或读取设备序列号。','核对')||seq!==usbGen))return
      const flags=file?parseReadout(await file.text()).usb:await kit.readUsbFlags()
      if(seq!==usbGen)return
      if(flags.config===null&&flags.state===null)throw Error()
      usbFlagSource=file?'file':'app'
      q('usbFlags').hidden=false
      const flag=x=>x===true?'包含 ADB':x===false?'未列出 ADB':'未知'
      pairs(q('usbFlags'),[['USB 目标配置',flag(flags.config)],['USB 现有功能',flag(flags.state)]])
      let note=file?'导入文本 · 来源及时间未经核验。':(kit.simulation?'虚构演示 · ':'读取时间 ')+clock(Date.now())+'。'
      if(!file&&currentFlag!==null&&flags.config!==null&&flags.config!==currentFlag)note+=' 目标配置与页面开关不同。'
      if(flags.state!==null&&flags.config!==null&&flags.state!==flags.config)note+=' 当前功能与配置不同。'
      say('usbStatus',note+' 仅反映 USB 功能列表，不能证明终端已获授权。')
    }catch{if(seq===usbGen)say('usbStatus','未取得有效的 USB 标志。请核对资料或权限。'+(usbFlagSource?' 下方仍为上一次记录。':''))}
    finally{if(seq===usbGen){pending.delete('flags');buttons()}}
  }
  q('usbReset').onclick=removeUsb
  q('usbReadFlags').onclick=()=>readUsbFlags(null)
  q('usbReadFile').onclick=()=>q('usbFile').click()
  q('usbFile').onchange=e=>{const file=e.target.files?.[0];e.target.value='';if(file)readUsbFlags(file)}
  removeUsb()
  function clear(){
    for(const k of names)say(k+'Msg',kit.isLoggedIn()?info[k]:'未登录或不在可识别的宿主页面。')
    for(const k of ['wireless','boot'])say(k,'未读取')
    q('usbInfo').replaceChildren();q('connInfo').replaceChildren()
    buttons()
  }
  function update(m){
    const d=m.data
    const stats=checkList.map(([label,fields])=>[label,fields.filter(f=>d[f]!==null).length+' / '+fields.length])
    pairs(q('available'),stats,true)
    currentFlag=d.usb
    say('usbFlag',showFlag(d.usb))
    summary=['澄流 · 页面字段摘要',new Date(m.now).toISOString(),kit.isPro()?'复杂模式':'简单模式',...stats.map(x=>x.join('　')),'不包含身份、地址、日志或权限判定。'].join('\n')
    const now=kit.isLoggedIn()
    if(now!==lastOk){
      revision++;usbGen++;pending.clear();lastOk=now;clear()
      if(!now&&usbFlagSource==='app')removeUsb()
    }
    buttons()
  }
  const load=async key=>{
    if(!kit.isLoggedIn()||pending.has(key))return
    const seq=revision
    pending.add(key);buttons()
    say(key+'Msg','正在读取本次状态…')
    try{
      const data=await ({adb:kit.readAdb,usb:kit.readUsb,conn:kit.readConnections})[key]()
      if(!alive||seq!==revision||!kit.isLoggedIn())return
      if(key==='adb'){
        say('wireless',data.active===true?'宿主报就绪':data.active===false?'未就绪':'未知')
        say('boot',showFlag(data.automatic))
      }else if(key==='usb'){
        const role=data.role==='gadget'?'外设':data.role==='host'?'主机 / 未连接':'未知'
        if(!data.speed&&!data.role&&!data.maxSpeed&&!data.devices)throw Error()
        pairs(q('usbInfo'),[['设备角色',role],['外设模式速率',data.speed||'未提供'],['主机模式最高速率',unit(data.maxSpeed,' Mbps')],['宿主列出的外设数',unit(data.devices?.length)]])
      }else{
        const top=Math.max(1,...Object.values(data).filter(Number.isFinite))
        bars(q('connInfo'),[['TCP 总计',data.tcp],['其中活跃',data.tcp_active],['其他 TCP',data.tcp_other],['UDP',data.udp],['TCP v6',data.tcp6],['UDP v6',data.udp6],['本地套接字',data.unix]].map(([k,v])=>[k,v,top,unit(v)]))
      }
      say(key+'Msg',(kit.simulation?'模拟读取':'本次读取')+' · '+clock(Date.now())+'。只代表当时的状态。')
    }catch{
      if(seq!==revision||!alive)return
      if(key==='adb'){say('wireless','未知');say('boot','未知')}
      else q(key+'Info').replaceChildren()
      say(key+'Msg','接口未返回有效数据。可能是缺少权限、未登录或当前机型不支持。')
    }finally{if(seq===revision){pending.delete(key);buttons()}}
  }
  for(const k of names)q(k).onclick=()=>load(k)
  q('diag').onclick=async()=>{
    const copy=summary
    if(await kit.confirm('导出兼容摘要？','仅保存采样时间、当前模式和字段计数，不包含身份或配置。','下载文本'))kit.download('qingliu-coverage.txt',copy)
  }
  function draw(){
    q('auditResults').hidden=!entries
    q('save').disabled=!entries||loading;q('forget').disabled=!entries||loading
    q('pluginCards').replaceChildren()
    q('pick').disabled=q('sample').disabled=loading
    if(!entries)return
    const rows=elem('div',undefined,'stack')
    entries.entries.forEach((row,i)=>{
      if(q('filter').checked&&!row.issues.length)return
      const div=elem('div',undefined,'ql-na')
      div.append(elem('strong',String(i+1).padStart(2,'0')+'　'+(revealed?row.name:'第 '+row.from+'–'+row.to+' 行')))
      div.append(elem('p',row.issues.join(' / ')||'未发现已知的结构问题',row.issues.length?'danger':''))
      if(row.labels.length)div.append(elem('small',row.labels.join(' · ')))
      rows.append(div)
    })
    if(!rows.childElementCount)rows.append(elem('p','当前筛选条件下没有条目。'))
    q('pluginCards').append(rows)
    say('names',revealed?'隐藏条目名':'显示条目名')
  }
  function forget(){
    entries=null;revealed=false;loading=false;q('filter').checked=false;draw()
    say('auditMsg','尚未选择文件。只分析你主动提供的副本。')
  }
  async function accept(file,sample=false){
    if(loading)return
    const current=++readSeq
    loading=true;draw()
    try{
      if(!sample&&(!file||!/[.]txt$/i.test(file.name)||file.size>2097152||!file.size))throw Error()
      const raw=sample?example():new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
      if(!alive||current!==readSeq)return
      const next=inventory(raw)
      if(entries&&!await kit.confirm('替换本页分析？','会移除上次分析结果，不改动原始 TXT。','替换'))return
      if(current!==readSeq||!alive)return
      entries=next;revealed=false;q('filter').checked=false
      say('auditMsg',(sample?'虚构练习 · ':'')+'识别 '+next.entries.length+' 项，'+next.risky+' 项有结构提醒。'+(next.warnings.length?'另有 '+next.warnings.length+' 处边界需核对。':'')+'未运行任何插件。')
    }catch{if(current===readSeq)say('auditMsg','未能识别文件。请选 UTF-8、2 MiB 以内，且有完整插件边界的旧 TXT。'+(entries?'上次结果仍在。':''))}
    finally{if(current===readSeq){loading=false;draw()}}
  }
  q('filter').onchange=draw
  q('pick').onclick=()=>q('file').click()
  q('file').onchange=e=>{const f=e.target.files?.[0];e.target.value='';if(f)accept(f)}
  q('sample').onclick=()=>accept(null,true)
  q('names').onclick=async()=>{
    if(!revealed&&!await kit.confirm('显示本页条目名？','名称可能含个人信息。切换模式或隐藏后会再次遮盖。','显示'))return
    revealed=!revealed;draw()
  }
  q('save').onclick=async()=>{
    if(!entries)return
    const data=inventoryText(entries)
    if(await kit.confirm('导出结构清单？','仅含序号、行号、分类与结构提醒，不包含名字和脚本原文。','下载 TXT'))kit.download('qingliu-inventory.txt',data)
  }
  q('forget').onclick=async()=>{if(await kit.confirm('清空本页分析结果？','原件不会修改。','清空'))forget()}
  function conceal(reason){
    comparison.conceal(reason)
    revision++;readSeq++;loading=false;revealed=false;draw()
    usbGen++
    for(const k of pending)say(k==='flags'?'usbStatus':k+'Msg','本次读取已取消。')
    pending.clear()
    if(!reason){clear();lastOk=false}
    buttons()
  }
  forget();clear()
  return {update,conceal,destroy(){comparison.destroy();alive=false;readSeq++;usbGen++;revision++;entries=null}}
}
function example(changed=false){
 const left=['<','!','-','-'].join(''),right=['-','-','>'].join(''),key=['KANO','PLUGIN'].join('_')+'_'
 const line=(kind,id)=>left+' ['+key+kind+'] 演示'+id+'.txt '+right
 const tag=['<','script>'].join(''),end=['<','/script>'].join('')
 if(changed)return [line('START','乙'),tag,end,line('END','乙'),line('START','丙'),tag,end,line('END','丙')].join('\n')
 return [line('START','甲'),tag,end,line('END','甲'),line('START','乙'),tag,line('END','乙')].join('\n')
}
