import test from 'node:test'
import a from 'node:assert/strict'
import {readOnlySnapshot as read,preferences,DEFAULTS,numberIn,seriesState,statistics,basePoint,compareSpots,metricCsv} from '../src/data.mjs'
test('无宿主、未登录、未知或异常对象均不暴露读数',()=>{
  a.equal(read().status,'absent');a.equal(read({}).status,'unknown')
  a.equal(read({loginfo:'no',cpu_temp:39000}).data.temp,null)
  a.equal(read(new Proxy({},{getOwnPropertyDescriptor(){throw Error()}})).status,'unknown')
})
test('白名单读取不获取标识、地址、密钥或历史对象',()=>{
  const fixture={loginfo:'ok',get iccid(){throw Error('private')},lan_ipaddr:'private'}
  const checks=[]
  const result=read(new Proxy(fixture,{get(t,k){checks.push(k);return t[k]},ownKeys(){throw Error('enumerated')}}))
  a.deepEqual(checks,['loginfo'])
  a.ok(!JSON.stringify(result).includes('private'))
})
test('读数为零与缺失、哨兵、非法值区分',()=>{
  for(const x of ['',null,true,undefined,'  ',[],{},NaN,Infinity,'0x80','3e4','25%'])a.equal(numberIn(x),null)
  const d=read({loginfo:'ok',network_type:20,Z5g_rsrp:'0',Nr_snr:'0',lte_rsrp:-89,mem_usage:101,cpu_usage:0,usb_port_switch:'0',wifi_access_sta_num:'0'}).data
  a.equal(d.power,null);a.equal(d.snr,0);a.equal(d.cpu,0);a.equal(d.mem,null);a.equal(d.usb,false);a.equal(d.clients,0)
})
test('5G、4G 指标和频段不串值',()=>{
  const s={loginfo:'ok',network_type:'20',Z5g_rsrp:'-88',lte_rsrp:-91,Nr_bands:'41',Lte_bands:'B3',Nr_snr:12,Lte_snr:'2',nr_rsrq:-8,lte_rsrq:-13}
  const g=read(s).data;a.deepEqual([g.network,g.power,g.snr,g.band,g.quality],['5G',-88,12,'N41',-8])
  const l=read({...s,network_type:13}).data;a.deepEqual([l.network,l.power,l.snr,l.band,l.quality],['4G',-91,2,'B3',-13])
  a.equal(read({...s,network_type:99}).data.power,null)
  a.equal(read({...s,Nr_bands:'<img onload=1>'}).data.band,null)
})
test('温度单位、内存后备、USB 和 CPU 频率百分比',()=>{
  const d=read({loginfo:'ok',cpu_temp:'43900',memInfo:{mem_usage_percent:'62.4'},usb_port_switch:'1',cpuFreqInfo:{cpu0:{cur:500,max:1000},cpu7:{cur:99,max:0}},battery_value:'0'}).data
  a.equal(d.temp,43.9);a.equal(d.mem,62.4);a.equal(d.usb,true);a.equal(d.battery,0)
  a.deepEqual(d.cores.map(x=>x.pct),[50,null])
  a.equal(read({loginfo:'ok',cpu_temp:50}).data.temp,null)
})
test('整机字节和吞吐转换，缺失分项保留为 null',()=>{
  const d=read({loginfo:'ok',monthly_rx_bytes:'10',monthly_tx_bytes:'20',realtime_rx_thrpt:0,monthly_data:'0',daily_data:999,billing_cycle_data:-1}).data
  a.equal(d.monthlyRx+d.monthlyTx,30);a.equal(d.rx,0);a.equal(d.tx,null);a.equal(d.daily,999);a.equal(d.cycle,null);a.equal(d.monthly,0)
})
test('历史最多 60 点，数值未变化提示，换网清无线指标，退出后清空',()=>{
  const series=seriesState(),x={loginfo:'ok',network_type:20,Z5g_rsrp:-90,mem_usage:70}
  let m
  for(let i=0;i<90;i++)m=series.sample(x,1000*i)
  a.equal(m.history.length,60);a.equal(m.still,true)
  m=series.sample({...x,network_type:'LTE',lte_rsrp:-99},90000)
  a.equal(m.still,false);a.equal(m.history[0].mem,70);a.equal(m.history[0].power,null);a.equal(m.history[59].power,-99)
  a.deepEqual(series.sample({loginfo:'disabled'}).history,[])
  a.equal(series.sample(x).history.length,1)
})
test('比较与统计只使用有限值，跨制式拒绝下结论',()=>{
  const x=basePoint({power:-104,snr:0,network:'5G'},1000)
  a.match(compareSpots(x,{...x,power:-89}),/增加 15 dB/)
  a.match(compareSpots(x,{...x,network:'4G'}),/不宜直接/)
  a.equal(basePoint({power:-105},1000),null)
  a.deepEqual(statistics([null,5,0,10,NaN]),{n:3,min:0,max:10,mean:5,delta:5})
  a.equal(statistics([10]).delta,null)
})
test('偏好白名单与无效值回退，默认不开提醒、不设预算',()=>{
  a.deepEqual(preferences({pro:1,period:0,heat:255,ram:12,budget:-1,alarm:'yes',secret:'placeholder'}),DEFAULTS)
  a.equal(preferences({budget:20,pro:true}).budget,20)
  a.equal(Object.hasOwn(preferences({secret:'x'}),'secret'),false)
})
test('数值报表不把任意文本作为公式写入',()=>{
  const csv=metricCsv([{time:0,x:'=1+1',y:0,z:-100}],[['x','X'],['y','Y'],['z','Z']])
  a.ok(!csv.includes('=1+1'));a.match(csv,/,,0,-100/)
})

import {comparisonCsv,extremaTime,warningText} from '../src/data.mjs'
test('A/B 对比表只含固定标题、制式、频段和数值',()=>{
 const a1={network:'5G',time:0,band:'N41 + N78',power:-91,snr:16,quality:-9}
 const b1={network:'=X',time:5000,band:'=SUM(3)',power:'bad',snr:0,quality:null}
 const txt=comparisonCsv(a1,b1)
 a.match(txt,/N41 \+ N78,-91,16,-9/)
 a.ok(!txt.includes('=')&&!txt.includes('bad'))
 a.equal(txt.trim().split('\r\n').length,3)
})
test('极值时间取第一个有效值，空项不参与',()=>{
 a.deepEqual(extremaTime([{time:0,a:null},{time:100,a:3},{time:200,a:0},{time:400,a:3}],'a'),{min:200,max:100})
 a.deepEqual(extremaTime([],'a'),{min:null,max:null})
})
test('提醒由本地阈值控制，缺失读数不报警',()=>{
 a.equal(warningText({temp:110,mem:98},DEFAULTS),'')
 const p=preferences({alarm:true})
 a.equal(warningText({temp:65,mem:89},p),'温度 65℃')
 a.equal(warningText({temp:null,mem:90},p),'内存 90%')
 a.equal(warningText({temp:null,mem:null},p),'')
})
