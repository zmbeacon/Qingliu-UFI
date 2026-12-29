import {numberIn,clock,format,statistics} from './data.mjs'
import {parseReadout} from './device-read.mjs'

export const elem=(tag,value,cls)=>{
  const n=document.createElement(tag)
  if(value!==undefined)n.textContent=value
  if(cls)n.className=cls
  return n
}
export const at=(root,k)=>root.querySelector('[data-do="'+k+'"]')
export function text(root,k,value){
  const n=at(root,k)
  if(n&&n.textContent!==String(value))n.textContent=String(value)
}
export const showFlag=v=>v===true?'开':v===false?'关':'未知'
export const unit=(v,s='')=>Number.isFinite(v)?format(v)+s:'—'
export function pairs(node,items,panel=false){
  const list=document.createDocumentFragment()
  for(const [k,v] of items){
    const cell=elem('div')
    cell.append(elem(panel?'small':'span',k),elem('b',v??'—'))
    list.append(cell)
  }
  node.replaceChildren(list)
}
export const trigger=(key,label,cls='')=>`<button data-do="${key}" type="button" class="${cls}">${label}</button>`
export const dataBox=k=>`<div class="ql-data" data-do="${k}"></div>`
export const msg=id=>`<div class="hint" role="status" data-do="${id}"></div>`
export function bars(node,items){
 const box=document.createDocumentFragment()
 for(const [label,v,max,display] of items){
   const part=elem('div'),track=elem('span',undefined,'track'),fill=elem('i')
   const ratio=Number.isFinite(v)&&max>0?Math.max(0,Math.min(v/max*100,100)):0
   fill.style.width=ratio+'%'
   track.append(fill);part.append(elem('span',label),track,elem('b',display));box.append(part)
 }
 node.replaceChildren(box)
}
export function extendedMarkup(section){
  const net=section==='radio'
  return `<details class="ql-details" data-do="extension">
  <summary>${net?'增强标记和网络参数':'调速器和可用频率'} <small>普通读取或导入无线 ADB 记录</small></summary>
  <div class="stack">
    <p class="ql-note">${net?'只读系统标记、拥塞算法、TCP 窗口和缓存参数。不能证明射频或硬件加速正在生效。':'查看前八个 CPU 核心可读的在线标志、频率和调速策略。字段缺失不表示核心已关闭。'}不会运行任何调优脚本。</p>
    <div class="row">
     ${trigger('readExt','普通权限读取一次','primary')+trigger('filePick','导入 ADB 记录')+trigger('pasteExt','粘贴记录')}
     <input hidden type="file" accept=".txt,.log" data-do="termFile" aria-label="选择记录">
     ${trigger('removeExt','清空结果','plain')}
    </div>
    <section class="stack" data-do="enterExt" hidden>
      <label>只粘贴已有的澄流采样结果，勿粘贴其他终端内容
        <textarea data-do="termText" maxlength="32769" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" rows="5" aria-label="已有采样结果"></textarea></label>
      <div class="row">${trigger('analyzeExt','读取并清空输入','primary')+trigger('cancelExt','收起')+trigger('discardExt','删除输入','plain danger')}</div>
    </section>
    <span class="muted" data-do="termNote">只接受本套件的 .txt / .log 记录，最多 32 KiB。不会打开调试、启动 ADB 或连接设备。没有已有授权的记录时，可以直接使用其他功能。</span>
    ${msg('extMessage')}
    <div class="stack" data-do="extResults" hidden></div>
  </div></details>`
}
export function installExtended(root,kit,section){
  const q=k=>at(root,k), record=q('extResults')
  let reading=false,gen=0,hasResult=false,fromApp=false
  const intro=()=>kit.simulation?'演示使用虚构参数。可以直接点普通权限读取，也可导入预览页底部的示例记录。':'页面不会连接调试服务。权限受限则只显示已获准的字段。'
  const say=s=>text(root,'extMessage',s)
  function showInput(v){
    q('enterExt').hidden=!v
    text(root,'pasteExt',v?'收起输入':q('termText').value?'继续粘贴':'粘贴记录')
  }
  const lockState=()=>{
    for(const k of ['filePick','analyzeExt','pasteExt','discardExt'])q(k).disabled=reading
    q('readExt').disabled=reading||!kit.isLoggedIn()
    q('removeExt').disabled=reading||!hasResult
  }
  function clear(){
    hasResult=fromApp=false;record.replaceChildren();record.hidden=true;lockState();say(intro())
  }
  function render(r){
    const data=elem('div',undefined,'ql-kv')
    if(section==='radio'){
      const x=r.radio
      if(!r.radioCount)throw Error('记录中没有可用的网络项。')
      pairs(data,[
        ['旧射频增强标记',showFlag(x.rf)],['当前 TCP 拥塞算法',x.cc||'未提供'],['可用算法',x.available.join(' · ')||'未提供'],
        ['TCP 窗口缩放',showFlag(x.window)],['接收缓冲 · 最小 / 默认 / 最大 (B)',x.rmem?.join(' / ')],
        ['发送缓冲 · 最小 / 默认 / 最大 (B)',x.wmem?.join(' / ')],['硬件转发属性',showFlag(x.offload)],['共享网络卸载偏好',showFlag(x.tether)],
        ['DNS 缓存条目属性',x.dnsSize],['DNS 缓存时间属性',unit(x.dnsTtl,' 秒')]
      ])
      const badge=data.firstElementChild.lastElementChild
      badge.className='ql-theme-token'
      badge.dataset.rf=x.rf===true?'on':x.rf===false?'off':'unknown'
      badge.textContent=x.rf===true?'标记为开':x.rf===false?'标记为关':'标记未知'
    }else{
      if(!r.cores.length)throw Error('记录中没有可用的核心参数。')
      for(const core of r.cores){
        const row=elem('div',undefined,'stack')
        const label=elem('strong','CPU '+core.id+'　'+(core.governor||'策略未知'))
        const caption=elem('span','在线标志 '+showFlag(core.online)+'　当前 / 上限 '+unit(core.cur===null?null:core.cur/1000)+' / '+unit(core.max===null?null:core.max/1000)+' MHz')
        const options=elem('small','可用策略　'+(core.policies.join('、')||'未提供'))
        const range=elem('small','可用频率　'+(core.freqs.length?core.freqs.map(v=>format(v/1000)).join('、')+' MHz':'未提供'))
        row.append(label,caption,options,range)
        data.append(row)
      }
      data.className='ql-raw-cores'
    }
    const source=r.source==='app'?(kit.simulation?'模拟的普通应用读取':'普通应用 · 本次读取'):'导入的 ADB 文本 · 来源与时间未经核实'
    record.replaceChildren(elem('strong',source+' · 本页 '+clock(Date.now())),data)
    record.hidden=false
    hasResult=true;fromApp=r.source==='app'
    say('只显示可核验的值。这里的历史记录和普通权限下的标记都不能证明具体系统功能已生效。')
  }
  async function take(kind,file){
    if(reading)return
    const current=++gen
    reading=true;lockState()
    try{
      if(kind==='app'){
        const agree=await kit.confirm('读取一次系统公开参数？',(kit.simulation?'模拟页只使用虚构读数。':'将向当前 UFI 普通应用接口发送固定只读采样。宿主可能记录命令及返回的数值。')+'不调用高级功能，不调整设备。'+(hasResult?'成功后会替换本页上次结果。':''),'读取一次')
        if(!agree||current!==gen)return
        say('正在读取可用字段…')
        const result=await kit.readExtended()
        if(current===gen)render(result)
      }else{
        if(kind==='file'&&(!file||file.size>32768||!file.size||!/\.(txt|log)$/i.test(file.name)))throw Error('请选择不超过 32 KiB 的 TXT 或 LOG 记录。')
        const text=kind==='file'?new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()):q('termText').value
        if(current!==gen)return
        if(kind==='paste'){q('termText').value='';showInput(false)}
        const result=parseReadout(text)
        if(hasResult&&!await kit.confirm('替换上次采样？','会覆盖本页显示的旧参数，不影响原始文件。','替换'))return
        if(current===gen)render(result)
      }
    }catch(e){
      if(current===gen)say((e instanceof TypeError?'文件编码不匹配，请选 UTF-8 文本。':String(e.message).slice(0,110))+(hasResult?' 上次的结果仍然保留。':''))
    }finally{if(current===gen){reading=false;lockState()}}
  }
  q('readExt').onclick=()=>take('app')
  q('filePick').onclick=()=>q('termFile').click()
  q('termFile').onchange=e=>{const f=e.target.files?.[0];e.target.value='';if(f)take('file',f)}
  q('analyzeExt').onclick=()=>take('paste')
  q('pasteExt').onclick=()=>{
    showInput(q('enterExt').hidden)
    if(!q('enterExt').hidden)q('termText').focus()
  }
  q('cancelExt').onclick=()=>showInput(false)
  q('discardExt').onclick=async()=>{
    if(q('termText').value&&!await kit.confirm('删除待分析的记录？','只清除粘贴框内的文字。','删除'))return
    q('termText').value='';showInput(false)
  }
  q('removeExt').onclick=async()=>{if(await kit.confirm('清空当前结果？','不会清除原文件或改变设备。','清空'))clear()}
  clear()
  return {
    update(){
      if(fromApp&&!kit.isLoggedIn())clear()
      if(!kit.isLoggedIn()&&!reading&&!hasResult)say('当前未登录。仍可以导入本地记录。')
      else if(!reading&&!hasResult&&q('extMessage').textContent.startsWith('当前未登录'))say(intro())
      lockState()
    },
    conceal(){
      gen++
      if(reading)say('已取消未完成的读取。')
      reading=false;lockState();showInput(false)
    },
    destroy(){gen++;q('termText').value='';clear()}
  }
}

