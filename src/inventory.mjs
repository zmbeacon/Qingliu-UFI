// Static text inventory. The source is never placed in a DOM, evaluated or decoded.
const markerStart=/^[<][!][-]{2}/
const markerEnd=/[-]{2}[>]$/
const marker=/^\s*\[KANO[_]PLUGIN_(START|END)\]\s*(.{1,220}?)\s*$/
const pad=n=>String(n).padStart(2,'0')
const tooMany=()=>{throw Error('插件条目太多或结构过于复杂。请改用较小的导出副本。')}
const marks=[
 ['高级权限调用线索',/runShellWith[R]oot|\/root[_]shell|checkAdvancedFunc/],
 ['普通应用接口线索',/runShellWith[U]ser|\/user[_]shell/],
 ['调制解调器指令线索',/handle[A]T|AT[+][A-Z]/],
 ['设备更新相关字样',/\bF[O]TA\b|系统更新|禁用更新|恢复更新/i],
 ['远程资源或清单字样',/https?:[/][/]|manifest[.]json|latest[.]json/i],
 ['存在编码片段',/\batob\s*[(]|base64.{0,20}[,=]|[A-Za-z0-9+/]{520}/i],
 ['停用标记',/kano[_]disabled/i]
]
function scanBody(raw){
  const a=raw.match(/[<]script(?:\s|[>])/gi)?.length||0
  const b=raw.match(/[<]\/script\s*[>]/gi)?.length||0
  return {startTags:a,endTags:b,labels:marks.filter(([,r])=>r.test(raw)).map(([name])=>name)}
}
const clean=s=>s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,120)
export function inventory(raw){
  if(typeof raw!=='string'||!raw.trim()||raw.includes('\0')||raw.length>2097152||new TextEncoder().encode(raw).byteLength>2097152)throw Error('只接受 UTF-8 插件 TXT，最大 2 MiB。')
  const rows=raw.replace(/^\uFEFF/,'').split(/\r\n?|\n/,80001)
  if(rows.length>80000)tooMany()
  const entries=[],stack=[],warnings=[]
  function finish(p,last,unclosed=false){
    const info=scanBody(rows.slice(p.line,last-(unclosed?0:1)).join('\n'))
    const issues=[]
    if(unclosed)issues.push('外层结束标记缺失')
    if(p.nesting)issues.push('存在嵌套标记，停用注释可能提前结束')
    if(p.mismatch)issues.push('内层名称或配对不一致')
    if(info.startTags!==info.endTags)issues.push('脚本起止数量不同，可能影响后续插件')
    if(!info.startTags)issues.push('未识别到独立脚本标签')
    entries.push({name:clean(p.name),from:p.line,to:last,...info,issues})
    if(entries.length>150)tooMany()
  }
  for(let i=0;i<rows.length;i++){
    if(rows[i].length>310)continue
    const row=rows[i].trim()
    if(!markerStart.test(row)||!markerEnd.test(row))continue
    const match=marker.exec(row.slice(4,-3))
    if(!match)continue
    const [,token,name]=match
    if(token==='START'){
      if(stack.length)stack[0].nesting=true
      stack.push({name,line:i+1})
      if(stack.length>20)tooMany()
    }else if(!stack.length){
      if(warnings.length>150)tooMany()
      warnings.push('第 '+(i+1)+' 行缺少对应的开始标记')
    }else{
      const current=stack[stack.length-1]
      if(name!==current.name)stack[0].mismatch=true
      if(stack.length>1&&name===stack[0].name&&name!==current.name)stack.length=1
      const active=stack.pop()
      if(!stack.length)finish(active,i+1)
    }
  }
  if(stack.length)finish(stack[0],rows.length,true)
  if(!entries.length)throw Error('没有识别到独占一行的 UFI 插件边界。请选管理器已导出的插件 TXT。')
  const duplicates=new Map()
  entries.forEach((item,i)=>{
    const k=item.name.toLowerCase()
    if(duplicates.has(k)){
      const j=duplicates.get(k)
      item.issues.push('与第 '+pad(j+1)+' 项同名')
      if(!entries[j].issues.includes('存在同名条目'))entries[j].issues.push('存在同名条目')
    }else duplicates.set(k,i)
  })
  return {entries,warnings,risky:entries.filter(x=>x.issues.length).length}
}
export function inventoryText(data){
 const notes=['澄流 · 插件结构清单','条目 '+data.entries.length+'，需核对结构 '+data.risky,'仅检查可见的文本边界和关键词。未运行脚本，未读取设备，不能据此判断启停和安全性。']
 data.entries.forEach((row,i)=>notes.push([pad(i+1),'第 '+row.from+'–'+row.to+' 行',...row.issues,...row.labels].join('   ')))
 return [...notes,...data.warnings].join('\n')+'\n'
}

