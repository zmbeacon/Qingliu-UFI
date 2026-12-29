import {mountTraffic} from './traffic.mjs'
import {levels,parseLog,trafficLogTags,logSummary,logHint,LOG_LIMIT} from './plain-log.mjs'
import {at,text,trigger,elem,msg} from './details.mjs'
export function mountLedger(root,kit){
 const front=elem('div'),logs=elem('section',undefined,'panel stack')
 logs.hidden=true
 root.append(front,logs)
 logs.innerHTML=`<div class="between"><h3>旧 09 · 本地日志助手</h3>${trigger('back','返回流量账本','plain')}</div>
 <p class="muted">仅接受以前保存的纯文本日志，例如旧版「复制全部」另存的 UTF-8 TXT。请勿选择诊断包，日志中的程序文字不会执行。</p>
 <input type="file" data-do="input" aria-label="选择旧日志文件" accept=".log,.txt" hidden>
 <div class="row">${trigger('pick','选择 TXT / LOG','primary')+trigger('clear','清空日志副本','plain danger')}<small>最多 2 MiB、50,000 行</small></div>
 ${msg('logMsg')}
 <div data-do="data" class="stack" hidden>
  <div class="between">
    <label>日志级别 <select data-do="level"><option value="">全部</option><option value="info">一般</option><option value="warn">提醒</option><option value="error">异常</option></select></label>
    <label>标记 <select data-do="tags"><option value="">所有标记</option></select></label>
    ${trigger('reveal','显示原文')}
  </div>
  <div class="between"><small data-do="counts"></small><div class="row">${trigger('prev','向前 100 行')+trigger('next','向后 100 行')+trigger('end','末尾')}</div></div>
  <div tabindex="0" aria-label="日志记录列表" class="ql-safelog" data-do="list"></div>
  <div class="row">${trigger('export','导出全部脱敏摘要')}<span class="muted">只含行号、级别和分类。</span></div>
 </div>`
 const q=k=>at(logs,k),say=s=>text(logs,'logMsg',s)
 let report=null,raw=[],reveal=false,seq=0,offset=0,busy=false
 function draw(){
  q('data').hidden=!report;q('clear').disabled=!report||busy;q('pick').disabled=busy
  q('list').replaceChildren()
  text(logs,'reveal',reveal?'隐藏原文':'显示原文')
  if(!report)return
  const level=q('level').value,tag=q('tags').value
  const shown=report.samples.filter(r=>(!level||r.level===level)&&(!tag||r.tag===tag))
  const end=Math.max(0,shown.length-offset),start=Math.max(0,end-100)
  const list=document.createDocumentFragment()
  for(const row of shown.slice(start,end)){
    const n=elem('div')
    n.append(elem('small','#'+row.number),elem('strong',levels.get(row.level),row.level==='error'?'danger':''),elem('span',reveal?raw[row.number-1]:row.category))
    list.append(n)
  }
  q('list').append(list);q('list').scrollTop=0
  q('prev').disabled=!start;q('next').disabled=q('end').disabled=!offset
  text(logs,'counts',!shown.length?'当前条件下没有记录':'第 '+(start+1)+'–'+end+' 条，筛选后 '+shown.length+' 条，原始 '+report.samples.length+' 行')
 }
 function clear(){raw=[];report=null;reveal=false;offset=0;q('level').value='';q('tags').replaceChildren();say('尚未选择日志。默认只显示分类，不显示明文。');draw()}
 function conceal(){
   seq++;reveal=false;busy=false
   if(!logs.hidden)draw()
 }
 async function ask(...content){
   const id=seq
   return !logs.hidden&&!document.hidden&&await kit.confirm(...content)&&id===seq&&!logs.hidden&&!document.hidden
 }
 const ledger=mountTraffic(front,{...kit,openLogs(){
   ledger.conceal?.()
   front.hidden=true;logs.hidden=false;draw()
   q('pick').scrollIntoView({block:'center'});q('pick').focus({preventScroll:true})
 }})
 q('back').onclick=()=>{
   conceal()
   logs.hidden=true;front.hidden=false
   ledger.focusLogs?.()
 }
 q('pick').onclick=()=>q('input').click()
 q('input').onchange=async e=>{
   const file=e.target.files?.[0];e.target.value=''
   if(!file||busy||logs.hidden||document.hidden||root.closest('[hidden]'))return
   conceal()
   const id=seq;busy=true;draw()
   try{
    if(!file.size||file.size>LOG_LIMIT||!/\.(txt|log)$/i.test(file.name)){say('请使用 2 MiB 以内的 TXT 或 LOG。');return}
    const content=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
    if(id!==seq)return
    const result=parseLog(content)
    if(!result.ok){say(result.message+(report?' 旧内容已保留。':''));return}
    if(report&&!await ask('改选另一份日志？','旧版流量助手上次读入的本页日志将被替换。','替换日志'))return
    if(id!==seq)return
    clear();report=result;raw=content.split(/\r\n?|\n/)
    const counts=new Map()
    for(const r of report.samples)if(r.tag)counts.set(r.tag,(counts.get(r.tag)||0)+1)
    q('tags').replaceChildren(new Option('全部标记',''))
    for(const [k,v] of trafficLogTags)if(counts.has(k))q('tags').append(new Option(v+' · '+k+' ('+counts.get(k)+')',k))
    say(logHint(report))
   }catch{if(id===seq)say('读入未完成，请核对编码和大小。')}
   finally{if(id===seq){busy=false;draw()}}
 }
 for(const k of ['level','tags'])q(k).onchange=()=>{offset=0;draw()}
 q('prev').onclick=()=>{offset+=100;draw()}
 q('next').onclick=()=>{offset=Math.max(0,offset-100);draw()}
 q('end').onclick=()=>{offset=0;draw()}
 q('reveal').onclick=async()=>{
   if(!report)return
   if(!reveal&&!await ask('查看日志原文？','可能含身份、地址、访问记录和密钥。请在可信的私密环境中查看。','显示原文'))return
   reveal=!reveal;draw()
 }
 q('export').onclick=async()=>{
   if(!report)return
   const data=logSummary(report)
   if(await ask('导出全部分类摘要？','包含被筛选隐藏的行，不导出原文。','下载 TXT'))kit.download('qingliu-stat-log.txt',data)
 }
 q('clear').onclick=async()=>{if(await ask('清空本页日志？','原件与旧设备日志不变。','清空副本'))clear()}
 clear()
 return {
   update:m=>ledger.update(m),mode:pro=>{conceal();ledger.mode?.(pro)},
   logout(){conceal();ledger.logout?.()},
   focusBudget(){conceal();logs.hidden=true;front.hidden=false;ledger.focusBudget?.()},
   reset(){conceal();ledger.reset?.();q('level').value='';q('tags').value='';offset=0;draw()},
   conceal(why){conceal();ledger.conceal?.(why)},destroy(){seq++;clear();ledger.destroy?.()}
 }
}
