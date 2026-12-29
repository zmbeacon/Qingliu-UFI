import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parseLog, logHint, logSummary, LOG_LIMIT } from '../src/plain-log.mjs'
import { trParseReport } from '../src/traffic.mjs'
import { parseLimitBackup, parseLegacy, dayTrend, rankDays } from '../src/traffic-ledger.mjs'

const load=name=>fs.readFileSync(new URL('../samples/'+name,import.meta.url),'utf8')

test('随包练习材料只包含五份可独立查看的样本',()=>{
  const list=fs.readdirSync(new URL('../samples/',import.meta.url)).sort()
  assert.deepEqual(list,['daily.json','events.log','readout.txt','traffic_device_limits.json','usage.csv'])
  for (const file of list) assert.ok(load(file).trim().length>0,file)
})
test('交付练习日志可按标记分类，零次失败不误判为异常',()=>{
  const result=parseLog(load('events.log'))
  assert.equal(result.ok,true)
  assert.equal(result.samples.length,7)
  assert.deepEqual(result.samples.slice(4).map(s=>s.tag),['STATS','WARN','SYNC'])
  assert.equal(result.samples.at(-2).level,'warn')
  assert.equal(parseLog('[STATS] 失败次数 0').samples[0].level,'info')
  assert.ok(logHint(result).length>0)
})
test('日志摘要只包含行号、级别与分类，原始内容和地址不进入结果',()=>{
  const result=parseLog('[WARN] SAMPLE-MESSAGE 192.0.2.31\n[ERR] TEST-INPUT\n[SYNC] done')
  assert.deepEqual(result.totals,{error:1,warn:1,info:1})
  assert.deepEqual(result.samples.map(s=>s.number),[1,2,3])
  const text=logSummary(result)
  assert.doesNotMatch(JSON.stringify([result,text,logHint(result)]),/SAMPLE-MESSAGE|TEST-INPUT|192\.0\.2\.31/)
  assert.match(text,/提醒记录/)
  assert.match(text,/异常记录/)
  assert.match(text,/同步记录/)
})
test('日志拒绝诊断包、流量表、空输入、无效编码标记和过大体积',()=>{
  for (const item of ['','\u0000','设备流量监控 · 诊断包','诊断包结束',load('usage.csv'),'a'.repeat(LOG_LIMIT+1),
     '中'.repeat(Math.ceil(LOG_LIMIT/3)+1),'line\n'.repeat(50001)]) {
    const result=parseLog(item)
    assert.equal(result.ok,false)
    assert.equal(logSummary(result),'')
    assert.equal(logHint(result),'')
  }
})
test('交付练习 CSV 可以按四组匿名设备读取',()=>{
  const out=trParseReport(load('usage.csv'))
  assert.equal(out.length,4)
  assert.doesNotMatch(JSON.stringify(out),/例一|例二|例三|例四/)
})
test('逐台日账将整机与各设备分开统计，末日和首日都可用于筛选',()=>{
  const book=parseLegacy(load('daily.json'),'daily')
  assert.equal(book.frames.length,45)
  assert.equal(book.identities,6)
  const stats=rankDays(book,book.frames[0].day,book.frames.at(-1).day)
  assert.equal(stats.wan.count,45)
  assert.equal(stats.ranked.length,6)
  assert.equal(dayTrend(stats.days).sum,stats.ranked.reduce((t,r)=>t+r.total,0))
  assert.ok(stats.wan.sum>dayTrend(stats.days).sum)
})
test('练习旧限速文件的三个方向组合正确且不暴露地址',()=>{
  const x=parseLimitBackup(load('traffic_device_limits.json'))
  assert.equal(x.missingUnits,0)
  assert.deepEqual(x.rows.map(r=>[r.up,r.down]),[[128,1024],[0,2048],[64,0]])
  assert.doesNotMatch(JSON.stringify(x),/02:00|mac|host/i)
})
