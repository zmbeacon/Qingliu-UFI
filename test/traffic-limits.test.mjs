import test from 'node:test';
import assert from 'node:assert/strict';
import { LedgerError, LIMIT_MAX_KB, LEGACY_LIMIT, parseLimitBackup, parseLegacy } from '../src/traffic-ledger.mjs';
import {
  convertLimit, limitSize, limitSeconds, durationLabel, limitDisplay, selectLimits,
  limitCsv, mountTrafficLimits, limitMarkup
} from '../src/traffic-limits.mjs';

const first = '02:7A:23:34:45:56';
const second = '02:7A:23:34:45:57';
const third = '02:7A:23:34:45:58';
const old = JSON.stringify({
  [first]:{up:128,down:1024,upUnit:'Mbps',downUnit:'MB/s'},
  [second]:{up:0,down:0},
  [third]:{up:1,down:0,upUnit:'Kbps'}
});
const parseSingle = row => parseLimitBackup(JSON.stringify({ [first]:row }));
const reject = raw => assert.throws(()=>parseLimitBackup(raw),LedgerError);

test('旧限速按保存整数读取，单位仅用于回显，不二次换算，不留下硬件地址',()=>{
  const report = parseLimitBackup('\uFEFF' + old);
  assert.equal(report.missingUnits,3);
  assert.deepEqual(report.rows,[
    {id:1,up:128,down:1024,upUnit:'Mbps',downUnit:'MB/s'},
    {id:2,up:0,down:0,upUnit:'KB/s',downUnit:'KB/s'},
    {id:3,up:1,down:0,upUnit:'Kbps',downUnit:'KB/s'}
  ]);
  assert.doesNotMatch(JSON.stringify(report),/02:7A|mac|name|hostname/i);
  assert.deepEqual(limitDisplay(128,'Mbps'),{saved:'128 KB/s',asInput:'旧版回显 1 Mbps'});
  assert.equal(limitDisplay(1024,'MB/s').asInput,'旧版回显 1 MB/s');
  assert.equal(limitDisplay(1,'Kbps').asInput,'旧版回显 8 Kbps');
  assert.equal(limitDisplay(0,'KB/s').saved,'未设');
  assert.match(limitDisplay(1,'MB/s').asInput,/非零/);
  assert.match(limitDisplay(16,'Mbps').asInput,/0\.13 Mbps/);
  assert.equal(parseSingle({up:'10',down:'20'}).rows[0].down,20);
  assert.throws(()=>parseLegacy(old),/限速单位/);
});

test('拒绝诊断包、冒名字段、地址别名冲突、无效单位和损失精度的限速文件',()=>{
  const pair = '{"up":1,"down":2}';
  const payload = '{"' + first + '":' + pair + '}';
  for (const raw of [
    '', '[]','{}','null','[DIAG] private', '[{"mac":"test","up":1,"down":2}]',
    '{"summary":{},"devices":{}}', '{"bad":' + pair + '}', '{"00:00:00:00:00:00":' + pair + '}',
    '{"' + first + '":' + pair + ',"' + first.toLowerCase().replaceAll(':','-') + '":' + pair + '}',
    payload.replace('"up":1','"up":2,"up":1'),payload.replace('"up":1','"up":2,"\\u0075p":1'),
    payload.replace('1,','-1,'),payload.replace('1,','1.000000000000000001,'),
    payload.replace('1,','-0,'),payload.replace('1,','1e-500,'),
    payload.replace('{','{"__proto__":{"x":5},'),payload+' '.repeat(LEGACY_LIMIT),
    '['.repeat(16)+payload+']'.repeat(16)
  ]) reject(raw);
  for (const bad of [
    {up:1},{down:1},{up:null,down:0},{up:1,down:false},{up:0.01,down:1},{up:-1,down:2},{up:1,down:'1e5'},
    {up:LIMIT_MAX_KB+1,down:1},{up:10,down:5,upUnit:null},{up:4,down:2,downUnit:'MiB/s'},
    {up:10,down:5,upUnit:'__proto__'},{up:1,down:2,hostname:'secret'},
    {up:1,down:2,total:3},{up:1,down:2,ip:'192.0.2.8'},{up:1,down:2,downUnit:'=HYPERLINK()'}
  ]) assert.throws(()=>parseSingle(bad),LedgerError);
  assert.equal(({}).x,undefined);
});

