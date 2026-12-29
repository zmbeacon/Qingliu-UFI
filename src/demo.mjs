import {plugins} from './catalog.mjs'
import {icon} from './icons.mjs'
import {fakeTraffic,fakeTrafficPrefs} from './traffic-demo.mjs'
import {trafficReadCommand,appReadout,appUsbReadout} from './device-read.mjs'
const q=id=>document.getElementById(id)
const names=['示例平板','示例电脑','示例手机','示例电视']
export const fakeReport=source=>{
 const radio='rf=1\noffload=true\ntether=0\ndns_size=128\ndns_ttl=60\ncc=cubic\navailable=reno cubic\nwindow=1\nrmem=4096 87380 6291456\nwmem=4096 16384 4194304'
 const cpu=Array.from({length:8},(_,i)=>['online=1','cur='+(510000+120000*i),'max='+(i<4?1800000:2300000),'governor=schedutil','policies=performance schedutil powersave','freqs=510000 740000 1240000 '+(i<4?'1800000':'2300000')].map(pair=>'cpu'+i+'.'+pair).join('\n')).join('\n')
 return (source==='all'?'QL2-SHELL-2\n':'QL2-APP-2\n')+(source==='all'?'usb_config=0\nusb_state=0\n'+radio+'\n'+cpu:source==='radio'?radio:cpu)+'\nQL2-END'
}
const formatted=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
export function initDemo(sources){
 if(!['file:','about:'].includes(location.protocol))return
 const active=q('profile'),strip=document.querySelector('nav'),combo=q('combined')
 q('offline-warning').hidden=true
 let pick='network',step=0,clockJob,led=true,perf=false
 const json=(value,code=200)=>new Response(JSON.stringify(value),{status:code,headers:{'Content-Type':'application/json'}})
 const latency=()=>new Promise(res=>setTimeout(res,active.value==='slow'?2200:55))
 const stats=()=>active.value==='simple'
 function mock(){
   const profile=active.value
   if(profile==='empty'){window.UFI_DATA=undefined;return}
   if(profile==='lock'){window.UFI_DATA={loginfo:'no'};return}
   const high=profile==='hot',wave=[0,2,1,-1,0,-2,1,-1,0,1,-3,0][step%12]
   const obj={loginfo:'ok',network_type:profile==='lte'?'13':'20',usb_port_switch:'0',wifi_access_sta_num:'3',battery:'72',
     monthly_rx_bytes:String(8765200031+step*90000),monthly_tx_bytes:'517891023',realtime_rx_thrpt:String(1173426+wave*247421),realtime_tx_thrpt:68072+wave*10321}
   if(profile==='lte')Object.assign(obj,{lte_rsrp:-116+wave,Lte_snr:1+wave,lte_rsrq:-17,Lte_bands:'3',Lte_bands_widths:'20 MHz',Lte_pci:'208',Lte_fcn:'1650',lte_rssi:-81})
   else Object.assign(obj,{Z5g_rsrp:(profile==='room'?-106:-83)+wave,Nr_snr:(profile==='room'?6:19)+wave,nr_rsrq:-10,Nr_bands:'41',
     Nr_pci:'121',Nr_fcn:'504990',Nr_bands_widths:'100 MHz',nr_rssi:-58,lte_rsrp:-95+wave,Lte_bands:'3',Lte_snr:10+wave,lte_rsrq:-12})
   if(!stats()){
     const hot=(high?73300:41300)+wave*370
     const now=new Date(),month=now.getMonth(),year=now.getFullYear()
     Object.assign(obj,{daily_data:384238317+step*90000,monthly_data:Number(obj.monthly_rx_bytes)+Number(obj.monthly_tx_bytes),
       billing_cycle_data:9143629941+step*90000,billing_cycle_start:formatted(new Date(year,month,1)),billing_cycle_end:formatted(new Date(year,month+1,0)),
       cpu_temp:hot,mem_usage:(high?93:63)+wave,cpu_usage:(high?87:21)+3*wave,battery_charging:'1',cpuFreqInfo:{},cpuUsageInfo:{},
       boot_time:93210000+step*2300,current_now:-209300+wave*4000,voltage_now:3910000,
       cpu_temp_list:['cpu-big','cpu-little','soc','gpu','battery'].map((type,i)=>({type,temp:hot-i*(high?6200:1650)})),
       internal_total_storage:16*1073741824,internal_available_storage:11857300281,external_total_storage:0,
       memInfo:{mem_total_kb:2097152,mem_available_kb:Math.floor(2097152*(100-((high?93:63)+wave))/100),swap_total_kb:1048576,swap_free_kb:794330}
     })
     for(let i=0;i<8;i++){
       obj.cpuFreqInfo['cpu'+i]={cur:high?1650+40*wave+i*15:530+i*135+wave*59,max:i<4?1800:2300}
       obj.cpuUsageInfo['cpu'+i]=String(high?81+(i*7)%17:12+(i*13+step)%27)
     }
   }
   if(profile==='conflict')obj.monthly_data=0
   if(profile!=='extra'){
     delete obj.billing_cycle_data;delete obj.billing_cycle_start;delete obj.billing_cycle_end;delete obj.boot_time
   }
   window.UFI_DATA=obj
 }
 const adapter={
  async request(path,body){
    await latency()
    const state=active.value
    if(['lock','empty','denied'].includes(state))return json({error:'模拟拒绝'},403)
    const [route,query]=path.split('?'),args=new URLSearchParams(query)
    if(route==='/api/goform/goform_get_cmd_process'){
      const cmd=args.get('cmd')
      if(cmd.startsWith('station_list')){
        const entries=names.map((hostname,i)=>({hostname,mac_addr:'02:00:00:00:00:0'+(i+1),ip_addr:'192.0.2.'+(i+10)}))
        return json({station_list:entries.filter((el,i)=>i!==1),lan_station_list:[entries[1]],devices:[{mac:entries[1].mac_addr,hostname:'示例电脑（有线）'}]})
      }
      if(cmd.startsWith('performance_mode'))return json({indicator_light_switch:led?'1':'0',performance_mode:stats()?undefined:perf?'1':'0'})
      if(cmd.startsWith('net_select'))return json({net_select:'AUTO',lte_band_lock:'1,3,8',nr_band_lock:stats()?'':'41,78',
         neighbor_cell_info:[[41,504990,121,-85,-10,18],[78,630080,233,-92,-11,17],[3,1650,208,-101,-14,3],[1,350,94,-90,-10,10]].map(([band,earfcn,pci,rsrp,rsrq,sinr])=>({band,earfcn,pci,rsrp,rsrq,sinr})),locked_cell_info:[]})
    }
    if(route==='/api/usb_status')return json({maxSpeed:0,details:{typec_mode:'gadget',gadget_speed:'USB 2.0 (480Mbps)',devices:[]}})
    if(route==='/api/connInfo')return json({result:'success',data:{tcp:'84',tcp_active:'55',tcp_other:'29',tcp6:stats()?'-1':'11',udp:'18',udp6:'2',unix:'104'}})
    if(route==='/api/adb_alive')return json({result:stats()?'false':'true'})
    if(route==='/api/adb_wifi_setting')return json({enabled:false})
    if(route==='/api/cellularUsage'){
      const list=[],date=new Date(Number(args.get('startTime'))),end=Number(args.get('endTime'))
      while(date.getTime()<=end&&list.length<90){
        list.push({date:formatted(date),usage:String(state==='zero'?0:((date.getDate()*143)%1780+83)*1048576)})
        date.setDate(date.getDate()+1)
      }
      return json({result:'success',usage:list})
    }
    if(route==='/api/user_shell'){
      const wrap=content=>json({result:{done:true,content}})
      if(stats())return wrap('QL2-DENIED')
      if(body?.command===appUsbReadout())return wrap('QL2-APP-2\nusb_config=0\nusb_state=0\nQL2-END')
      for(const key of ['cpu','radio'])if(body?.command===appReadout(key))return wrap(fakeReport(key))
      for(const kind of ['engine','daily','snapshots','stats']){
        if(body?.command!==trafficReadCommand(kind))continue
        const f=fakeTraffic(kind)
        return wrap('QL2-FILE-2 '+Math.floor(f.mtime/1000)+' '+new TextEncoder().encode(f.text).length+'\n'+f.text+'\nQL2-END')
      }
    }
    return json({error:'未知的模拟接口'},400)
  },
  async setting(form){
    await latency()
    if(active.value==='denied')return json({error:'模拟拒绝'},403)
    if(form.goformId==='PERFORMANCE_MODE_SETTING')perf=form.performance_mode==='1'
    else if(form.goformId==='INDICATOR_LIGHT_SETTING')led=form.indicator_light_switch==='1'
    else return json({error:'未知操作'},400)
    return json({result:'success'})
  }
 }
 const show=k=>combo.checked||k===pick
 window[Symbol.for('qingliu.offline.2')]=Object.freeze({show,adapter,trafficPrefsDemo:fakeTrafficPrefs(),readout:fakeReport('all')})
 const change=(scroll=false)=>{
   const view={home:'模拟 4.1.5 的常用字段，所有读数都是虚构的。',room:'可与窗边读数对比。当前模拟室内较弱信号。',lte:'制式变化会中断原来的无线曲线。',hot:'试试温度与性能里的分级提醒。',extra:'此处额外提供账期和开机时长。4.1.5 的公开实现没有这两项。',simple:'扩展读数缺失时显示未知。',denied:'模拟主动接口被拒，页面缓存可能仍然有效。',zero:'日账全零也可能表示没有统计权限。',conflict:'月总量为零，分项却有流量，预算和月归档将暂停。',slow:'虚构接口会等待约 2.2 秒再返回。',lock:'模拟宿主退出登录。',empty:'模拟宿主没有提供状态对象。'}
   q('scene-note').textContent=view[active.value]
   mock()
   for(const btn of strip.querySelectorAll('[data-picker]'))btn.setAttribute('aria-pressed',String(btn.dataset.picker===pick))
   document.dispatchEvent(new CustomEvent('ql-demo-select'))
   if(scroll){
     const host=document.getElementById('qingliu-2-'+pick)
     if(combo.checked&&host)host.scrollIntoView({block:'start'})
     else window.scrollTo({top:0,behavior:'auto'})
   }
 }
 for(const [idx,plugin] of plugins.entries()){
   const b=document.createElement('button')
   b.type='button';b.dataset.picker=plugin.id;b.setAttribute('aria-label',plugin.name)
   b.style.setProperty('--accent',['#086c5c','#925124','#245aa6','#315c6d'][idx])
   b.innerHTML=icon(plugin.id,20)+'<span>'+plugin.name+'</span><small>'+plugin.short+'</small>'
   b.onclick=()=>{pick=plugin.id;change(true)}
   strip.append(b)
 }
 active.onchange=()=>{step=0;change()}
 combo.onchange=()=>change(true)
 function schedule(){
   clearInterval(clockJob)
   if(!document.hidden)clockJob=setInterval(()=>{step++;mock()},2300)
 }
 document.addEventListener('visibilitychange',schedule)
 window.addEventListener('pagehide',()=>clearInterval(clockJob))
 window.addEventListener('pageshow',schedule)
 change();schedule()
 const cards=[
 ['usage.csv','旧 09 报表','在旧表排行里查看匿名设备。'],
 ['events.log','文本日志','试用脱敏、按级别和标记筛选。'],
 ['readout.txt','无线 ADB 样本','可在网络或温度插件中导入。'],
 ['daily.json','逐台日账','在流量插件里打开旧统计资料。'],
 ['traffic_device_limits.json','旧限速表','在流量账本的支持范围里核对旧限值。']
 ]
 const materials=sources
 for(const [name,title,caption] of cards){
   const card=document.createElement('section'),b=document.createElement('button')
   card.innerHTML='<div><h3>'+title+'</h3><p>'+caption+'</p></div>'
   b.type='button';b.textContent='保存 '+name;b.dataset.sample=name
   b.onclick=()=>{
     let url
     const link=document.createElement('a')
     try{
       url=URL.createObjectURL(new Blob([materials[name]],{type:'text/plain;charset=utf-8'}))
       link.href=url;link.download=name
       document.body.append(link);link.click()
       q('sim-result').textContent='已请求保存 '+name+'，请核对浏览器下载记录。'
     }catch{q('sim-result').textContent='无法在当前浏览器下载，可从压缩包内的 samples 中取得。'}
     finally{link.remove();if(url)setTimeout(()=>URL.revokeObjectURL(url),30000)}
   }
   card.append(b);q('materials').append(card)
 }
 q('get-files').onclick=()=>{
  q('examples').open=true
  q('examples').scrollIntoView({block:'start'})
  q('examples').querySelector('summary').focus({preventScroll:true})
 }
}
