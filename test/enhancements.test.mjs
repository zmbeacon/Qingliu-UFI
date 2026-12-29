import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spotWindow,summarizeSpot,spotsCsv,spotLabel,spotStamp} from '../src/spots.mjs'
import {oldLamp,colorsFromLamp,pageHue} from '../src/vitals.mjs'
import {preferences,DEFAULTS,comparisonCsv} from '../src/data.mjs'
import {compareInventories,describeChange,differenceText} from '../src/inventory.mjs'
const points=[-94,-120,-87,-92,-99].map((power,i)=>({network:'5G',power,band:'N78',snr:[2,3,0,9,8][i],quality:-11,time:6000+i*3000}))
test('五次定点记录取各项中位数、保留波动，源点改动不改变已完成记录',()=>{
 const list=structuredClone(points),out=summarizeSpot(list)
 assert.equal(out.power,-94);assert.equal(out.span,33);assert.equal(out.snr,3)
 assert.equal(out.time,18000);assert.equal(out.firstTime,6000)
 assert.match(spotStamp(out),/5 次中位数.*33 dB/)
 list[0].power=-60
 assert.equal(out.points[0].power,-94)
 list[4].snr=null
 assert.equal(summarizeSpot(list).snr,null)
})
test('连续取样不重复计入刷新，换网、切换频段、倒退、超时、缺值和取消时停止',()=>{
 const win=spotWindow(),first=points[0]
 assert.equal(win.start('x',first),false)
 assert.equal(win.start('a',first),true)
 assert.equal(win.start('b',first),false)
 for(const delta of [0,1,999])assert.equal(win.push({...first,time:first.time+delta}),null)
 assert.deepEqual(win.status(),{place:'a',count:1})
 win.cancel();assert.equal(win.status(),null)
 for(const value of [null,{...points[1],network:'4G'},{...points[1],band:null},{...points[1],time:0},{...points[1],time:110000}]){
   win.start('b',first)
   assert.match(win.push(value).problem,/已停止/);assert.equal(win.status(),null)
 }
 assert.equal(win.push(first),null)
 win.start('a',first)
 for(const p of points.slice(1,4))assert.equal(win.push(p),null)
 const item=win.push(points[4])
 assert.equal(item.place,'a')
 assert.equal(item.point.power,-94)
 assert.equal(win.status(),null)
})
test('不完整的五点数据不输出结论，不把不同制式和混合口径当成等价比较',()=>{
 for(const bad of [null,[],[...points,points[0]],points.slice(1)])assert.equal(summarizeSpot(bad),null)
 for(const v of [{power:NaN},{power:-1},{time:400},{time:320000},{band:'N77'},{time:6001},{network:'4G'}]){
   assert.equal(summarizeSpot(points.map((p,i)=>i===1?{...p,...v}:p)),null)
 }
 const s=summarizeSpot(points)
 assert.match(spotLabel(s,points[0]),/同一种方式/)
 assert.match(spotLabel(s,s),/中位数/)
 assert.match(spotLabel(s,{...s,network:'4G'}),/不宜直接/)
})
test('单点导出保持原列，五点导出有明细和汇总，任意频段文本不进入报表',()=>{
 const [x,y]=points
 assert.equal(spotsCsv(x,y),comparisonCsv(x,y))
 const s=summarizeSpot(points.map(p=>({...p,band:'=UNSAFE()'})))
 const csv=spotsCsv(s,s)
 assert.doesNotMatch(csv,/UNSAFE/)
 assert.equal(csv.trim().split(/\r?\n/).length,13)
 assert.equal(csv.match(/五次中位数/g)?.length,2)
 assert.equal(spotsCsv(x,s).trim().split(/\r?\n/).length,8)
})
test('旧提醒配色只接受七种明确样式，缺值或任意文本不能套用',()=>{
 const lamp=oldLamp(JSON.stringify({midTemp:53,highTemp:70,midStyle:'bw_flash',highStyle:'red_flash'}))
 assert.deepEqual(colorsFromLamp(lamp),{midHue:'bw',highHue:'red'})
 for(const x of [null,{}, {...lamp,highEffect:'unknown'},{...lamp,midEffect:'__proto__'}])assert.equal(colorsFromLamp(x),null)
 assert.deepEqual(preferences({midHue:'invalid',highHue:'<link>'}),DEFAULTS)
})
test('页面指示颜色与告警文本独立，内存优先、关闭或缺值时不冒充高温',()=>{
 const p=preferences({alarm:true,midHue:'bw',highHue:'rb'})
 assert.equal(pageHue({temp:100},DEFAULTS),'')
 assert.equal(pageHue({},p),'')
 assert.equal(pageHue({temp:40,mem:50},p),'')
 assert.equal(pageHue({temp:55,mem:50},p),'bw')
 assert.equal(pageHue({temp:65,mem:50},p),'rb')
 assert.equal(pageHue({temp:65,mem:90},p),'red')
 assert.equal(pageHue({temp:null,mem:90},p),'red')
})
const wrap=(name,code='secret body')=>'<!-- [KANO_PLUGIN_START] '+name+' -->\n<script>\n'+code+'\n</script>\n<!-- [KANO_PLUGIN_END] '+name+' -->'
const makeFile=(...names)=>names.map(n=>wrap(n)).join('\n')
test('两版清单匹配完整名称，不因插入前项把其他条目标作移动，隐藏原文和名称',()=>{
 const a=makeFile('PRIVATE-1','PRIVATE-2')
 const b=makeFile('PRIVATE-3','PRIVATE-1','PRIVATE-2')
 const r=compareInventories(a,b)
 assert.deepEqual(r.stats,{same:2,added:1,absent:0,edited:0,ambiguous:0})
 assert.equal(r.orderChanged,false)
 assert.deepEqual(r.changes[0].to,[2])
 assert.doesNotMatch(JSON.stringify(r)+differenceText(r),/PRIVATE|secret|<script>/)
 assert.match(differenceText(r),/新增 1/)
})
test('重名不配对，改名独立计数，相对顺序改变与同名内容改变分开计算',()=>{
 const a=makeFile('a','b','c','d','d','f')
 const b=makeFile('c','b','a','d','g')+'\n'+wrap('f','OTHER')
 const r=compareInventories(a,b)
 assert.ok(r.orderChanged&&r.changes[0].swapped)
 assert.deepEqual(r.stats,{same:3,added:1,absent:0,edited:1,ambiguous:1})
 assert.match(describeChange(r.changes[3]),/04、05.*同名重复/)
 const r2=compareInventories(makeFile('a','b'),makeFile('B','a'))
 assert.equal(r2.stats.absent,1);assert.equal(r2.stats.added,1)
})
test('比较时保留不同长名称，忽略开头字节序和行尾格式，标记外文字另报',()=>{
 const a=makeFile('a'.repeat(123)+'x','a'.repeat(123)+'z')
 const r=compareInventories('\uFEFF'+a.replaceAll('\n','\r\n'),a)
 assert.equal(r.stats.same,2);assert.equal(r.stats.ambiguous,0)
 assert.equal(r.outsideChanged,false)
 const rr=compareInventories(a,'OUTSIDE\n'+a)
 assert.equal(rr.outsideChanged,true)
 assert.doesNotMatch(differenceText(rr),/OUTSIDE/)
})
test('坏包和超限数据拒绝比较，脚本不闭合带结构提醒，注释或正文不被注入报告',()=>{
 const a=makeFile('ok')
 assert.throws(()=>compareInventories(a,'bad'))
 assert.throws(()=>compareInventories('x'.repeat(2**21+1),a))
 const bad=wrap('ok','UNTRUSTED').replace('</script>','')
 const r=compareInventories(a,bad)
 assert.equal(r.changes[0].attention,true)
 assert.match(differenceText(r),/结构提醒/)
 assert.doesNotMatch(differenceText(r),/UNTRUSTED/)
})
test('标记外相同文字从前方移到条目间或末尾时报告变化，不公开原文',()=>{
 const a=wrap('a'),b=wrap('b'),outside='private-outside'
 const first=[outside,a,b].join('\n')
 for(const next of [[a,outside,b],[a,b,outside]]){
   const result=compareInventories(first,next.join('\n'))
   assert.ok(result.outsideChanged)
   assert.doesNotMatch(differenceText(result),/private-outside/)
 }
})