// Compare only within this invocation. Do not retain names, scripts, or outside text.
export function compareInventories(left,right){
 const parse=raw=>{
   const info=inventory(raw)
   const lines=raw.replace(/^\uFEFF/,'').split(/\r\n?|\n/)
   let offset=0
   const byName=new Map(),outside=[],order=[]
   for(const [i,e]of info.entries.entries()){
     const name=marker.exec(lines[e.from-1].trim().slice(4,-3))[2]
     if(!byName.has(name))byName.set(name,[])
     byName.get(name).push({index:i+1,body:lines.slice(e.from-1,e.to).join('\n'),issue:e.issues.length>0})
     order.push(name)
     outside.push(lines.slice(offset,e.from-1).join('\n'))
     offset=e.to
   }
   outside.push(lines.slice(offset).join('\n'))
   return {byName,order,outside:JSON.stringify(outside.map((v,i)=>[i,v]).filter(([,v])=>v.length)),risky:info.risky,warnings:info.warnings.length}
 }
 const a=parse(left),b=parse(right)
 const paired=name=>a.byName.get(name)?.length===1&&b.byName.get(name)?.length===1
 const ap=a.order.filter(paired),bp=b.order.filter(paired)
 const orderChanged=ap.some((name,i)=>bp[i]!==name)
 const changes=[],stats={added:0,absent:0,edited:0,same:0,ambiguous:0}
 for(const key of new Set([...a.order,...b.order])){
   const prev=a.byName.get(key)||[],next=b.byName.get(key)||[]
   const kind=prev.length>1||next.length>1?'ambiguous':!prev.length?'added':!next.length?'absent':
     prev[0].body===next[0].body?'same':'edited'
   stats[kind]++
   changes.push({from:prev.map(r=>r.index),to:next.map(r=>r.index),kind,
     swapped:paired(key)&&ap.indexOf(key)!==bp.indexOf(key),attention:[...prev,...next].some(r=>r.issue)})
 }
 return {left:a.order.length,right:b.order.length,changes,stats,orderChanged,
   outsideChanged:a.outside!==b.outside,issues:[a.risky,b.risky],warnings:[a.warnings,b.warnings]}
}
export const describeChange=row=>{
 const indexes=arr=>arr.length?arr.map(pad).join('、'):'—'
 const label={added:'新增',absent:'仅原包有',same:'文本相同',edited:'文本有变',ambiguous:'同名重复，需人工配对'}[row.kind]
 return '原 '+indexes(row.from)+' → 新 '+indexes(row.to)+'　'+label+(row.swapped?' · 相对次序有变':'')+(row.attention?' · 涉及结构提醒':'')
}
export function differenceSummary(d){
 const s=d.stats
 return '原 '+d.left+' 项，新 '+d.right+' 项。按名称对照，新增 '+s.added+'，仅原包有 '+s.absent+'，文本有变 '+s.edited+'，相同 '+s.same+'，同名待核 '+s.ambiguous+' 组。'+
   (d.orderChanged?'共同条目的相对顺序发生变化。':'')+(d.outsideChanged?'标记外的文字也有差别。':'')+
   '结构提醒涉及原 '+d.issues[0]+' 项、新 '+d.issues[1]+' 项。'+(d.warnings.some(Boolean)?'另有未配对的外层标记。':'')
}
export function differenceText(d){
 return ['澄流 · 两份插件文件对照',differenceSummary(d),'按完整名称精确匹配。忽略文件开头的字节顺序标记和换行格式，比较每个外层条目的文本。重名不配对。仅作整理参考，未执行脚本，无法证明安全性。',...d.changes.map(describeChange),''].join('\n')
}
