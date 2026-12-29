import {preferences, DEFAULTS, seriesState, clock, numberIn, warningText} from './data.mjs'
import {mountRadio,mountState,mountTools} from './views.mjs'
import {mountTraffic} from './traffic.mjs'
import {icon} from './icons.mjs'
import common from './main.css'
import trafficStyle from './traffic.css'

const ID='qingliu-local-v1-widget', KEY='qingliu.local.preferences.v1'
const tabs=[
 ['network','网络','信号与位置','网络与射频控制台',mountRadio],
 ['state','状态','设备状态','温度内存监管与 CPU 调节器',mountState],
 ['traffic','流量','流量与用量','设备流量监控 · 本地分析',mountTraffic],
 ['tools','维护','权限与兼容性','调试、权限和系统保护',mountTools]
]
const cmd=(id,lbl,cls='')=>`<button type="button" data-act="${id}" class="${cls}">${lbl}</button>`
const topIcon=(id,key,name)=>`<button type="button" class="plain ql-iconbtn" data-act="${id}" aria-label="${name}" title="${name}">${icon(key,20)}</button>`
function install(anchor,fallback) {
  if(document.getElementById(ID))return
  const host=document.createElement('div');host.id=ID
  if(typeof host.attachShadow!=='function'){host.textContent='澄流需要支持 Shadow DOM 的浏览器。';anchor.appendChild(host);return}
  const shadow=host.attachShadow({mode:'closed'})
  let pref=DEFAULTS, guided=false, stored=true, alive=true, pause=false, collapsed=false
  let current='network', model, timer, toastTimer, pendingDialog=null
  const series=seriesState(),mods={},downloads=new Map()
  try{
    const local=JSON.parse(localStorage.getItem(KEY)||'{}')
    pref=preferences(local);guided=local?.intro===true
  }catch{stored=false}
  const style=document.createElement('style')
  style.textContent=[common,trafficStyle].join('\n')
  const shell=document.createElement('section')
  shell.className='ql';shell.setAttribute('aria-label','澄流本地助手')
  shell.innerHTML=`<header class="ql-head"><div class="ql-logotype"><span class="ql-logo">${icon('wave',25)}</span><b>澄流</b><span>本地助手</span></div>
   <div class="row ql-head-actions"><div class="ql-seg" role="group" aria-label="界面模式">${cmd('easy','简单')+cmd('pro','复杂')}</div>
   ${topIcon('help','help','使用指引')+topIcon('settings','tune','设置')+topIcon('fold','down','收起澄流')}</div></header>
   <div class="ql-inside">
    <nav class="ql-nav" aria-label="工作区">${tabs.map(([id,label])=>`<button type="button" data-tab="${id}">${icon(id,19)}<span>${label}</span></button>`).join('')}</nav>
    <div class="ql-main">
     <div class="ql-welcome" hidden><span class="ql-leaf">${icon('safe',23)}</span><div><strong>第一次用？试试比较两个位置。</strong><p>先记下 A，换个位置等读数稳定，再记下 B。没有读数时也可在流量页分析 CSV。</p></div><div class="row ql-intro-action">${cmd('tour','去记录','primary')+cmd('dismiss','知道了','plain')}</div></div>
     <div class="between ql-overline"><h2 id="title"></h2><div class="row ql-samplebar"><span id="clock"></span>${cmd('snap',icon('sample',15)+'取样','plain')+cmd('pause',icon('pause',15)+'暂停','plain')}</div></div>
     <p role="status" class="hint" id="status" hidden></p>
     <div class="hint ql-warn between" id="notice" hidden><span id="noticeText" aria-live="polite"></span>${cmd('noticeGo','查看状态','plain')}</div>
     ${tabs.map(([id,label])=>`<section data-view="${id}" aria-label="${label}" hidden></section>`).join('')}
    </div>
    <footer class="ql-footer between"><span>${icon('safe',15)} 仅读取页面已有字段 · 不控制设备</span><span>澄流 1.0　<span id="store"></span></span></footer>
   </div>
   <div id="toast" role="status" hidden></div>
   <dialog id="box" aria-labelledby="boxTitle"><div class="between"><h2 id="boxTitle">设置</h2>${topIcon('close','close','关闭对话框')}</div><div id="content"></div></dialog>`
  shadow.append(style,shell)
  const get=selector=>shadow.querySelector(selector)
  const btn=k=>get('[data-act="'+k+'"]')
  const set=(selector,text)=>{const el=get(selector);if(el.textContent!==text)el.textContent=text}
  const box=get('#box'), content=get('#content')
  if(fallback)anchor.appendChild(host);else anchor.insertAdjacentElement('afterend',host)
  function save(patch) {
    pref=preferences({...pref,...patch})
    try{localStorage.setItem(KEY,JSON.stringify({...pref,intro:guided}));stored=true}
    catch{stored=false}
    set('#store',stored?'本机偏好':'仅本页偏好')
  }
  function toast(text,kind='info'){
    if(!alive)return
    const el=get('#toast')
    clearTimeout(toastTimer)
    el.hidden=false;el.textContent=text;el.dataset.kind=kind
    toastTimer=setTimeout(()=>{el.hidden=true},kind==='warn'?4400:2350)
  }
  function close(ok=false) {
    if(box.open&&typeof box.close==='function')box.close()
    box.removeAttribute('open');content.replaceChildren()
    const fn=pendingDialog;pendingDialog=null
    if(fn)fn(ok)
  }
  function modal(title){
    if(box.hasAttribute('open'))close()
    set('#boxTitle',title)
    content.replaceChildren()
    if(typeof box.showModal==='function')box.showModal()
    else box.setAttribute('open','')
    box.scrollTop=0
  }
  function confirm(title,body,okLabel='确认') {
    if(!alive||document.hidden||collapsed||pendingDialog)return Promise.resolve(false)
    modal(title)
    const p=document.createElement('p');p.textContent=body;p.className='ql-modal-body'
    const row=document.createElement('div');row.className='row ql-modal-actions'
    const cancel=document.createElement('button'),ok=document.createElement('button')
    cancel.type=ok.type='button';cancel.textContent='取消';ok.textContent=okLabel
    cancel.dataset.answer='no';ok.dataset.answer='yes';ok.className='primary'
    cancel.onclick=()=>close();ok.onclick=()=>close(true)
    row.append(cancel,ok);content.append(p,row);cancel.focus()
    return new Promise(resolve=>{pendingDialog=resolve})
  }
  function download(filename,text,mime='text/plain;charset=utf-8'){
    if(!alive||collapsed||document.hidden)return false
    let url=null
    try{
      url=URL.createObjectURL(new Blob([text],{type:mime}))
      const link=document.createElement('a')
      link.download=filename;link.href=url;link.hidden=true
      shell.append(link);link.click();link.remove()
      downloads.set(url,setTimeout(()=>{URL.revokeObjectURL(url);downloads.delete(url)},30000))
      toast('已发起本地下载，请查看浏览器下载记录。')
      return true
    }catch{
      if(url)URL.revokeObjectURL(url)
      toast('浏览器未能发起下载。请允许本地文件下载后重试。','warn')
      return false
    }
  }
  function settings(focus){
    conceal()
    modal('澄流设置')
    content.innerHTML=`<div class="stack ql-form">
      <p class="muted">只保存界面、采样间隔、提醒阈值与流量预算。文件和报表内容不会写入浏览器存储。</p>
      <label>界面模式<select name="mode"><option value="0">简单 · 常用操作</option><option value="1">复杂 · 展开更多读数</option></select></label>
      <label>本页读数间隔<select name="period">${[2,5,10,30].map(n=>`<option value="${n}">每 ${n} 秒</option>`).join('')}</select></label>
      <label class="row"><input type="checkbox" name="alarm">达到阈值时在澄流内提示</label>
      <div class="cols"><label>处理器温度（35–100℃）<input type="number" inputmode="numeric" name="heat" min="35" max="100"></label><label>内存占用（50–100%）<input type="number" inputmode="numeric" name="ram" min="50" max="100"></label></div>
      <p class="muted">这是便于观察的个人提醒值，不是设备安全极限。流量预算可在流量页调整。${stored?'偏好按当前浏览器和站点保存。':'此浏览器无法保存偏好，将只在本页生效。'}</p>
      <p id="formWarn" class="danger" role="alert" hidden></p>
      <div class="between">${cmd('defaults','恢复默认','plain danger')+cmd('apply','保存设置','primary')}</div></div>`
    const input=k=>content.querySelector('[name="'+k+'"]')
    input('mode').value=pref.pro?'1':'0';input('alarm').checked=pref.alarm
    for(const k of ['period','heat','ram'])input(k).value=pref[k]
    if(focus==='heat')input('alarm').focus()
    btn('apply').onclick=()=>{
      const heat=numberIn(input('heat').value,35,100),ram=numberIn(input('ram').value,50,100)
      if(!Number.isInteger(heat)||!Number.isInteger(ram)){
        get('#formWarn').hidden=false
        set('#formWarn','请按提示填写有效范围内的整数。')
        input(!Number.isInteger(heat)?'heat':'ram').focus();return
      }
      save({heat,ram,period:Number(input('period').value),alarm:input('alarm').checked,pro:input('mode').value==='1'})
      close();applyMode();schedule()
      toast(stored?'设置已保存在当前浏览器。':'只能在当前页生效。','ok')
    }
    btn('defaults').onclick=async()=>{
      close()
      if(!await confirm('恢复默认偏好？','恢复简单模式、5 秒间隔、关闭提醒、取消月预算。保留当前文件、会话记录和所有设备设置。','恢复默认')){if(alive&&!document.hidden&&!collapsed)settings();return}
      save(DEFAULTS);pause=false
      for (const id in mods)invoke(id,'reset')
      applyMode();schedule();toast('已恢复澄流默认偏好。','ok')
    }
  }
  function guide(){
    conceal()
    modal('几分钟上手')
    content.innerHTML=`<div class="stack ql-form">
     <p class="hint">免 Root · 不请求外网 · 不写设备。所有采样都来自当前页面已有字段。其他插件和 UFI 仍可能自行联网。</p>
     <div><h3>1　找个信号好的位置</h3><p>在网络页记下 A 和 B。尽量用同一制式、同一时间段比较。未显示信号时可先试本地工具。</p></div>
     <div><h3>2　看温度和用量</h3><p>状态页显示趋势，设置中可开页面提醒。流量页填写月预算，留两个快照可看区间差值。</p></div>
     <div><h3>3　用一份报表练习</h3><p>在流量页打开「旧表排行」，选择九列 CSV。可按报表周期或导出当日查看用量，备注与分组只留在本页。建议使用脱敏副本。</p></div>
     <p class="muted">简单和复杂模式共用数据。取样只读取宿主缓存，不能证明字段刚刚刷新。收起澄流或隐藏网页会暂停采样。刷新或关闭页面将清除未导出的会话内容。</p>
     ${cmd('done','明白了','primary')}</div>`
    btn('done').onclick=()=>{dismiss();close()}
  }
  function dismiss(){guided=true;get('.ql-welcome').hidden=true;save({})}
  function invoke(id,op,...args){
    try{mods[id]?.[op]?.(...args)}
    catch{
      try{mods[id]?.destroy?.()}catch{}
      mods[id]=null
      const root=get('[data-view="'+id+'"]')
      root.textContent='此工作区无法正常显示，已单独停用。请保留原文件，其他区域仍可用。'
    }
  }
  function title() {const t=tabs.find(v=>v[0]===current);set('#title',t[pref.pro?3:2])}
  function render() {
    if(!model)return
    let msg=({absent:'未连接 UFI 页面。仍可分析本地文件。',unknown:'无法确认登录状态，不读取设备字段。可使用离线文件工具。',locked:'后台未登录。设备数据不可用，本地文件工具仍可使用。'})[model.status]||''
    if(model.still)msg='本页读数已超过一分钟未变化。可能是后台缓存，不代表设备刚刚上报。'
    const d=model.data
    if(model.status==='ok'&&!d.cores.length&&[...Object.values(d.g5),...Object.values(d.g4),d.network,d.rx,d.tx,d.temp,d.mem,d.cpu,d.clients,d.battery,d.monthly,d.daily,d.monthlyRx,d.monthlyTx,d.cycle,d.usb].every(v=>v===null))msg='当前宿主没有提供可识别的字段。本地工具仍可用。'
    get('#status').hidden=!msg;set('#status',msg)
    const warning=warningText(d,pref)
    get('#notice').hidden=!warning||current==='state'
    set('#noticeText',warning?'达到自设提醒值 · '+warning:'')
    btn('tour').hidden=!Number.isFinite(d.power)
    set('#clock',(pause?'已暂停 · ':'本页 ')+clock(model.now))
    if(btn('pause').dataset.paused!==String(pause)){
      btn('pause').dataset.paused=String(pause)
      btn('pause').innerHTML=pause?icon('play',15)+'继续':icon('pause',15)+'暂停'
    }
    invoke(current,'update',model)
  }
  function sample(){
    if(!alive||document.hidden||collapsed)return
    let src
    try{src=window.UFI_DATA}catch{}
    model=series.sample(src)
    render()
  }
  function schedule(){
    clearInterval(timer);timer=null
    if(alive&&!document.hidden&&!collapsed&&!pause)timer=setInterval(sample,pref.period*1000)
  }
  function conceal(){
    invoke('traffic','conceal')
  }
  function applyMode(){
    conceal()
    shell.dataset.mode=pref.pro?'pro':'easy'
    btn('easy').setAttribute('aria-pressed',String(!pref.pro));btn('pro').setAttribute('aria-pressed',String(pref.pro))
    for(const id in mods)invoke(id,'mode',pref.pro)
    title();render()
  }
  function navigate(id){
    if(current!==id)conceal()
    current=id
    for(const x of shadow.querySelectorAll('[data-tab]'))x.setAttribute('aria-pressed',String(x.dataset.tab===id))
    for(const el of shadow.querySelectorAll('[data-view]'))el.hidden=el.dataset.view!==id
    get('.ql-welcome').hidden=guided||id!=='network'
    title();render()
  }
  function visibility(){
    if(document.hidden){
      conceal()
      if(pendingDialog)close()
    }else if(!collapsed&&!pause)sample()
    schedule()
  }
  function fold(){
    collapsed=!collapsed
    get('.ql-inside').hidden=collapsed
    btn('fold').setAttribute('aria-expanded',String(!collapsed))
    btn('fold').title=collapsed?'展开澄流':'收起澄流';btn('fold').setAttribute('aria-label',btn('fold').title)
    conceal()
    if(!collapsed&&!pause)sample()
    schedule()
  }
  function destroy(){
    if(!alive)return
    alive=false;clearInterval(timer);clearTimeout(toastTimer);removal.disconnect()
    document.removeEventListener('visibilitychange',visibility)
    window.removeEventListener('pagehide',pagehide)
    window.removeEventListener('pageshow',pageshow)
    for(const [url,h] of downloads){clearTimeout(h);URL.revokeObjectURL(url)}
    downloads.clear();close()
    for(const id in mods)invoke(id,'destroy')
    series.clear()
  }
  function pagehide(e){if(!e.persisted)destroy();else {clearInterval(timer);conceal();close()}}
  function pageshow(e){if(e.persisted)visibility()}
  const removal=new MutationObserver(()=>{if(!host.isConnected)destroy()})
  const kit={isPro:()=>pref.pro,prefs:()=>pref,save,toast,confirm,download,settings,fresh:sample}
  for(const [id,,, ,mount] of tabs){
    const node=get('[data-view="'+id+'"]')
    try{mods[id]=mount(node,kit)||{}}
    catch{node.textContent='当前浏览器无法加载该工作区，其他工作区仍可用。'}
  }
  for(const b of shadow.querySelectorAll('[data-tab]'))b.onclick=()=>navigate(b.dataset.tab)
  btn('easy').onclick=()=>{if(pref.pro){save({pro:false});applyMode()}}
  btn('pro').onclick=()=>{if(!pref.pro){save({pro:true});applyMode()}}
  btn('fold').onclick=fold;btn('fold').setAttribute('aria-expanded','true')
  btn('help').onclick=guide;btn('settings').onclick=()=>settings()
  btn('close').onclick=()=>close()
  box.addEventListener('cancel',e=>{e.preventDefault();close()})
  shell.addEventListener('keydown',e=>{if(e.key==='Escape'&&box.hasAttribute('open')){e.preventDefault();close()}e.stopPropagation()})
  for(const name of ['input','change','click','paste','keyup','submit'])shell.addEventListener(name,e=>e.stopPropagation())
  btn('dismiss').onclick=dismiss
  btn('tour').onclick=()=>{
    const next=get('[data-q="a"]').textContent.includes('重记')?get('[data-q="b"]'):get('[data-q="a"]')
    dismiss()
    next.scrollIntoView({block:'center',behavior:'auto'});next.focus({preventScroll:true})
  }
  btn('noticeGo').onclick=()=>navigate('state')
  btn('pause').onclick=()=>{pause=!pause;if(!pause)sample();else render();schedule()}
  btn('snap').onclick=()=>{sample();toast('已读取当前页面缓存，未主动请求设备。')}
  set('#store',stored?'本机偏好':'仅本页偏好')
  applyMode();navigate('network')
  document.addEventListener('visibilitychange',visibility)
  window.addEventListener('pagehide',pagehide);window.addEventListener('pageshow',pageshow)
  removal.observe(document.documentElement,{subtree:true,childList:true})
  sample();schedule()
}
function boot(){
  if(document.getElementById(ID))return
  const anchor=document.querySelector('.functions-container')
  const fallback=document.querySelector('.container')||document.querySelector('main')||document.body
  if(!anchor&&!fallback)return
  install(anchor||fallback,!anchor)
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true})
else boot()