const numeric=(v,a,b)=>{const n=numberIn(v,a,b);return Number.isInteger(n)?n:null}
export function radioList(data) {
  const validList=raw=>{
    if(typeof raw!=='string'||!raw||raw==='0'||!/^\d{1,3}(?:,\d{1,3}){0,47}$/.test(raw))return null
    const n=raw.split(',').map(v=>numeric(v,1,511))
    return n.includes(null)?null:[...new Set(n)]
  }
  const result={lte:validList(data.lte_band_lock),nr:validList(data.nr_band_lock),
    preference:/^[a-z0-9 +_/-]{1,24}$/i.test(String(data.net_select??''))?String(data.net_select):null}
  if(Array.isArray(data.neighbors))result.neighbors=data.neighbors.map(row=>({
    band:/^[nb]?\d{1,3}$/i.test(String(row.band??''))?String(row.band):'—',
    channel:numeric(row.earfcn,0,3279165),pci:numeric(row.pci,0,1007),
    rsrp:numberIn(row.rsrp,-156,-30),rsrq:numberIn(row.rsrq,-45,10),sinr:numberIn(row.sinr,-40,60)
  })).filter(x=>x.pci!==null||x.channel!==null||x.rsrp!==null)
  if(Array.isArray(data.locked))result.locked=data.locked.map(row=>({
    channel:numeric(row.earfcn,0,3279165),pci:numeric(row.pci,0,1007),rat:numeric(row.rat,0,99)
  })).filter(x=>x.channel!==null||x.pci!==null)
  return result
}
export function windowQuality(history){
  const a=history.slice(-12).map(s=>s.power).filter(Number.isFinite)
  const st=statistics(a),sorted=a.slice().sort((x,y)=>x-y)
  let median=null
  if(a.length){
    const i=Math.floor(a.length/2)
    median=sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2
  }
  return {median,n:st.n,spread:st.n<2?null:st.max-st.min}
}
export const nearTemplate=()=>`<details class="ql-details" data-do="near">
  <summary>附近的信号与已锁列表 <small>仅在点选后读取</small></summary><div class="stack">
   <div class="row">${trigger('readNear','读取网络详情','primary')+trigger('clearNear','收起并清除明细','plain')}</div>
   <p class="muted">读取邻区、锁定小区和频段设置，不选择基站。小区信息可能反映大致位置，页面隐藏时清除明细。</p>
   ${msg('nearMsg')}
   <div data-do="nearData" class="stack" hidden>
    <div class="ql-kv" data-do="bands"></div>
    <div class="between"><h3>附近小区</h3><label>排序　<select data-do="nearSort"><option value="rsrp">信号强度</option><option value="sinr">信噪比</option><option value="rsrq">信号质量</option></select></label></div>
    <div data-do="neighbors" class="ql-lines"></div>
    <h3>设备上报的锁定小区</h3><div data-do="locked" class="ql-lines"></div>
   </div>
  </div></details>`