test('限速副本最多一千台，超出容量中止，所有分页均按筛选条件匿名导出',()=>{
  const make = count => JSON.stringify(Object.fromEntries(Array.from({length:count},(_,i)=>[
    '02:80:01:00:' + Math.floor(i/256).toString(16).padStart(2,'0') + ':' + (i%256).toString(16).padStart(2,'0'),
    {up:i%2,down:i%3}
  ])));
  const {rows} = parseLimitBackup(make(1000));
  assert.equal(rows.length,1000);
  reject(make(1001));
  assert.equal(selectLimits(rows,'up').length,500);
  assert.equal(selectLimits(rows,'down').length,666);
  assert.equal(selectLimits(rows,'none').length,167);
  assert.equal(selectLimits(rows,'both').length,333);
  const csv = limitCsv(selectLimits(rows,'both'));
  assert.equal(csv.trim().split('\n').length,334);
  assert.match(csv,/设备 01,1,KB\/s,1,KB\/s,双向有值/);
  assert.doesNotMatch(csv,/02:80|secret|mac|host/i);
  assert.match(limitCsv([{...rows[0], id:'=BAD',mac:first,note:'=private'}]),/设备 01,0,KB\/s,0,KB\/s,双向未设/);
  assert.throws(()=>limitCsv([{...rows[0],upUnit:'=bad'}]));
  assert.throws(()=>limitCsv([{...rows[0],down:'1,=bad'}]));
});

test('四种速率单位按旧 1024 基数换算，小数恰好一半时向上取整',()=>{
  const equal = [convertLimit('1024','KB/s'),convertLimit('1','MB/s'),convertLimit('8192','Kbps'),convertLimit('8','Mbps')];
  for (const result of equal) {
    assert.equal(result.raw,1024);
    assert.equal(result.saved,1024);
    assert.equal(result.rounded,false);
    assert.deepEqual(result.values.map(x=>x.value),[1024,1,8192,8]);
  }
  assert.equal(convertLimit('0.49','KB/s').saved,0);
  assert.equal(convertLimit('.5','KB/s').saved,1);
  assert.equal(convertLimit('4','Kbps').saved,1);
  assert.equal(convertLimit('3.999999','Kbps').saved,0);
  assert.equal(convertLimit('0.00049','MB/s').saved,1);
  assert.equal(convertLimit('0.000488','MB/s').saved,0);
  assert.equal(convertLimit('0.003906','Mbps').saved,0);
  assert.equal(convertLimit('0.003907','Mbps').saved,1);
  const small = convertLimit('1','Kbps');
  assert.equal(small.raw,0.125);
  assert.equal(small.rounded,true);
  assert.equal(small.saved,0);
  assert.equal(small.values[2].value,1);
  assert.equal(convertLimit('0','Mbps').rounded,false);
});

test('预计耗时只取归一后的 KB/s，零上限不能表示无限速度，空文件和不足一秒单独显示',()=>{
  const hundred = limitSize('100','MiB');
  assert.equal(hundred,102400);
  assert.equal(limitSize('0.5','GiB'),524288);
  assert.equal(limitSeconds(hundred,convertLimit('8','Mbps').saved),100);
  assert.equal(limitSeconds(hundred,convertLimit('1','Mbps').saved),800);
  assert.equal(limitSeconds(hundred,convertLimit('1','Kbps').saved),null);
  assert.equal(limitSeconds(0,0),0);
  assert.equal(limitSeconds(1,2),0.5);
  assert.equal(durationLabel(100),'约 1 分 40 秒');
  assert.equal(durationLabel(3661.5),'约 1 小时 1 分 2 秒');
  assert.equal(durationLabel(86401),'约 1 天 1 秒');
  assert.match(durationLabel(null),/无法估时/);
  assert.match(durationLabel(0),/空文件/);
  assert.equal(durationLabel(0.3),'不到 1 秒');
});

