import {preferences, DEFAULTS, seriesState, clock, numberIn} from './data.mjs'
import {makeHost,markedSession,isLanPage} from './host.mjs'
import {icon} from './icons.mjs'
import common from './main.css'

const cmd=(id,text,cls='')=>`<button type="button" data-act="${id}" class="${cls}">${text}</button>`
const iconBtn=(id,key,title)=>`<button type="button" class="plain ql-iconbtn" data-act="${id}" aria-label="${title}" title="${title}">${icon(key,19)}</button>`
const demoHost=()=>{
  // File-based preview only. A real host can never opt in by setting a page global.
  if(!['file:','about:'].includes(location.protocol))return null
  try{return document.querySelector('meta[name=ql-offline]')?.content==='v2'?window[Symbol.for('qingliu.offline.2')]||null:null}catch{return null}
}
export function boot(meta,mount,extensionCss=''){
  const id='qingliu-2-'+meta.id, key='qingliu.v2.'+meta.id+'.prefs'
  const start=()=>{if(!document.getElementById(id)&&document.body)install(id,key,meta,mount,extensionCss)}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true})
  else start()
}
function install(id,key,meta,mount,extensionCss){
  const demo=demoHost()
  const anchor=document.querySelector('.functions-container')
  const fallback=document.querySelector('.container')||document.querySelector('main')||document.body
  const host=document.createElement('div')
  host.id=id;host.setAttribute('data-qingliu',meta.id);host.dataset.order=meta.no
  const slots=[...document.querySelectorAll('div[data-qingliu][data-order]')].filter(e=>/^qingliu-2-/.test(e.id)&&e.id!==id)
  const before=slots.filter(e=>e.dataset.order>meta.no).sort((a,b)=>a.dataset.order.localeCompare(b.dataset.order))[0]
  if(before)before.before(host)
  else if(slots.length)slots[slots.length-1].after(host)
  else if(anchor)anchor.after(host)
  else fallback.append(host)
  if(typeof host.attachShadow!=='function'){
    host.textContent='澄流需要支持 Shadow DOM 的浏览器。'
    return
  }
  const shadow=host.attachShadow({mode:'closed'})
  let alive=true,collapsed=!demo&&slots.length>0,paused=false,guided=false,stored=true
  let hiddenByDemo=!!demo&&!demo.show(meta.id),pref=DEFAULTS,timer,toastTimer,pending=null
  let model=null,mod=null,suspended=false,priorFocus=null,sessionBlocked=false,blockedUntil=0,mounted=false
  const series=seriesState(),files=new Map()
  try{
    const raw=localStorage.getItem(key)
    const record=raw?.length<=2048?JSON.parse(raw):{}
    pref=preferences(record);guided=record?.intro===true
    if(!demo)collapsed=typeof record?.folded==='boolean'?record.folded:collapsed
  }catch{stored=false}
  const style=document.createElement('style')
  style.textContent=common+'\n'+extensionCss
  const shell=document.createElement('section')
  shell.className='ql';shell.dataset.plugin=meta.id;shell.setAttribute('aria-label','澄流 · '+meta.name)
  shell.innerHTML=`<header class="ql-head">
    <div class="ql-title"><span class="ql-logo">${icon(meta.id,22)}</span><div><span>澄流　/　${meta.no}</span><h2>${meta.name}</h2></div></div>
    <div class="row ql-head-actions">
      <div class="ql-seg" role="group" aria-label="界面模式">${cmd('easy','简单')+cmd('pro','复杂')}</div>
      ${iconBtn('help','help','使用指引')+iconBtn('settings','tune','设置')+iconBtn('fold','down','收起插件')}
    </div>
  </header>
  <div class="ql-inside">
    <div class="ql-main">
      <div class="ql-welcome" hidden><span class="ql-leaf">${icon('safe',22)}</span>
        <div><strong>${meta.lead}</strong><p>${meta.intro}</p></div>
        <div class="row ql-intro-action">${cmd('tour',meta.primary,'primary')+cmd('dismiss','知道了','plain')}</div>
      </div>
      <div class="between ql-overline"><div><h3 id="title"></h3><span class="ql-minor only-pro">原插件　${meta.old}</span></div>
       <div class="row ql-samplebar"><span id="clock"></span>${cmd('snap',icon('sample',15)+'取样','plain')+cmd('pause','暂停','plain')}</div>
      </div>
      <p id="status" class="hint" role="status" hidden></p>
      <section data-work="${meta.id}" aria-label="${meta.name}功能"></section>
    </div>
    <footer class="ql-footer between"><span>${icon('safe',16)} ${meta.footer}</span><span>澄流 2.0　<span id="store"></span></span></footer>
  </div>
  <div id="toast" role="status" hidden></div>
  <dialog id="box" aria-labelledby="boxTitle"><div class="between"><h2 id="boxTitle"></h2>${iconBtn('close','close','关闭对话框')}</div><div id="content"></div></dialog>`
  shadow.append(style,shell)
  const get=q=>shadow.querySelector(q),btn=k=>get('[data-act="'+k+'"]')
  const set=(q,value)=>{const el=get(q);if(el&&el.textContent!==value)el.textContent=value}
  const box=get('#box'),content=get('#content'),area=get('[data-work]'),intro=get('.ql-welcome')
  const visible=()=>alive&&host.isConnected&&!document.hidden&&!collapsed&&!hiddenByDemo&&!suspended
  const source=()=>{
    if(sessionBlocked)return null
    try{
      if(!demo&&(!isLanPage(window)||!markedSession()))return null
      return window.UFI_DATA
    }catch{return null}
  }
  const logged=()=>{try{return visible()&&source()?.loginfo==='ok'}catch{return false}}
  const api=makeHost(meta.id,{logged,visible,invalidate:()=>{
    sessionBlocked=true;blockedUntil=Date.now()+900
    conceal();close();sample()
  }},demo?.adapter||null)
  function save(patch){
    pref=preferences({...pref,...patch})
    try{
      const record={...pref,intro:guided}
      if(!demo)record.folded=collapsed
      localStorage.setItem(key,JSON.stringify(record))
      stored=true
    }catch{stored=false}
    storeLabel()
  }
  function storeLabel(){set('#store',stored?'本机偏好':'偏好仅本页')}
  function toast(text,kind='info'){
    if(!alive||hiddenByDemo)return
    const el=get('#toast')
    clearTimeout(toastTimer);el.hidden=false;el.textContent=text;el.dataset.kind=kind
    toastTimer=setTimeout(()=>{el.hidden=true},kind==='warn'?4500:2400)
  }
  function download(filename,text,mime='text/plain;charset=utf-8'){
    if(!visible()||!/^[\w.\- \u4e00-\u9fff]{1,150}$/.test(filename))return false
    let url,link
    try{
      url=URL.createObjectURL(new Blob([text],{type:mime}))
      link=document.createElement('a')
      link.download=filename;link.href=url;link.hidden=true;shell.append(link);link.click()
      files.set(url,setTimeout(()=>{URL.revokeObjectURL(url);files.delete(url)},30000))
      toast('已发起本地下载，请核对浏览器下载记录。','ok')
      return true
    }catch{
      if(url)URL.revokeObjectURL(url)
      toast('当前浏览器未能发起下载。内容仍在本页。','warn')
      return false
    }finally{link?.remove()}
  }
  function close(ok=false){
    if(box.open&&typeof box.close==='function')box.close()
    box.removeAttribute('open');content.replaceChildren()
    const fn=pending;pending=null
    if(priorFocus?.isConnected&&visible())priorFocus.focus({preventScroll:true})
    priorFocus=null
    fn?.(ok)
  }
  function modal(title){
    if(box.hasAttribute('open'))close()
    priorFocus=shadow.activeElement
    set('#boxTitle',title)
    if(typeof box.showModal==='function')box.showModal()
    else box.setAttribute('open','')
    box.scrollTop=0
  }
  function confirm(title,body,okLabel='确认',signal){
    if(signal?.aborted||!visible()||pending||box.hasAttribute('open'))return Promise.resolve(false)
    modal(title)
    const p=document.createElement('p');p.textContent=body;p.className='ql-modal-body'
    const row=document.createElement('div');row.className='row ql-modal-actions'
    const no=document.createElement('button'),yes=document.createElement('button')
    no.type=yes.type='button';no.dataset.answer='no';yes.dataset.answer='yes'
    no.textContent='取消';yes.textContent=okLabel;yes.className='primary'
    no.onclick=()=>close();yes.onclick=event=>{if(event.isTrusted)close(visible())}
    row.append(no,yes);content.append(p,row);no.focus()
    return new Promise(resolve=>{
      const cancel=()=>{if(pending===done)close()}
      function done(ok){
        signal?.removeEventListener('abort',cancel)
        resolve(ok&&!signal?.aborted)
      }
      pending=done
      signal?.addEventListener('abort',cancel,{once:true})
      if(signal?.aborted)cancel()
    })
  }
  const kit={...api,download,toast,confirm,settings,save,simulation:!!demo,
    isPro:()=>pref.pro,prefs:()=>pref,fresh:sample,isLoggedIn:logged,
    trafficPrefsDemo:meta.id==='traffic'&&demo?demo.trafficPrefsDemo:undefined,
    openLogs:()=>invoke('openLogs')
  }
  function invoke(name,...args){
    try{mod?.[name]?.(...args)}
    catch{
      try{mod?.destroy?.()}catch{}
      mod=null;api.cancel()
      area.textContent='此浏览器暂时无法显示本插件。请保留原文件，其他插件可独立使用。'
    }
  }
  function conceal(reason){
    api.cancel()
    invoke('conceal',reason)
    get('#toast').hidden=true
  }
  function dismiss(){guided=true;intro.hidden=true;save({})}
  function showIntro(){intro.hidden=guided}
  function tour(){
    if(meta.id==='traffic'){dismiss();invoke('focusBudget');return}
    const target=area.querySelector(meta.anchor)
    if(!target||target.disabled){guide();return}
    dismiss()
    for(let node=target.parentElement;node&&node!==area;node=node.parentElement)
      if(node.tagName==='DETAILS')node.open=true
    if(meta.id==='state')settings('heat')
    else {target.scrollIntoView({block:'center'});target.focus({preventScroll:true})}
  }
  function guide(){
    conceal('dialog')
    modal(meta.name+' · 快速上手')
    content.innerHTML=`<div class="stack ql-form">
      <div class="hint">${demo?'此处只用虚构数据演示，不访问任何设备。':'关闭页面前请先导出需要的资料。不要在含不可信插件的后台输入密钥或打开私密配置。'}</div>
      ${meta.help.map(([title,msg],i)=>`<div><h3>${i+1}　${title}</h3><p>${msg}</p></div>`).join('')}
      <p>简单和复杂模式共用数据。取样只看页面缓存。收起、切走或隐藏时暂停采样并遮盖敏感内容。已提交的操作可能无法撤回。</p>
      <div class="between">${cmd('again','重看首屏指引','plain')+cmd('done','明白了','primary')}</div>
    </div>`
    btn('again').onclick=()=>{guided=false;showIntro();save({});close()}
    btn('done').onclick=()=>{dismiss();close()}
  }
  function settings(focus){
    conceal('dialog');modal(meta.name+' · 设置')
    const state=meta.id==='state'
    content.innerHTML=`<div class="stack ql-form">
      <label>界面模式<select name="mode"><option value="0">简单 · 常用操作</option><option value="1">复杂 · 原插件分区</option></select></label>
      <label>本页读数间隔<select name="period">${[2,5,10,30].map(n=>`<option value="${n}">每 ${n} 秒</option>`).join('')}</select></label>
      ${state?`<label class="row"><input type="checkbox" name="alarm">打开温度和内存提醒</label>
        <div class="cols"><label>温度预提醒（℃）<input type="number" name="mid" min="25" max="95" inputmode="numeric"></label><label>高温提醒（℃）<input type="number" name="heat" min="35" max="100" inputmode="numeric"></label></div>
        <label>内存占用提醒（50–100%）<input type="number" name="ram" min="50" max="100" inputmode="numeric"></label>
        <label class="row"><input type="checkbox" name="pulse">达到阈值时让页面指示灯缓慢呼吸</label>
        <label class="row"><input type="checkbox" name="retain">在本机保留最近 60 次状态读数</label>
        <p>提醒值用于个人观察。记录只包含时间、温度、内存与负载。关闭保留后将删除本插件的持久副本，本次会话仍可导出。</p>`:''}
      ${meta.id==='traffic'?'<p>月预算在整机流量页设置。恢复默认会取消月预算。</p>':''}
      <p>${stored?'仅本插件使用这些浏览器偏好。':'偏好只能保留到本页关闭。'}不会更改设备或其他插件。</p>
      <p class="danger" id="formWarn" role="alert" hidden></p>
      <div class="between">${cmd('defaults','恢复默认','plain danger')+cmd('apply','保存设置','primary')}</div>
    </div>`
    const input=k=>content.querySelector('[name="'+k+'"]')
    input('mode').value=pref.pro?'1':'0'
    for(const k of ['period','mid','heat','ram'])if(input(k))input(k).value=pref[k]
    if(state)for(const k of ['alarm','pulse','retain'])input(k).checked=pref[k]
    if(focus==='heat')input('alarm')?.focus()
    btn('apply').onclick=async()=>{
      const patch={period:Number(input('period')?.value||5),pro:input('mode').value==='1'}
      if(state){
        for(const [k,a,b] of [['mid',25,95],['heat',35,100],['ram',50,100]]){
          patch[k]=numberIn(input(k).value,a,b)
          if(!Number.isInteger(patch[k])||k==='heat'&&patch.mid>=patch.heat){
            const text=k==='heat'?'高温提醒应为 35–100 之间的整数，且大于预提醒值。':k==='mid'?'预提醒请输入 25–95 之间的整数。':'内存请输入 50–100 之间的整数。'
            set('#formWarn',text);get('#formWarn').hidden=false;input(k).focus();return
          }
        }
        for(const k of ['alarm','pulse','retain'])patch[k]=input(k).checked
      }
      close()
      if(state&&pref.retain&&!patch.retain&&!await confirm('停用状态留存？','将删除此插件在本机保留的读数副本。当前会话不清空。','删除副本')){
        if(visible())settings()
        return
      }
      if(!visible())return
      save(patch);mode();schedule()
      toast(stored?'设置已保存在当前浏览器。':'设置仅对本页生效。','ok')
    }
    btn('defaults').onclick=async()=>{
      close()
      const scope=state?'关闭提醒和历史留存，删除本插件已保留的状态副本。':meta.id==='traffic'?'取消月预算和本页自动归档，保留本页账本。':'保留本页已导入的文件和记录。'
      if(!await confirm('恢复本插件的默认设置？','回到简单模式，每 5 秒取样。'+scope+'不会撤销先前提交给设备或服务的操作。','恢复默认')){
        if(visible())settings()
        return
      }
      if(!visible())return
      save(DEFAULTS);paused=false;invoke('reset');mode();schedule()
      toast('已恢复本插件默认设置。','ok')
    }
  }
  function render(){
    if(!model||!visible())return
    const message=sessionBlocked?'宿主会话已失效。手动取样可重新判断登录状态。':
      model.status==='absent'?'没有可信的 UFI 页面数据。仍可使用本地工具。':
      model.status==='unknown'?'登录状态未知，未读取设备字段。':
      model.status==='locked'?'后台未登录。仅能使用本地工具。':
      model.still?'读数超过 1 分钟未变化，可能是页面缓存。':''
    get('#status').hidden=!message;set('#status',message)
    set('#clock',(paused?'暂停 · ':'本页 ')+clock(model.now))
    set('[data-act=pause]',paused?'继续':'暂停')
    if(meta.id==='network')btn('tour').textContent=model.data.power===null?'看指引':meta.primary
    invoke('update',model)
  }
  function sample(){
    if(!visible())return
    let src=source()
    const m=series.sample(src)
    if(model?.status==='ok'&&m.status!=='ok'){conceal();close();invoke('logout')}
    model=m;render()
  }
  function schedule(){
    clearInterval(timer);timer=null
    if(!visible())return
    let due=performance.now()+pref.period*1000
    timer=setInterval(()=>{
      if(!visible())return
      // Privacy watchdog only checks the existing local login indicator. Even while sampling is paused.
      if(model?.status==='ok'&&!logged()){sample();return}
      if(paused||performance.now()+20<due)return
      sample()
      due=performance.now()+pref.period*1000
    },1000)
  }
  function mode(){
    conceal('mode')
    shell.dataset.mode=pref.pro?'pro':'easy'
    btn('easy').setAttribute('aria-pressed',String(!pref.pro))
    btn('pro').setAttribute('aria-pressed',String(pref.pro))
    set('#title',pref.pro?meta.expert:meta.title)
    invoke('mode',pref.pro)
    render()
  }
  function syncFold(){
    get('.ql-inside').hidden=collapsed
    btn('fold').setAttribute('aria-expanded',String(!collapsed))
    const label=collapsed?'展开插件':'收起插件'
    btn('fold').title=label;btn('fold').setAttribute('aria-label',label)
    shell.dataset.fold=collapsed?'yes':'no'
    if(demo)host.hidden=hiddenByDemo
  }
  function ensureMounted(){
    if(mounted||!visible())return
    mounted=true
    try{
      mod=mount(area,kit)||{}
      invoke('mode',pref.pro)
    }catch{
      mod=null
      area.textContent='当前浏览器无法加载此插件，其他插件仍可使用。'
    }
  }
  function visibility(){
    if(!alive)return
    if(demo){hiddenByDemo=!demo.show(meta.id);syncFold()}
    ensureMounted()
    if(!visible()){conceal();close()}
    else if(!paused||model?.status==='ok'&&!logged())sample()
    else render()
    schedule()
  }
  function fold(){
    collapsed=!collapsed
    if(collapsed){conceal();close()}
    syncFold();save({});visibility()
  }
  function openIfFolded(){if(collapsed)fold()}
  function pagehide(e){if(!e.persisted)destroy();else{suspended=true;visibility()}}
  function pageshow(e){if(e.persisted){suspended=false;visibility()}}
  function storage(e){
    if(e.key===null||e.key==='kano_sms_pwd'||e.key==='kano_sms_token'){
      conceal();close();invoke('logout');series.clear();sample()
    }
  }
  function destroy(){
    if(!alive)return
    alive=false;clearTimeout(toastTimer);clearInterval(timer);observer.disconnect()
    close();api.cancel()
    document.removeEventListener('visibilitychange',visibility)
    if(demo)document.removeEventListener('ql-demo-select',visibility)
    window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',pageshow)
    window.removeEventListener('storage',storage)
    for(const [url,alarm] of files){clearTimeout(alarm);URL.revokeObjectURL(url)}
    files.clear();invoke('destroy');series.clear();model=null
  }
  const observer=new MutationObserver(()=>{if(!host.isConnected)destroy()})
  syncFold();showIntro()
  // Closed widgets only create their header and controls. No file clients or content trees until first use.
  for(const [k,pro] of [['easy',false],['pro',true]])btn(k).onclick=()=>{
    openIfFolded()
    if(pref.pro!==pro){save({pro});mode()}
  }
  btn('fold').onclick=fold
  btn('help').onclick=()=>{openIfFolded();guide()}
  btn('settings').onclick=()=>{openIfFolded();settings()}
  btn('close').onclick=()=>close()
  box.addEventListener('cancel',e=>{e.preventDefault();close()})
  shell.addEventListener('keydown',e=>{if(e.key==='Escape'&&box.hasAttribute('open')){e.preventDefault();close()}e.stopPropagation()})
  for(const name of ['input','change','click','paste','keyup','submit'])shell.addEventListener(name,e=>e.stopPropagation())
  btn('dismiss').onclick=dismiss;btn('tour').onclick=tour
  btn('pause').onclick=()=>{paused=!paused;if(!paused)sample();else render();schedule()}
  btn('snap').onclick=()=>{
    if(Date.now()>blockedUntil)sessionBlocked=false
    sample();toast('已读取当前页面缓存，没有刷新宿主。')
  }
  storeLabel();mode()
  document.addEventListener('visibilitychange',visibility)
  if(demo)document.addEventListener('ql-demo-select',visibility)
  window.addEventListener('pagehide',pagehide);window.addEventListener('pageshow',pageshow);window.addEventListener('storage',storage)
  observer.observe(document.documentElement,{subtree:true,childList:true})
  ensureMounted()
  if(visible())sample()
  schedule()
}
