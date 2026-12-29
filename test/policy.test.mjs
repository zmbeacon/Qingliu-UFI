// Static contract for the built TXT. Network denial is also tested dynamically.
import {test} from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import vm from 'node:vm'
const data=n=>fs.readFileSync(fileURLToPath(new URL(n,import.meta.url)),'utf8')
const txt=data('../dist/Qingliu-Local-1.0.0.txt')
const script=txt.match(/<script>([\s\S]+)<\/script>/)?.[1]
test('仅一层导入标记和一段可解析的脚本，模拟器包含同一载荷',()=>{
 a.equal((txt.match(/KANO_PLUGIN_START/g)||[]).length,1)
 a.equal((txt.match(/KANO_PLUGIN_END/g)||[]).length,1)
 a.equal((txt.match(/<script>/g)||[]).length,1)
 a.equal((txt.match(/<\/script>/g)||[]).length,1)
 a.ok(script&&data('../dist/Preview.html').includes('<script>'+script+'</script>'))
 a.doesNotMatch(script,/<!--|-->|kano_disabled|STATIC_SENTINEL|mockScenario|模拟体验 · 非真机/)
 a.doesNotThrow(()=>new vm.Script(script))
})
test('禁用联网、设备控制、版本查询及动态执行入口',()=>{
 const deny=[
   /https?:\/\/|wss?:\/\/|\/goform\/|\/api\/|\/root_shell|\/sdcard\/|\/proc\/|\/sys\/|\/data\/data\//i,
   /\b(fetch|XMLHttpRequest|WebSocket|EventSource|Worker|SharedWorker|importScripts|sendBeacon|WebTransport|RTCPeerConnection)\b|\bnew\s+Image\b/i,
   /runShell|handleAT|getCustomHead|setCustomHead|KANO_baseURL|common_headers|checkUpdate|manifest\.json|latest\.json|\/upload_img|checkEngineUpdate|\.apk\b|\bexecCommand\b/i,
   /\b(?:eval|Function|require|import)\s*\(|\bnew\s+Function|document\.write|<iframe|javascript:|<link\s|@import\b|url\s*\(\s*['"]?https:/i,
   /(?:window|globalThis)\.(?:open|location|fetch|postMessage)|document\.cookie|\.src\s*=|setprop\b|chmod\b|pm uninstall|adb connect|reboot\b/i
 ]
 for(const rule of deny) {
   const v=script.match(rule)
   a.ok(!v,'Unexpected pattern '+(v?.[0]||''))
 }
 a.equal((script.match(/window\.UFI_DATA/g)||[]).length,1)
 a.equal((script.match(/localStorage\.setItem/g)||[]).length,1)
})
test('构建许可和版本锁匹配，成品无原插件包装',()=>{
 const meta=JSON.parse(data('../package.json'))
 a.deepEqual(meta.devDependencies,{esbuild:'0.25.12'})
 a.deepEqual(Object.keys(meta.dependencies||{}),[])
 a.ok(txt.includes(data('../vendor/esbuild-MIT.txt').trim().replaceAll('\r','')))
 a.doesNotMatch(script,/TM_GLASS_V10|KANO_TRAFFIC_PLUGIN_ID|TURBO_ACC_DASHBOARD|uf[i]_plugin_cpu_adjust/i)
})
test('最小浏览器环境不向宿主注入可执行 HTML 或表单提交',()=>{
 for(const x of ['main','data','views','traffic','icons']){
   const s=data('../src/'+x+'.mjs')
   a.doesNotMatch(s,/<form\b|new Function|innerHTML\s*\+=|\.insertAdjacentHTML\(|<iframe|[<\s]on(?:load|error)=|navigator\.clipboard/)
   a.doesNotMatch(s,/UFI_DATA\s*=|\bfetch\s*\(|indexedDB\.|sessionStorage\./)
 }
})