test('换算输入拒绝负值、科学计数、单位混淆、脚本、过多小数位和非安全整数',()=>{
  for (const bad of ['',null,NaN,Infinity,-1,'-0','1e10','1.0000001','0x10','1,234','<x>','9007199254740992']){
    assert.throws(()=>convertLimit(bad,'Mbps'),LedgerError);
    assert.throws(()=>limitSize(bad,'MiB'),LedgerError);
  }
  for (const unit of ['MBPS','MiB/s','__proto__','constructor',null]) assert.throws(()=>convertLimit('1',unit));
  assert.throws(()=>limitSize('1','KB/s'));
  assert.throws(()=>limitSeconds(100,-1));
  assert.throws(()=>limitSeconds(100,0.1));
  assert.throws(()=>limitDisplay(LIMIT_MAX_KB+1,'Mbps'));
});

// Minimal Node fixture for the local tool. No browser APIs, device bridges or real files.
function fakePanel(t) {
  const original = globalThis.document;
  const panel = {allow:true, good:true, prompts:[], downloads:[], denied:0, hidden:false};
  class Item {
    constructor() {
      this.dataset = {};
      this.children = [];
      this.handlers = {};
      this.attributes = {};
      this.classList = { toggle(){}, add(){} };
      this.value = '';
      this.disabled = false;
      this._text = '';
    }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; this._text = ''; }
    get textContent() { return this._text + this.children.map(x=>x.textContent).join(''); }
    set textContent(v) { this._text = String(v); this.children = []; }
    addEventListener(key,fn) { this.handlers[key] = fn; }
    fire(key = 'click') { if (!this.disabled) return this.handlers[key]?.(); }
    closest() { return panel.hidden ? this : null; }
    setAttribute(key,val) { this.attributes[key] = val; }
    scrollIntoView() {}
    focus() {}
    click() { return this.fire(); }
  }
  globalThis.document = { createElement:()=>new Item(), hidden:false };
  const nodes = {};
  for (const [,key] of limitMarkup.matchAll(/data-trc="(\w+)"/g)) {
    assert.equal(nodes[key],undefined,'duplicate control ' + key);
    nodes[key] = new Item();
    nodes[key].dataset.trc = key;
  }
  const root = {querySelectorAll:()=>Object.values(nodes)};
  function blocked() { panel.denied++; throw Error('no host calls'); }
  panel.kit = {
    readStations:blocked,readTrafficFile:blocked,readUsage:blocked,save:blocked,
    confirm:async (...p)=>{panel.prompts.push(p);return panel.allow;},
    download:(...args)=>{ if (panel.good) panel.downloads.push(args); return panel.good; }
  };
  const mod = mountTrafficLimits(root,panel.kit);
  t.after(()=>{
    mod.destroy();
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
    assert.equal(panel.denied,0);
  });
  panel.n = nodes;
  panel.mod = mod;
  panel.load = (content, name='traffic_device_limits',size=200) => {
    nodes.file.files = [{ name, size, text:typeof content === 'function' ? content : async()=>content }];
    return nodes.file.fire('change');
  };
  return panel;
}