export function installNear(root,kit){
 const q=k=>at(root,k)
 let data=null,generation=0,busy=false
 function reset(){
   data=null;q('nearData').hidden=true
   for(const k of ['bands','neighbors','locked'])q(k).replaceChildren()
   text(root,'nearMsg',kit.isLoggedIn()?'尚未主动查询。当前信号在上方。':'未登录，无法读取无线详情。')
   q('clearNear').disabled=true
 }
 function show(){
   if(!data)return
   const list=data.neighbors?.slice()
   const stat=q('nearSort').value
   if(list)list.sort((a,b)=>(b[stat]??-999)-(a[stat]??-999))
   const nodes=q('neighbors')
   nodes.replaceChildren()
   if(!list?.length)nodes.textContent=list?'本次未上报可识别的邻区。':'未提供邻区信息。'
   for(const c of list||[]){
     const row=elem('div'),label=elem('strong','频段 '+c.band+'　'+unit(c.rsrp,' dBm'))
     const info=elem('small','信噪比 '+unit(c.sinr,' dB')+'　质量 '+unit(c.rsrq,' dB')+'　频点 '+unit(c.channel)+'　PCI '+unit(c.pci))
     row.append(label,info);nodes.append(row)
   }
   const locked=q('locked')
   locked.replaceChildren()
   if(!data.locked?.length)locked.textContent=data.locked?'本次设备未列出锁定项。':'没有锁定列表字段。'
   for(const c of data.locked||[])locked.append(elem('div','制式码 '+unit(c.rat)+'　频点 '+unit(c.channel)+'　PCI '+unit(c.pci)))
   const desc=(v,prefix)=>v?.map(n=>prefix+n).join('、')||'未指定或未返回'
   pairs(q('bands'),[['网络偏好原值',data.preference],['4G 锁定频段',desc(data.lte,'B')],['5G 锁定频段',desc(data.nr,'N')]])
   q('nearData').hidden=false;q('clearNear').disabled=false
 }
 q('nearSort').onchange=show
 q('readNear').onclick=async()=>{
  if(busy||!kit.isLoggedIn())return
  const thisTime=++generation
  busy=true;q('readNear').disabled=true
  text(root,'nearMsg','正在读取当前页面所属设备的无线资料…')
  try{
    const next=radioList(await kit.readRadio())
    if(thisTime!==generation)return
    data=next;show()
    text(root,'nearMsg','本次读取 '+clock(Date.now())+'。仅供比较，邻区不一定能驻留。')
  }catch{if(thisTime===generation)text(root,'nearMsg','未取得最新无线资料。'+(data?'仍展示上次结果。':''))}
  finally{if(thisTime===generation){busy=false;q('readNear').disabled=!kit.isLoggedIn()}}
 }
 q('clearNear').onclick=()=>{generation++;busy=false;reset();q('near').open=false;q('readNear').disabled=!kit.isLoggedIn()}
 reset()
 return {
  update(){if(!kit.isLoggedIn()&&data)reset();q('readNear').disabled=busy||!kit.isLoggedIn()
    if(!busy&&!data&&kit.isLoggedIn()&&q('nearMsg').textContent.startsWith('未登录'))reset()},
  conceal(reason){
    generation++;busy=false
    if(!reason){reset();q('near').open=false}
    else if(q('nearMsg').textContent.startsWith('正在'))text(root,'nearMsg','本次读取已取消。')
    q('readNear').disabled=!kit.isLoggedIn()
  }
 }
}
