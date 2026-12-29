import {at,elem,text,msg,trigger} from './details.mjs'
import {compareInventories,describeChange,differenceSummary,differenceText} from './inventory.mjs'
export const differenceMarkup=()=>`
<details class="ql-details" data-do="difference">
 <summary>两份插件文件有什么不同 <small>本地对照 · 不合并</small></summary>
 <div class="stack">
  <p>按顺序选两份已保存的插件 TXT，看看有没有新增、缺少、改过的条目，或共同条目的相对顺序变化。无需打开后台。</p>
  <div class="row">${trigger('chooseFirst','1　选择原包')+trigger('chooseNext','2　选择另一份')+trigger('practiceDiff','看虚构对照','plain')}</div>
  <input type="file" aria-label="原包 TXT" accept=".txt" data-do="firstFile" hidden>
  <input type="file" aria-label="对照 TXT" accept=".txt" data-do="nextFile" hidden>
  ${msg('diffInfo')}
  <div class="stack" data-do="diffBlock" hidden>
    <p class="hint" data-do="diffSummary"></p>
    <div class="between"><label class="row"><input type="checkbox" data-do="diffOnly" checked>只看变化和提醒</label>${trigger('saveDiff','导出匿名对照')}</div>
    <div class="ql-audit" data-do="diffRows"></div>
  </div>
  <div>${trigger('forgetDiff','清空两份对照','plain danger')}</div>
  <p class="muted">按完整名称精确匹配，改名列为一增一缺，重名不配对。逐项比较外层标记及其间的文本，忽略文件开头的字节顺序标记与换行格式。每份不超过 2 MiB。不展示名称、运行代码或改写文件。内容相同也不能证明安全。</p>
 </div>
</details>`
export function mountDifference(root,kit,example){
 const q=k=>at(root,k),say=s=>text(root,'diffInfo',s)
 let first=null,result=null,busy=false,revision=0
 function paint(){
   q('chooseNext').disabled=!first||busy
   q('chooseFirst').disabled=q('practiceDiff').disabled=q('saveDiff').disabled=busy
   q('forgetDiff').hidden=!result&&!first&&!busy
   q('diffBlock').hidden=!result
   const rows=q('diffRows')
   rows.replaceChildren()
   if(!result){text(root,'diffSummary','');return}
   text(root,'diffSummary',differenceSummary(result))
   const group=elem('div',undefined,'stack')
   for(const row of result.changes){
     if(q('diffOnly').checked&&row.kind==='same'&&!row.swapped&&!row.attention)continue
     group.append(elem('div',describeChange(row),'ql-na'))
   }
   if(!group.childElementCount)group.append(elem('p','已识别条目中没有可显示的变化或结构提醒。'))
   rows.append(group)
 }
 const valid=f=>f&&/[.]txt$/i.test(f.name)&&f.size>0&&f.size<=2097152
 const read=async f=>new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
 async function compare(second,demo=false){
   if(busy||!demo&&!first)return
   if(!demo&&!valid(second)){say('请选择有效的第二份 TXT。原包选择和上次结果保留。');return}
   const seq=++revision,one=first
   busy=true;paint()
   try{
     const [a,b]=demo?[example(),example(true)]:await Promise.all([read(one),read(second)])
     if(seq!==revision)return
     const next=compareInventories(a,b)
     if(result&&!await kit.confirm('替换本页对照结果？','上次对照会从本页移除，不改原件。','替换')){
       if(seq===revision)say('已取消，保留上次结果。')
       return
     }
     if(seq!==revision)return
     result=next;first=null;q('diffOnly').checked=true
     say((demo?'虚构示例。':'对照完成。')+'结果只含编号和变化类型。再次对照请重新选择两份。')
   }catch{if(seq===revision){first=null;say('文件无法识别。请重新选择两份 UTF-8 插件 TXT。'+(result?'上次结果保留。':''))}}
   finally{if(seq===revision){busy=false;paint()}}
 }
 q('chooseFirst').onclick=()=>q('firstFile').click()
 q('chooseNext').onclick=()=>q('nextFile').click()
 q('firstFile').onchange=e=>{
   const f=e.target.files?.[0];e.target.value=''
   if(!f||busy)return
   first=valid(f)?f:null
   say(first?'已选择原包，请选择另一份。'+(result?'下方仍是上次的对照。':''):'原包请选 2 MiB 以内的插件 TXT。')
   paint()
 }
 q('nextFile').onchange=e=>{const f=e.target.files?.[0];e.target.value='';if(f)compare(f)}
 q('diffOnly').onchange=paint
 q('practiceDiff').onclick=()=>compare(null,true)
 q('saveDiff').onclick=async()=>{
   if(busy||!result)return
   const data=differenceText(result)
   if(await kit.confirm('导出匿名对照？','会包含全部编号与变化，忽略当前筛选，不包含原名或脚本内容。','下载 TXT'))kit.download('qingliu-comparison.txt',data)
 }
 function clear(){revision++;first=null;result=null;busy=false;say('等待选择两份文件。');q('diffOnly').checked=true;paint()}
 q('forgetDiff').onclick=async()=>{
   if(busy){revision++;busy=false}
   if(!result||await kit.confirm('移除本页对照？','不删除任何文件。','移除'))clear()
   else paint()
 }
 clear()
 return {
   conceal(reason){
     if(reason==='mode'&&!busy)return
     if(first||busy){revision++;first=null;busy=false;say('已取消待比较文件，未保存原文。'+(result?'上次结果保留。':''));paint()}
   },
   destroy(){revision++;first=result=null;busy=false}
 }
}
