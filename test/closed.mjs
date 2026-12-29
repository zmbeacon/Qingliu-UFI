// Use the final unaltered shadow root. No JS modifications to the component or its host API.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
process.chdir(path.dirname(path.dirname(fileURLToPath(import.meta.url))))
const {chromium}=createRequire(import.meta.url)('playwright')
const artifact=fs.readFileSync('dist/Qingliu-Local-1.0.0.txt','utf8')
const content=artifact.match(/<script>[\s\S]+<\/script>/)[0]
const url=pathToFileURL(path.resolve('qa/closed.html')).href
fs.mkdirSync('qa',{recursive:true})
fs.writeFileSync('qa/closed.html',`<!doctype html><html lang="zh"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';connect-src 'none';base-uri 'none';form-action 'none'">
<body style="background:#172735;color:#fff;margin:0"><main class="container"><div class="functions-container">模拟宿主</div></main>
<script>window.UFI_DATA=Object.freeze({loginfo:"ok",network_type:"20",Z5g_rsrp:"-93",Nr_snr:"12",Nr_bands:41});</script>
${content}${content}</body></html>`)
const chromiumOptions=process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:fs.existsSync(chromium.executablePath())?{}:{channel:'chrome'}
const b=await chromium.launch({headless:true,...chromiumOptions,args:['--disable-background-networking','--disable-component-update','--disable-sync','--disable-extensions','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND']})
const fail=[]
try{
 const ctx=await b.newContext({offline:true,serviceWorkers:'block',viewport:{width:900,height:1000}})
 await ctx.route('**/*',r=>{if(r.request().url()===url)return r.continue();fail.push('network');return r.abort()})
 const p=await ctx.newPage()
 p.on('request',r=>{if(r.url()!==url)fail.push('request')})
 p.on('pageerror',e=>fail.push(e.message))
 await p.goto(url)
 const h=p.locator('#qingliu-local-v1-widget')
 assert.equal(await h.count(),1)
 assert.ok(await h.isVisible())
 assert.equal(await h.evaluate(node=>node.shadowRoot),null)
 const reader=await ctx.newCDPSession(p)
 const headings=async()=>(await reader.send('Accessibility.getFullAXTree')).nodes.filter(el=>el.role?.value==='heading').map(el=>el.name?.value).join(' ')
 const setting=async()=>p.evaluate(()=>JSON.parse(localStorage.getItem('qingliu.local.preferences.v1')||'{}').pro)
 await p.keyboard.press('Tab');await p.keyboard.press('Tab');await p.keyboard.press('Enter')
 assert.equal(await setting(),true)
 assert.match(await headings(),/网络与射频控制台/)
 await p.keyboard.press('Shift+Tab');await p.keyboard.press('Enter')
 assert.equal(await setting(),false)
 assert.match(await headings(),/信号与位置/)
 await p.reload()
 assert.equal(await h.count(),1)
 assert.equal(await setting(),false)
 assert.deepEqual(fail,[])
 fs.writeFileSync('qa/closed.json',JSON.stringify({closed:true,realDevice:false,keyboard:true,dupe:true,errors:fail,sha256:createHash('sha256').update(artifact).digest('hex')}))
 console.log('PASS · closed shadow root, keyboard mode switch, re-injection and reload. Zero requests.')
}finally{await b.close()}
