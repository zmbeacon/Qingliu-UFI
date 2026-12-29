import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {radioList,windowQuality} from '../src/details.mjs'
import {oldLamp,oldVitals,storageValue,batteryValues,sessionStats} from '../src/vitals.mjs'
import {inventory,inventoryText} from '../src/inventory.mjs'
import {readOnlySnapshot,preferences,seriesState} from '../src/data.mjs'
import {parseReadout} from '../src/device-read.mjs'
import {fakeReport} from '../src/demo.mjs'

test('无线扩展字段按频段和数值范围处理，拒绝文本注入和不完整值',()=>{
 const item=radioList({lte_band_lock:'1,3,3,8',nr_band_lock:'not-reported',net_select:'<img>',neighbors:[
    {pci:201,earfcn:60117,band:'N41',rsrp:-92,sinr:'13'}, {pci:'',earfcn:'x',rsrp:0,rsrq:'<img>'},
    {pci:31,earfcn:60000,band:'<img>',rsrp:-90,sinr:-300}
 ],locked:[{pci:200,earfcn:2312,rat:12}]})
 assert.deepEqual(item.lte,[1,3,8]);assert.equal(item.nr,null);assert.equal(item.preference,null)
 assert.equal(item.neighbors.length,2);assert.equal(item.locked.length,1);assert.equal(item.neighbors[1].sinr,null)
 assert.doesNotMatch(JSON.stringify(item),/<img>/)
})
test('窗口波动与中位数仅计算最后 12 条的有效功率，单个样本无波动',()=>{
 const history=[-88,-99,null,-70,-105].map(power=>({power}))
 assert.deepEqual(windowQuality(history),{median:-93.5,n:4,spread:35})
 assert.deepEqual(windowQuality([history[0]]),{median:-88,n:1,spread:null})
 assert.equal(windowQuality([...history,...Array(12).fill({power:null})]).n,0)
})
test('双通道 CPU 读数正确处理空频率和合法空闲负载，温区保留来源与顺序',()=>{
 const {data}=readOnlySnapshot({loginfo:'ok',cpuFreqInfo:{cpu0:{cur:0,max:1400},cpu2:{cur:1280,max:2000}},
  cpuUsageInfo:{cpu0:'0.0',cpu1:29,cpu2:'33.3'},cpu_temp_list:[{type:'<img>',temp:44200},{type:'cpu-A',temp:62500},{type:'raw',temp:-1}]})
 assert.deepEqual(data.cores.map(x=>[x.cur,x.load]),[[null,0],[null,29],[1280,33.3]])
 assert.equal(data.cores[0].pct,null);assert.equal(data.cores[2].pct,64)
 assert.deepEqual(data.zones,[{name:'cpu-A',temp:62.5},{name:'温区 1',temp:44.2}])
})
test('电流正负方向、微单位、开机毫秒和缺失值转换',()=>{
 assert.deepEqual(batteryValues({ma:-300500,mv:4100000,uptime:93660000}),{volts:'4.1 V',current:'-300.5 mA',uptime:'1 天 2 时 1 分'})
 assert.deepEqual(batteryValues({ma:-1,mv:null,uptime:null}),{volts:'—',current:'—',uptime:'—'})
 assert.equal(storageValue(1073741824),'1 GiB');assert.equal(storageValue(-1),'—')
})
test('峰谷跨 60 点保留，最近 60 点均值独立，刷新不重置均值',()=>{
 const stats=sessionStats()
 stats.feed({time:1,temp:20,mem:75})
 for(let i=2;i<=62;i++)stats.feed({time:i,temp:50,mem:80})
 assert.deepEqual(stats.read('temp'),{min:20,minAt:1,max:50,maxAt:2,mean:50,n:60})
 stats.reset();assert.equal(stats.read('temp').min,null)
 stats.feed({time:63,temp:55,mem:80})
 assert.equal(stats.read('temp').min,55);assert.equal(stats.read('temp').minAt,63)
 assert.equal(stats.read('temp').mean,3005/60)
 stats.feed({time:63,temp:99,mem:90})
 assert.equal(stats.read('temp').max,55)
 stats.reset(true);assert.equal(stats.read('temp').n,0)
})
test('旧温度和内存数组未对齐时不拼凑时间，非法值不当作真实读数',()=>{
 const a=oldVitals('{"temp":[60,61],"mem":[77],"time":["21:59","22:01"]}')
 assert.equal(a.aligned,false)
 const b=oldVitals('{"temp":[39],"mem":[99],"time":["12:00"]}')
 assert.equal(b.aligned,true)
 for(const raw of ['',null,'{"temp":[null],"mem":[],"time":[]}','{"temp":[]}',JSON.stringify({temp:Array(64).fill(40),mem:[],time:[]})])
 assert.throws(()=>oldVitals(raw))
})
test('旧提醒只提取合法机型枚举、温度阈值和样式，不执行原脚本',()=>{
 const source={model:'groupA',midTemp:'50',highTemp:'70',midStyle:'bw_flash',highStyle:'red_solid',other:'secret'}
 const x=oldLamp(JSON.stringify(source))
 assert.equal(typeof x.model,'string');assert.ok(x.model.length>0)
 const {model,...values}=x
 assert.deepEqual(values,{mid:50,heat:70,midEffect:'蓝白闪烁',highEffect:'红灯常亮'})
 assert.doesNotMatch(model,/secret/)
 for(const v of [null,'','not-json',JSON.stringify({...source,midTemp:80}),JSON.stringify({...source,highTemp:70.5})])assert.equal(oldLamp(v),null)
 const p=preferences({mid:91,heat:51})
 assert.ok(p.mid<p.heat)
})
test('登录丢失、时钟回拨和取样大间隔不会连接过期曲线',()=>{
 const series=seriesState(),host={loginfo:'ok',network_type:20,Z5g_rsrp:-88}
 series.sample(host,10);series.sample(host,1000)
 assert.equal(series.sample(host,900).history.length,1)
 assert.equal(series.sample(host,105000).history.length,1)
 assert.equal(series.sample(null,108000).history.length,0)
 assert.equal(series.sample(host,109000).history.length,1)
})
const wrap=(name,body)=>'<!-- [KANO_PLUGIN_START] '+name+' -->\n'+body+'\n<!-- [KANO_PLUGIN_END] '+name+' -->'
test('文本清点识别同名与缺失闭合，匿名导出不包含插件名、脚本或地址',()=>{
 const source=[wrap('PRIVATE-NAME','<script>\nPRIVATE-RAW\n</script>'),wrap('PRIVATE-NAME','<script>')].join('\n')
 const scan=inventory(source)
 assert.equal(scan.risky,2);assert.equal(scan.entries.length,2)
 assert.match(inventoryText(scan),/脚本起止数量不同/)
 assert.doesNotMatch(inventoryText(scan),/PRIVATE|<script>/)
})
test('文本清点处理内层标记不匹配，保持外层分组，不把正文字符串识别为分组',()=>{
 const file=wrap('A','<!-- [KANO_PLUGIN_START] X -->\n<script>\n---\n</script>\n<!-- [KANO_PLUGIN_END] Y -->')+'\n'+wrap('B','<script>\ntext = "KANO_PLUGIN_START";\n</script>')
 const scan=inventory(file)
 assert.equal(scan.entries.length,2);assert.equal(scan.risky,1)
 assert.match(scan.entries[0].issues.join(' '),/嵌套/);assert.match(scan.entries[0].issues.join(' '),/配对/)
 assert.equal(scan.entries[1].issues.length,0)
})
test('空白、超限、超深嵌套、错误格式的插件 TXT 不进入报告',()=>{
 for(const s of ['','\0','text','X'.repeat(2097153),'<!-- [KANO_PLUGIN_START] XXX -->\n'.repeat(25),'\n'.repeat(80002)+'invalid'])assert.throws(()=>inventory(s))
})
test('示例只读记录包含完整 CPU、USB 和网络资料，来源和未知项互不混用',()=>{
 const source=fs.readFileSync(new URL('../samples/readout.txt',import.meta.url),'utf8').trim()
 assert.equal(source,fakeReport('all'))
 const r=parseReadout(source)
 assert.equal(r.cores.length,8);assert.equal(r.radioCount,10)
 assert.deepEqual(r.usb,{config:false,state:false})
 assert.deepEqual(parseReadout('QL2-APP-2\nusb_config=1\nusb_state=\nQL2-END','app').usb,{config:true,state:null})
 assert.throws(()=>parseReadout('QL2-APP-2\nusb_config=1\nQL2-END','shell'))
})
