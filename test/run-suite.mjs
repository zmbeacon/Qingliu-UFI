// Build reproducibly and exercise four independent widgets entirely with local fixtures.
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {plugins,filename} from '../src/catalog.mjs'

process.chdir(path.dirname(path.dirname(fileURLToPath(import.meta.url))))
fs.mkdirSync('qa',{recursive:true})
const run=args=>{
  const child=spawnSync(process.execPath,args,{
    encoding:'utf8',timeout:300000,windowsHide:true,maxBuffer:8*1024*1024,
    env:{...process.env,NO_COLOR:'1'}
  })
  if(child.status!==0){
    console.error(child.stdout||'',child.stderr||'',child.error?.message||'')
    process.exit(1)
  }
  return child.stdout.trim()
}
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const products=[...plugins.map(item=>'plugins/'+filename(item)),'Preview.html']
const manifest=()=>Object.fromEntries(products.map(name=>[name,hash('dist/'+name)]))
const ids=plugins.map(item=>item.id)
assert.deepEqual(ids,['network','state','traffic','tools'])

const syntax=[]
for (const dir of ['src','test']) {
  for (const file of fs.readdirSync(dir).filter(n=>n.endsWith('.mjs')).sort()) syntax.push(dir+'/'+file)
}
syntax.push('build.mjs')
for (const file of syntax) run(['--check',file])
console.log('Syntax OK:',syntax.length)

const builds=run(['build.mjs']),before=manifest()
run(['build.mjs'])
assert.deepEqual(manifest(),before)
const tests=syntax.filter(f=>f.startsWith('test/')&&f.endsWith('.test.mjs'))
const unit=run(['--test','--test-reporter=spec',...tests])
const names=unit.split(/\r?\n/).filter(l=>l.includes('✔')).map(l=>
  l.slice(l.indexOf('✔')+1).trim().replace(/ \(\d+(?:\.\d+)?(?:ms|s)\)$/,''))
assert.equal(names.length,Number(unit.match(/pass\s+(\d+)/)?.[1]))
assert.ok(names.length>=110)
assert.doesNotMatch(unit,/skipped\s+[1-9]|cancelled\s+[1-9]|todo\s+[1-9]|fail\s+[1-9]/)
console.log('Static / unit OK:',names.length)

const stage={}
for (const name of ['traffic-browser','browser','enhanced-browser','closed','host-browser','resilience','layout','touch']){
  console.log('Offline check:',name)
  stage[name]=run(['test/'+name+'.mjs'])
}
const extra=read('qa/enhanced.json'),checks=read('qa/browser.json')
const closed=read('qa/closed.json'),layout=read('qa/layout.json')
const host=read('qa/host.json'),fault=read('qa/resilience.json')
const touch=read(process.env.EDGE_PATH?'qa/touch-edge.json':'qa/touch.json')
assert.deepEqual(manifest(),before)
assert.equal(extra.sha256,before['Preview.html'])
assert.equal(extra.results.length,6)
assert.equal(extra.screens.length,24)
assert.equal(checks.tested.length,23)
assert.equal(closed.combinations.length,(1<<ids.length)-1)
assert.equal(closed.guides.length,2)
assert.ok(closed.guides.every(g=>g.compare&&g.budget&&g.report&&g.modes&&g.alarm&&g.wirelessFlags&&g.inventory))
assert.equal(host.results.length,2*ids.length)
for(const profile of ['415','416']){
  assert.deepEqual(host.results.filter(r=>r.profile===profile).map(r=>r.id),ids)
}
assert.equal(fault.groups.length,7)
assert.equal(layout.total,332)
assert.equal(layout.total,layout.tests.length)
for(const list of [checks.requests,checks.errors,closed.requests,closed.errors,layout.issues,layout.requests,
    layout.errors,host.external,host.errors,extra.external,extra.errors])assert.deepEqual(list,[])
assert.equal(fault.networkAttempts+fault.errors,0)
assert.ok(touch.length>=1&&touch.every(row=>row.networkAttempts===0&&row.uncaughtErrors===0&&
  row.touch&&row.orientation&&row.forcedColorLayout&&row.fixtureSHA256===before['Preview.html']))
assert.match(stage['traffic-browser'],/Traffic browser simulation passed 20 checks\. 0 network attempts\./)

const proof={
  generatedAt:new Date().toISOString(),node:process.version,
  playwright:createRequire(import.meta.url)('playwright/package.json').version,
  engine:checks.browser,syntax,unitCount:names.length,tests:names,scenarios:checks.tested,
  enhanced:extra.results,moreLayouts:extra.screens.length,resilience:fault.groups,layouts:layout.total,
  combinations:closed.combinations.length,guiExercises:closed.guides,profileRuns:host.results.length,touch,
  browserModules:{traffic:stage['traffic-browser']},files:before,identicalRebuild:true,
  networkAttempts:0,uncaughtErrors:0,realDevice:false
}
const raw=[builds,unit,...Object.entries(stage).map(([k,v])=>'\n'+k+'\n'+v)].join('\n')
// Generated reports should contain only logical file names, never machine-local paths.
for(const text of [raw,JSON.stringify(proof)]){
  assert.doesNotMatch(text,/(?:file:\/\/|[a-z]:[\\/]|\\\\[^\\\s]+\\)/i)
  assert.ok(!text.includes(process.cwd()))
}
fs.writeFileSync('qa/verified.json',JSON.stringify(proof,null,2)+'\n')
fs.writeFileSync('qa/结果.txt',raw+'\n')
console.log(JSON.stringify({
  unit:names.length,scenarios:proof.scenarios.length,newFlows:proof.enhanced.length,
  newLayouts:proof.moreLayouts,combinations:proof.combinations,layouts:proof.layouts,
  hostProfiles:host.results.length,abnormal:fault.groups.length,reproducible:true,
  network:0,errors:0,device:false
}))
