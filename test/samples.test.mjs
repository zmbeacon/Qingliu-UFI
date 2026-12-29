import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {trParseReport} from '../src/traffic.mjs'
const load=name=>fs.readFileSync(new URL('../samples/'+name,import.meta.url),'utf8')
test('交付练习 CSV 可以按 4 台匿名设备读取',()=>{
 const out=trParseReport(load('usage.csv'))
 assert.equal(out.length,4)
 assert.doesNotMatch(JSON.stringify(out),/例一|例二|例三|例四/)
})
