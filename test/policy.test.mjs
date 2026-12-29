import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {plugins,filename} from '../src/catalog.mjs'
import {inventory} from '../src/inventory.mjs'
import {appReadout,appUsbReadout,trafficReadCommand,terminalReadout} from '../src/device-read.mjs'
process.chdir(path.dirname(path.dirname(fileURLToPath(import.meta.url))))
const read=f=>fs.readFileSync(f,'utf8')
const meta=JSON.parse(read('qa/build.json'))
const preview=read('dist/Preview.html')
const hash=s=>createHash('sha256').update(s).digest('hex')
const units=plugins.map(p=>{
  const name=filename(p),text=read('dist/plugins/'+name)
  const contents=text.match(/<script>([\s\S]+)<\/script>/)
  return {id:p.id,name,raw:text,code:contents[1],block:contents[0]}
})
const byId=key=>units.find(unit=>key===unit.id).code
test('四份独立插件的编号、边界与可解析性一致',()=>{
 assert.deepEqual(plugins.map(p=>[p.id,p.no]),[['network','01'],['state','02'],['traffic','04'],['tools','05']])
 assert.deepEqual(Object.keys(meta).sort(),[...plugins.map(p=>p.id),'sim'].sort())
 assert.equal(units.length,4)
 assert.deepEqual(fs.readdirSync('dist/plugins').sort(),units.map(x=>x.name).sort())
 const all=units.map(x=>x.raw).join('\n\n')
 const parsed=[...all.matchAll(/<!--\s*\[KANO_PLUGIN_START\]\s*(.*?)\s*-->([\s\S]*?)<!--\s*\[KANO_PLUGIN_END\]\s*\1\s*-->/g)]
 assert.equal(parsed.length,units.length)
 const index=inventory(all)
 assert.equal(index.risky,0);assert.equal(index.entries.length,units.length)
 units.forEach((u,i)=>{
  assert.equal(parsed[i][1],u.name);assert.equal(parsed[i][2].trim(),u.block)
  assert.equal(u.raw.match(/<script>/g)?.length,1)
  assert.equal(u.raw.match(/<\/script>/g)?.length,1)
  assert.doesNotThrow(()=>new vm.Script(u.code))
  assert.doesNotMatch(u.code,/<!--|-->|kano_disabled|KANO_PLUGIN_(?:START|END)/i)
 })
})
test('预览中的四份载荷与各自正式文件一致，模拟数据未混入安装包',()=>{
 assert.equal(preview.match(/<script>/g)?.length,units.length+1)
 assert.equal(Buffer.byteLength(preview),meta.sim.bytes)
 for(const entry of Object.values(meta)){
   assert.ok(entry.sourceFiles.length)
   for(const source of entry.sourceFiles){
     assert.match(source,/^src\/[\w-]+\.(?:css|mjs)$/)
     assert.ok(fs.existsSync(source),source)
   }
 }
 for(const u of units){
   assert.equal(hash(u.raw),meta[u.id].sha256);assert.equal(hash(u.block),meta[u.id].scriptSHA256)
   assert.equal(u.name,meta[u.id].filename);assert.equal(Buffer.byteLength(u.raw),meta[u.id].bytes)
   assert.ok(!meta[u.id].sourceFiles.some(n=>n.endsWith('demo.mjs')))
   assert.equal(preview.split(u.block).length,2)
   assert.doesNotMatch(u.code,/示例平板|02:00:00:00:00:0|示例电脑|192\.0\.2\.\d|虚构练习文件/)
 }
 assert.equal(hash(preview),meta.sim.sha256)
 assert.ok(preview.includes("connect-src 'none'")&&preview.includes("frame-src 'none'"))
})
test('禁止提权、设备更新、强制调试、热启、任意指令和宿主保存接口',()=>{
 const deny=[
  /runShellWithRoot|root[_]shell|one_click_shell|checkAdvancedFunc|adbKeepAlive|checkUpdate|getCustomHead|setCustomHead|(?:^|[^A-Za-z])login\(|\bpostData\(|\bhandleAT\(|AT\+[A-Z0-9]|goformId:["'](?:REBOOT|LTE_BAND_LOCK|USB_PORT_SETTING)/,
  /\/api\/(?:ota|fota|AT|reboot|download|update|upgrade|upload|set_custom_head|plugin|version_info)|[/]goform[/](?!goform_(?:get|set)_cmd_process)(?!["'])|manifest[.]json|latest[.]json|\.apk\b|\/sdcard\/|magisk\//i,
  /settings (?:put|delete)|\bsetprop\b|\bchmod\b|\bchown\b|\bsu[ \t]+-c|\badb (?:root|connect|shell|tcpip|reboot|install)\b|killall|drop_caches|\bmount -|[.]execCommand\b|\.readText\(\)|\.clearData\(/i,
  /\b(?:XMLHttpRequest|WebSocket|EventSource|importScripts|WebTransport|RTCPeerConnection|sendBeacon|eval|Function)\s*\(|\bnew\s+(?:Worker|SharedWorker|Image)\b|<iframe|document\.write\(|document\.cookie|window\.open\(|\bjavascript:|import\(|\bnew\s+Function\b|<script[ >]|<form\b/i
 ]
 for(const unit of units){
   // The text inspector identifies this literal name inside a pattern. An actual API call still fails.
   const reviewed=unit.id==='tools'?unit.code.replace('|checkAdvancedFunc/', '|[audit-token]/'):unit.code
   for(const r of deny){const m=r.exec(reviewed);assert.ok(!m,unit.id+' unexpected pattern '+m?.[0])}
 }
})
test('逐插件同源 API 白名单与写权限隔离',()=>{
 const get='/api/goform/goform_get_cmd_process',native='/api/goform/',app='/api/user_shell'
 const expected={
   network:[native,get,app],
   state:[native,get,'/api/goform/goform_set_cmd_process',app],
   traffic:[native,get,app,'/api/cellularUsage'],
   tools:[native,get,app,'/api/usb_status','/api/adb_alive','/api/adb_wifi_setting','/api/connInfo']
 }
 for(const unit of units){
    const set=[...new Set(unit.code.match(/\/api\/[a-zA-Z0-9_\/]+/g)||[])].sort()
    assert.deepEqual(set,expected[unit.id].sort(),unit.id)
    if(unit.id!=='state')assert.doesNotMatch(unit.code,/PERFORMANCE_MODE_SETTING|INDICATOR_LIGHT_SETTING|processAD\(/)
    if(unit.id!=='traffic')assert.doesNotMatch(unit.code,/\/data\/data\/|navigator\.clipboard/)
    if(unit.id!=='network')assert.doesNotMatch(unit.code,/settings get global|\/proc\/sys\/net/)
    if(unit.id!=='state')assert.doesNotMatch(unit.code,/\/sys\/devices\/system\/cpu/)
 }
})
test('生产载荷无外部网络资源，宿主只接受同源会话',()=>{
 for(const u of units){
  const urls=[...u.code.matchAll(/https?:\/\/[a-z0-9./_-]+/ig)].map(m=>m[0])
  assert.deepEqual(urls,[],u.id)
  assert.doesNotMatch(u.code,/<link\s|<style[^>]*src|url\s*\(\s*['"]?https:|@import\s*['"]/i)
 }
 const host=read('src/host.mjs')
 for(const pattern of ["mode:'same-origin'","credentials:'same-origin'","redirect:'error'","loc.port==='2333'","win===win.top",'signal.aborted','session.loginfo'])assert.ok(host.includes(pattern),pattern)
})
test('普通账户和无线终端只读模板只有固定输入，采样伪源不可绑定其他文件',()=>{
 const text=terminalReadout()
 assert.equal(text.trim().split('\n').length,1)
 assert.match(text,/^if \[ "\$\(\/system\/bin\/id -u\)" = 2000 \]; then/)
 const selectors=['engine','stats','daily','snapshots']
 const commands=[...selectors.map(trafficReadCommand),appReadout('radio'),appReadout('cpu'),appUsbReadout(),text]
 for(const cmd of commands){
  const clean=cmd.replaceAll('2>/dev/null','').replaceAll('*,adb,*)','*FLAG*)')
  assert.doesNotMatch(clean,/[<>]|[`]|[*]?[.][.][/]|[|]\s*(?:bash|sh|busybox)\b|\b(?:adb|su|root|reboot|exit 0|rm|mv|cp|touch|tee|wget|curl|chown|kill|chmod|setprop|settings put|mount|exec|dd|eval|switch_user)\b/i)
  const tools=Array.from(clean.matchAll(/\/system\/bin\/([\w.-]+)/g),m=>m[1])
  assert.ok(tools.every(t=>['id','cat','stat','settings','getprop','head'].includes(t)))
  assert.ok(cmd.includes('QL2-END')&&cmd.includes('QL2-DENIED'))
 }
 for(const kind of selectors){
  const command=trafficReadCommand(kind)
  assert.ok(command.includes('! -L')&&command.includes('1048576')&&command.includes('[ -r "$F" ]'))
 }
})
test('浏览器存储只写新插件偏好和主动选择的状态历史，旧命名空间只读',()=>{
 const sources=fs.readdirSync('src').filter(n=>n.endsWith('.mjs')&&!n.includes('demo'))
 const writers=[]
 for(const name of sources){
   const s=read('src/'+name)
   if(/localStorage\.(setItem|removeItem)/.test(s))writers.push(name)
   assert.doesNotMatch(s,/localStorage\.clear\(|indexedDB\.|sessionStorage\.|localStorage\.(?:getItem|removeItem|setItem)\(['"]kano_sms_|window\.UFI_DATA\s*=/)
 }
 assert.deepEqual(writers.sort(),['main.mjs','vitals.mjs'])
 assert.match(read('src/main.mjs'),/event\.isTrusted/)
})
test('交付插件无第三方运行依赖，构建版本和许可副本一致',()=>{
 const json=JSON.parse(read('package.json')),lock=JSON.parse(read('package-lock.json'))
 assert.equal(json.version,'2.0.0')
 assert.deepEqual(Object.keys(json.dependencies||{}),[])
 assert.equal(lock.packages['node_modules/esbuild'].version,json.devDependencies.esbuild)
 const es=read('vendor/esbuild-MIT.txt').replaceAll('\r','').trim()
 assert.ok(read('vendor/UFI-TOOLS-MIT.txt').includes('Permission is hereby granted'))
 assert.ok(es.includes('Permission is hereby granted'))
 for(const unit of units)assert.ok(unit.code.includes(es),unit.id)
 assert.ok(preview.includes(es))
})
