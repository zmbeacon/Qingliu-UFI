// Rebuild, then run local-CPU and offline-browser checks. No access to the hotspot.
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
process.chdir(path.dirname(path.dirname(fileURLToPath(import.meta.url))))
const run=args=>{
  const child=spawnSync(process.execPath,args,{encoding:'utf8',timeout:180000,env:{...process.env,NO_COLOR:'1'}})
  if(child.status!==0){console.error(child.stdout,child.stderr,child.error||'');process.exit(1)}
  return child.stdout
}
const sha=(file,algo='sha256',codec='hex')=>createHash(algo).update(fs.readFileSync(file)).digest(codec)
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
fs.mkdirSync('qa',{recursive:true})
const modules=Object.keys(read('package-lock.json').packages)
assert.ok(modules.every(id=>!id||id==='node_modules/esbuild'||id.startsWith('node_modules/@esbuild/')))
const builds=run(['build.mjs'])
const file='dist/Qingliu-Local-1.0.0.txt',before=sha(file),prev=sha('dist/Preview.html')
run(['build.mjs'])
assert.equal(sha(file),before);assert.equal(sha('dist/Preview.html'),prev)
const tests=fs.readdirSync('test').filter(f=>f.endsWith('.test.mjs')).sort().map(f=>'test/'+f)
const unit=run(['--test','--test-reporter=spec',...tests])
const lines=unit.split(/\r?\n/).filter(l=>l.includes('✔')).map(l=>l.slice(l.indexOf('✔')+1).trim().replace(/ \(\d+(?:\.\d+)?ms\)$/,''))
assert.ok(lines.length>=35)
const closed=run(['test/closed.mjs']).trim()
const scenarios=run(['test/browser.mjs']).trim()
const checks=read('qa/browser.json'),orig=read('qa/closed.json')
assert.equal(checks.artifact,before);assert.equal(orig.sha256,before)
assert.equal(checks.networkAttempts.length+checks.uncaughtErrors.length+orig.errors.length,0)
const proof={node:process.version,playwright:createRequire(import.meta.url)('playwright/package.json').version,unitCount:lines.length,tests:lines,closed,scenarios:checks,previewSHA256:prev,bytes:fs.statSync(file).size,identicalRebuild:true}
fs.writeFileSync('qa/verified.json',JSON.stringify(proof,null,2)+'\n')
fs.writeFileSync('qa/结果.txt',[builds,unit,closed,scenarios].join('\n'))
console.log(JSON.stringify({artifact:before,node:process.version,engine:checks.engine,unit:lines.length,scenarios:checks.tested.length,layouts:checks.layoutChecks,net:0,errors:0,rebuild:true}))