test('面板两方向独立计算，选择文件后带入保存整数；只清除与文件关联的输入',async t=>{
  const f = fakePanel(t), n = f.n;
  assert.match(n.upTime.textContent,/13 分 20 秒/);
  assert.match(n.downTime.textContent,/1 分 40 秒/);
  n.up.value = '-1';
  n.up.fire('input');
  assert.equal(n.up.attributes['aria-invalid'],'true');
  assert.match(n.downTime.textContent,/1 分 40 秒/);
  n.defaults.fire();
  assert.equal(n.up.value,'1');
  await f.load(old);
  assert.equal(n.result.hidden,false);
  assert.equal(n.rows.children.length,3);
  assert.doesNotMatch(n.rows.textContent,/02:7A/);
  assert.match(f.prompts[0][1],/补账底稿/);
  n.rows.children[0].children.at(-1).fire();
  assert.equal(n.calc.open,true);
  assert.equal(n.up.value,'128');
  assert.equal(n.down.value,'1024');
  assert.equal(n.upUnit.value,'KB/s');
  assert.match(n.downTime.textContent,/1 分 40 秒/);
  n.down.value = '77';
  n.down.fire('input');
  f.mod.conceal();
  assert.equal(n.down.value,'77');
  assert.equal(n.rows.children.length,3);
  await n.clear.fire();
  assert.equal(n.result.hidden,true);
  assert.equal(n.rows.children.length,0);
  assert.equal(n.up.value,'1');
  assert.equal(n.down.value,'77');
  f.mod.reset();
  assert.equal(n.down.value,'8');
});

test('面板错误文件、未授权替换、读取中断和失效确认不能丢掉上次正常记录',async t=>{
  const f=fakePanel(t), n=f.n;
  await f.load(old);
  const before = n.rows.textContent;
  const next = JSON.stringify({[first]:{up:50,down:0}});
  for(const bad of ['{}','not json','{"diagnostics":"private"}']) {
    await f.load(bad);
    assert.match(n.notice.textContent,/上次限速副本仍在/);
    assert.doesNotMatch(n.notice.textContent,/private/);
  }
  let read = 0;
  await f.load(async()=>{read++;return next;},'traffic_device_limits',LEGACY_LIMIT+1);
  await f.load(async()=>{read++;return next;},'traffic_engine_stats.json');
  assert.equal(read,0);
  f.allow = false;
  await f.load(next);
  assert.equal(n.rows.textContent,before);
  await n.clear.fire();
  assert.equal(n.rows.textContent,before);
  f.allow = true;
  let resolve;
  const input = f.load(()=>new Promise(r=>{resolve=r;}));
  f.mod.conceal();
  resolve(next);
  await input;
  assert.equal(n.rows.textContent,before);
  f.kit.confirm=()=>new Promise(r=>{resolve=r;});
  const replacing = f.load(next);
  await Promise.resolve();
  f.mod.conceal();
  resolve(true);
  await replacing;
  assert.equal(n.rows.textContent,before);
  const clearing = n.clear.fire();
  f.mod.conceal();
  resolve(true);
  await clearing;
  assert.equal(n.rows.textContent,before);
});

test('面板导出按筛选全部记录重新编号。下载失败、取消和隐藏后不产生文件', async t=>{
  const f=fakePanel(t), n=f.n;
  await f.load(old);
  n.filter.value = 'none';
  n.filter.fire('change');
  assert.equal(n.rows.children.length,1);
  assert.match(n.rows.textContent,/设备 02/);
  f.good = false;
  await n.export.fire();
  assert.match(n.notice.textContent,/下载未能发起/);
  f.good = true;
  f.allow = false;
  await n.export.fire();
  assert.equal(f.downloads.length,0);
  f.allow = true;
  await n.export.fire();
  assert.equal(f.downloads.length,1);
  assert.match(f.downloads[0][1],/设备 01,0,KB\/s,0,KB\/s,双向未设/);
  assert.doesNotMatch(f.downloads[0][1],/设备 02|02:7A/);
  let resolve;
  f.kit.confirm=()=>new Promise(r=>{resolve=r;});
  const pending=n.export.fire();
  f.mod.conceal();
  resolve(true);
  await pending;
  assert.equal(f.downloads.length,1);
});
