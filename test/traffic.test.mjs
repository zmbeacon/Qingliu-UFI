import test from 'node:test';
import assert from 'node:assert/strict';
import {
  trParseReport, trRank, trCombine, trAnonymousCsv, trLogCsv, trPoint, trDiff, trBudget, trFormat, trSeries, mountTraffic,
  trArchiveJson, trRestoreArchive, trVisibleArchives, trCsvView, trHistorySlice, trMonthStatus
} from '../src/traffic.mjs';

const header = '名称,MAC,IP,周期上行(B),周期下行(B),周期合计(B),今日上行(B),今日下行(B),今日合计(B)';
const rows = [
  '"A, B",00:00:01,192.0.2.5,101,20,121,1,1,2',
  '"=attack""\ntext",00:00:02,192.0.2.6,1,1,2,990,20,1010',
  '用户3,00:00:03,192.0.2.7,3,2,5,3,4,7'
];
const sample = ['\uFEFFKANO_TRAFFIC CSV 导出','导出时间,测试,插件版本,vTEST','口径,混合','','== 设备明细 ==',header,...rows,'','== 汇总 ==','设备合计(本周期)上行B,105',''].join('\r\n');
const base = new Date(2026,6,12,14,0,0).valueOf();
const point = (data, now = base) => trPoint({ status:'ok', now, data });

test('CSV 筛选按所选口径排序，合并仍可按原行号查找', () => {
  const items = trParseReport(sample);
  items[0].note = 'alpha';
  assert.equal(trCsvView(items,false,'','Alpha','id').total,121);
  assert.equal(trCsvView(items,true,'','','up').records[0].item.id,2);
  assert.equal(trCsvView(items,true,'zero','','down').records.length,0);
  const combined = trCombine(items,new Set([1,3]));
  assert.equal(trCsvView(combined,false,'merged','03','id').total,126);
});

test('月零与分项或今日用量冲突时保留原值、禁算月差，允许核对其他口径', () => {
  for (const fields of [{monthlyRx:1},{monthlyTx:2},{daily:5},{monthlyRx:0,monthlyTx:0,daily:5}]) {
    const current = point({monthly:0,...fields});
    assert.equal(current.monthly,0);
    assert.equal(current.origin,'月总量');
    assert.equal(trMonthStatus(current),'conflict');
    const next = point({monthly:35,daily:10},base+6000);
    assert.match(trDiff(current,next,'monthly').reason,/冲突/);
    const restored = trRestoreArchive(trArchiveJson([current,next],[]));
    assert.equal(trMonthStatus(restored.points[0]),'conflict');
    assert.match(trLogCsv(restored.points,[]),/月总量（冲突）/);
    if (fields.daily) assert.equal(trDiff(current,next,'daily').bytes,5);
    assert.throws(()=>trArchiveJson([current,next],[{field:'monthly',from:base,to:base+6000,bytes:35}]),/冲突/);
  }
  assert.equal(trMonthStatus(point({monthly:0,daily:0,monthlyRx:0,monthlyTx:0})),'zero');
  assert.equal(trMonthStatus(point({monthlyRx:0,monthlyTx:0,daily:5})),'conflict');
  assert.equal(trMonthStatus(point({monthlyTx:0})),'missing');
  assert.equal(trMonthStatus(point({monthlyRx:1,monthlyTx:2})),'reported');
});

test('整机用量按宿主月度字段优先，不重复累加，保留零读数原值', () => {
  assert.equal(point({ monthly:0, monthlyRx:3, monthlyTx:5 }).monthly,0);
  assert.equal(point({ monthlyRx:3,monthlyTx:5 }).monthly,8);
  assert.equal(point({ monthlyRx:3 }).monthly,null);
  assert.equal(point({ monthly: -300, monthlyRx:Infinity, monthlyTx:5 }).monthly,null);
  assert.equal(point({ monthlyRx:Number.MAX_SAFE_INTEGER, monthlyTx:1 }).monthly,null);
  assert.equal(trPoint({status:'locked',data:{monthly:18}}).monthly,null);
  assert.equal(trPoint({status:'unknown',data:{daily:36}}).daily,null);
  assert.equal(trPoint({status:'absent',data:{clients:3}}).clients,null);
  assert.equal(trPoint(null).time,null);
  assert.equal(point({clients:.5}).clients,null);
});

test('预算数值边界与二进制单位', () => {
  for (const value of ['200',' 0 ','0.123','1000000']) assert.equal(trBudget(value), Number(value));
  for (const value of [null,'-1','1e6','0.0001','1000001','Infinity','NaN','--','100%','']) assert.throws(() => trBudget(value));
  assert.equal(trFormat(1048576,true),'1 MiB/s');
  assert.equal(trFormat(1024 ** 3),'1 GiB');
  assert.equal(trFormat(null),'—');
  assert.equal(trFormat(0),'0 B');
});

test('快照差值能区分缺项、回落、跨期、口径变化与时钟倒退', () => {
  const start = point({monthly:20,daily:7});
  const end = point({monthly:24,daily:7},base+3000);
  assert.equal(trDiff(start,end,'monthly').bytes,4);
  assert.equal(trDiff(start,end,'daily').bytes,0);
  assert.ok(trDiff(end,start,'monthly').reason);
  assert.ok(trDiff(start,end,'cycle').reason);
  assert.ok(trDiff(start,point({monthly:3},base+2000),'monthly').reason);
  assert.ok(trDiff(start,point({daily:45},base+86400000),'daily').reason);
  assert.ok(trDiff(start,point({monthly:98},base+32*86400000),'monthly').reason);
  assert.ok(trDiff(start,point({monthlyRx:43,monthlyTx:12},base+3000),'monthly').reason);
  assert.ok(trDiff(point({monthlyRx:20,monthlyTx:37}),point({monthlyRx:18,monthlyTx:45},base+5000),'monthly').reason);
});

test('账期确切且相同才比较', () => {
  const attrs={cycle:12, cycleStart:'2026/07/01',cycleEnd:'2026-07-31'};
  const a = point(attrs);
  assert.equal(trDiff(a,point({...attrs,cycle:22},base+7000),'cycle').bytes,10);
  assert.ok(trDiff(a,point({...attrs,cycleEnd:'2026-08-01'},base+10000),'cycle').reason);
  assert.ok(trDiff(a,point({...attrs,cycleEnd:'2026-02-30'},base+10000),'cycle').reason);
  const stale = {cycle:15,cycleStart:'2026-06-01',cycleEnd:'2026-06-30'};
  assert.match(trDiff(point(stale),point(stale,base+5000),'cycle').reason,/不在该账期/);
  assert.equal(point({cycleStart:'private',cycleEnd:'2026-08-01'}).cycleId,'');
});

test('网速曲线最多 60 点，不跨越缺测点，不把空数据当作零', () => {
  const h = Array.from({length:70},(_,i)=>({rx:i,time:i,tx:0}));
  const series = trSeries(h);
  assert.equal(series.count,60);
  assert.equal(series.start,10);
  assert.equal(series.top,69);
  assert.ok(series.ready);
  assert.equal(trSeries([{rx:0},{rx:null},{rx:1}]).ready,false);
  assert.equal(trSeries([{rx:0},{rx:0}]).ready,true);
  assert.equal(trSeries([]).ready,false);
  assert.doesNotMatch(trSeries([{rx:Infinity},{tx:-1}]).rx.stroke,/Infinity|NaN/);
});

test('兼容旧导出九列表格、双引号、逗号、换行与文件头，忽略汇总', () => {
  const data = trParseReport(sample);
  assert.equal(data.length,3);
  assert.equal(trRank(data,false).total,128);
  assert.equal(trRank(data,true).total,1019);
  assert.deepEqual(trRank(data,false).records.map(r=>r.item.id),[1,3,2]);
  assert.deepEqual(trRank(data,true).records.map(r=>r.item.id),[2,3,1]);
  assert.equal(trParseReport(header+'\n'+rows[2]).length,1);
  assert.doesNotMatch(JSON.stringify(data),/A, B|192\.0|attack|用户3|00:00/);
});

test('拒绝异常文件、格式错误、负值、不安全整数和伪合计', () => {
  for (const bad of ['','{:}','\0','错误表头\n'+rows[0],header,header+'\n"a',header+'\n"a"x',
    header+'\n1,2',header+'\n,,,1,2,4,0,0,0',header+'\n,,,1,-1,0,0,0,0',
    header+'\n,,,1e3,0,1000,0,0,0',header+'\n,,,9007199254740992,0,9007199254740992,0,0,0',
    '中'.repeat(700000), header+'\n'+'x'.repeat(8300),header+'\n'+Array(1001).fill(rows[0]).join('\n')
  ]) assert.throws(()=>trParseReport(bad));
});

test('合并保留两种总量并支持独立撤销；旧设备身份与备注不能进入导出', () => {
  const original = trParseReport(sample);
  original[0].note = '=cmd';
  original[1].note = '+private';
  const selected = new Set([1,2]);
  const combined = trCombine(original,selected);
  assert.equal(combined.length,2);
  assert.equal(original.length,3);
  assert.deepEqual(combined[0].ids,[1,2]);
  assert.equal(combined[0].note,'');
  assert.equal(trRank(combined,false).total,128);
  assert.equal(trRank(combined,true).total,1019);
  const csv = trAnonymousCsv(original);
  assert.doesNotMatch(csv,/attack|private|cmd|192\.0|00:00|用户3|[=+@]/);
  assert.match(csv,/组1,1,101,20,121,1,1,2/);
  assert.equal(csv.trim().split('\n').length,4);
  assert.throws(()=>trCombine(original,new Set([2])));
});

test('记录导出只包含累计计数与本地时间，不输出额外字段和标识', () => {
  const a = point({monthly:20,daily:2,cycle:15,mac:'private',hostname:'private'});
  const b = point({monthly:28,daily:4,cycle:18},base+5000);
  const csv = trLogCsv([a,b],[trDiff(a,b,'monthly')]);
  assert.doesNotMatch(csv,/private|mac|hostname/);
  assert.match(csv,/本月,8\r\n/);
  assert.equal(csv.trim().split('\n').length,4);
});

// 轻量事件桩只模拟自有模板。文件均为内存构造，未使用任何宿主或本机文件。
function fakeUI(t) {
  class Node {
    dataset = {};
    attributes = {};
    handlers = {};
    classList = { toggle() {} };
    style = {};
    value = '';
    addEventListener(name, cb) { this.handlers[name] = cb; }
    setAttribute(name, value) { this.attributes[name] = value; }
    fire(name = 'click') { return this.handlers[name](); }
    append() {}
    createTHead() { return new Node(); }
    createTBody() { return new Node(); }
    insertRow() { return new Node(); }
    insertCell() { return new Node(); }
    replaceChildren() {}
    focus() {}
    closest() { return null; }
  }
  const before = globalThis.document;
  globalThis.document = {
    hidden: false, createElement: () => new Node(), createDocumentFragment: () => new Node(), createTextNode: () => new Node()
  };
  t.after(() => {
    if (before === undefined) delete globalThis.document;
    else globalThis.document = before;
  });
  const n = {}, views = {}, screens = {}, alerts = [], prompts = [];
  const root = new Node();
  Object.defineProperty(root, 'innerHTML', { set(markup) {
    for (const [,kind,key] of markup.matchAll(/data-tr(-view|-screen)?="(\w+)"/g)) {
      const el = new Node();
      if (!kind) { el.dataset.tr = key; n[key] = el; }
      else if (kind === '-view') { el.dataset.trView = key; views[key] = el; }
      else { el.dataset.trScreen = key; screens[key] = el; }
    }
  } });
  root.querySelectorAll = selector => Object.values(selector === '[data-tr]' ? n : selector === '[data-tr-view]' ? views : screens);
  const kit = {
    prefs: () => ({budget:0}), confirm: title => { prompts.push(title); return Promise.resolve(true); },
    toast: (msg,kind) => alerts.push([msg,kind]), download: () => false
  };
  const mod = mountTraffic(root,kit);
  t.after(() => mod.destroy());
  views.report.fire();
  function choose(text) {
    n.file.files = [{name:'mock.csv', size:64, text}];
    return n.file.fire('change');
  }
  function restore(text, name='sample.json', size=100) {
    n.jsonFile.files = [{name, size, text}];
    return n.jsonFile.fire('change');
  }
  return { n,views,mod,choose,restore,prompts,alerts,kit };
}

test('收起保留未提交的原文，重新展开可读，跨分区默认再次收起', async t => {
  const {n,views,mod} = fakeUI(t);
  await n.pasteToggle.fire();
  n.paste.value = '私密草稿';
  mod.conceal();
  assert.equal(n.paster.hidden,true);
  assert.equal(n.draftHint.hidden,false);
  assert.equal(n.pasteToggle.attributes['aria-expanded'],'false');
  await n.pasteToggle.fire();
  assert.equal(n.paste.value,'私密草稿');
  views.history.fire();
  views.report.fire();
  assert.equal(n.paster.hidden,true);
  assert.equal(n.paste.value,'私密草稿');
  mod.destroy();
  assert.equal(n.paste.value,'');
});

test('切走、销毁或隐藏期间的异步文件读取不得反馈、替换或弹出确认', async t => {
  const {n,mod,choose,prompts} = fakeUI(t);
  await choose(async () => sample);
  assert.match(n.rankCount.textContent,/3 组/);
  for (const stop of [mod.conceal, mod.destroy]) {
    let resolve;
    const pending = choose(() => new Promise(r => { resolve = r; }));
    stop();
    const msg = n.importMsg.textContent;
    resolve(header+'\n'+rows[0]);
    await pending;
    assert.equal(n.importMsg.textContent,msg);
    assert.match(n.rankCount.textContent,/3 组/);
    assert.equal(prompts.length,0);
  }
});

test('切走使延迟的确认失效，下载失败只提示失败', async t => {
  const {n,mod,choose,kit,alerts} = fakeUI(t);
  await choose(async () => sample);
  await n.exportRank.fire();
  assert.equal(alerts.length,1);
  assert.equal(alerts[0][1],'warn');
  let resolve;
  kit.confirm = () => new Promise(r=>{ resolve = r; });
  const pending = choose(async () => header+'\n'+rows[0]);
  await Promise.resolve();
  mod.conceal();
  resolve(true);
  await pending;
  assert.match(n.rankCount.textContent,/3 组/);
});

const epoch = new Date(2020,5,12,10,20,0).valueOf();
function exampleArchive() {
  const first = point({ monthlyRx:1, monthlyTx:3, daily:0, cycle:1, cycleStart:'2020-06-01',cycleEnd:'2020-06-30' },epoch);
  const last = point({ monthlyRx:150, monthlyTx:50, daily:6, cycle:7, cycleStart:'2020-06-01',cycleEnd:'2020-06-30' },epoch+2000);
  const segment = trDiff(first,last,'monthly');
  return {first,last,segment,backup:trArchiveJson([first,last],[segment])};
}

test('本地档案严格按白名单导出，不含旧表、身份、偏好、速率或额外信息',()=>{
  const {first,last,segment,backup} = exampleArchive();
  const local = {mac:'private', device:'user', name:'untrusted', note:'private', host:'S', clients:3, rx:99, tx:2, password:'x'};
  assert.equal(trArchiveJson([{...first,...local},last],[{...segment,...local}]),backup);
  const restored = trRestoreArchive('\uFEFF'+backup);
  assert.equal(restored.points[1].monthly,200);
  assert.equal(restored.points[0].daily,0);
  assert.equal(restored.archived[0].bytes,196);
  assert.equal(trArchiveJson(restored.points,restored.archived),backup);
  assert.deepEqual(trRestoreArchive(trArchiveJson([],[segment])).archived,[segment]);
  assert.equal(trRestoreArchive(trArchiveJson([first],[])).points.length,1);
  assert.throws(()=>trRestoreArchive(sample));
  assert.throws(()=>trParseReport(backup));
});

test('档案拒绝无效版本、未知字段、重复键、超限、非安全整数字节、未来时间和伪造差值',()=>{
  const {backup,first,segment} = exampleArchive();
  const bad=[
    v=>{v.version=2},v=>{v.version='1'},v=>{v.type='other'},v=>{v.extra='x'},
    v=>{v.points[0].hostname='private'},v=>{v.archived[0].mac='private'},
    v=>{v.points[0].origin='月上下行'},v=>{v.points[0].monthly=10},
    v=>{v.points[0].daily='0'},v=>{v.points[1].monthlyRx=null},v=>{v.points[0].cycleRange='2020-02-31 ~ 2020-04-31'},
    v=>{v.points[0].cycleRange='2020-06-30 ~ 2020-06-01'},v=>{v.points[1].cycleRange=false},
    v=>{v.points[1].time=epoch},v=>{v.points[1].time=Date.now()+999999},v=>{v.points[1].time=-10},
    v=>{v.archived.push(v.archived[0])},v=>{v.archived[0].from=epoch+9000},v=>{v.archived[0].field='bad'},
    v=>{v.archived[0].bytes=200},v=>{v.archived[0].bytes=1.3},v=>{v.archived[0].bytes=Number.MAX_SAFE_INTEGER+1},
    v=>{v.points[1].daily=-2},v=>{v.points[0].daily=1.2},v=>{v.points=[];v.archived=[]},
    v=>{v.points=Array(121).fill(first)},v=>{v.archived=Array(121).fill(segment)}
  ];
  for (const change of bad) {
    const v=JSON.parse(backup);
    change(v);
    assert.throws(()=>trRestoreArchive(JSON.stringify(v)),String(change));
  }
  for(const text of ['[]','null','{}','{',' ',backup.replace('{','{"version":9,'),backup.replace('{','{"__proto__":{"evil":true},'),
    backup+' '.repeat(131072),backup.replace('"daily": 0','"daily": 1e999'),backup.replace('"daily": 0','"daily": 1e-999'),
    backup.replace('"version": 1','"version": 1.00000000000000001')]) assert.throws(()=>trRestoreArchive(text));
  assert.equal(({}).evil,undefined);
});

test('区间可以重叠，筛选仅过滤排序，不相加，不改变原序',()=>{
  const records=[
    {field:'monthly',from:epoch,to:epoch+2000,bytes:100},
    {field:'daily',from:epoch,to:epoch+2500,bytes:160},
    {field:'monthly',from:epoch+1000,to:epoch+3000,bytes:90}
  ];
  const {archived}=trRestoreArchive(trArchiveJson([],records));
  assert.deepEqual(trVisibleArchives(archived,'all').map(r=>r.bytes),[90,160,100]);
  assert.deepEqual(trVisibleArchives(archived,'monthly').map(r=>r.bytes),[90,100]);
  assert.deepEqual(archived,records);
});

test('整机档案按快照日期和区间结束日筛选，口径筛选仅作用于区间，不改变原备份',()=>{
  const {first,last,segment,backup} = exampleArchive();
  const tomorrow = new Date(2020,5,13,1).valueOf();
  const points = [first,last,{...last,time:tomorrow}];
  const archived = [segment,{field:'monthly',from:last.time,to:tomorrow,bytes:0}];
  const selected = trHistorySlice(points,archived,'all','2020-06-13','2020-06-13');
  assert.equal(selected.points.length,1);
  assert.equal(selected.archived.length,1);
  assert.equal(selected.archived[0].from,last.time);
  assert.equal(trHistorySlice(points,archived,'daily').points.length,3);
  assert.equal(trHistorySlice(points,archived,'daily').archived.length,0);
  assert.throws(()=>trHistorySlice(points,archived,'all','2020-06-14','2020-06-13'));
  assert.throws(()=>trHistorySlice(points,archived,'all','2020-02-31'));
  assert.equal(trArchiveJson(points.slice(0,2),archived.slice(0,1)),backup);
});

test('确认恢复才覆盖整机记录；坏档案、取消与下载失败均不丢失历史',async t=>{
  const {views,n,kit,restore} = fakeUI(t);
  const {backup,first} = exampleArchive();
  views.history.fire();
  assert.equal(n.exportJson.disabled,true);
  let seen;
  kit.confirm = async (_,body)=>{seen=body;return true};
  await restore(async()=>backup);
  assert.match(seen,/2 条快照、1 个区间/);
  assert.match(seen,/2020-06-12/);
  assert.match(n.pointsTitle.textContent,/2/);
  assert.match(n.archivesTitle.textContent,/1/);
  assert.equal(n.exportJson.disabled,false);
  await n.exportJson.fire();
  assert.match(n.jsonMsg.textContent,/未能发起/);
  const saved=[];
  kit.download = (...args)=>{saved.push(args);return true};
  await n.exportJson.fire();
  assert.equal(saved.length,1);
  assert.equal(saved[0][1],backup);
  assert.match(saved[0][2],/application\/json/);
  kit.confirm = async (_,body)=>{seen=body;return false};
  await restore(async()=>trArchiveJson([first],[]));
  assert.match(seen,/覆盖本页 2 条快照和 1 个区间/);
  assert.match(n.jsonMsg.textContent,/已取消/);
  await restore(async()=>'{');
  assert.match(n.jsonMsg.textContent,/记录未变/);
  for (const [name,size] of [['report.csv',2],['a.json',131073]]) {
    let read = false;
    await restore(async()=>{read=true;return backup},name,size);
    assert.equal(read,false);
  }
  assert.match(n.pointsTitle.textContent,/2/);
  assert.match(n.archivesTitle.textContent,/1/);
});

test('异步恢复切走、确认时收起、销毁时读取晚到不应用',async t=>{
  const {views,n,mod,restore,kit,prompts} = fakeUI(t);
  const {backup} = exampleArchive();
  views.history.fire();
  let next;
  const task=restore(()=>new Promise(r=>{next=r}));
  views.report.fire();
  next(backup);
  await task;
  assert.equal(prompts.length,0);
  views.history.fire();
  kit.confirm=()=>new Promise(r=>{next=r});
  const task2=restore(async()=>backup);
  await Promise.resolve();
  mod.conceal();
  next(true);
  await task2;
  assert.match(n.pointsTitle.textContent,/0/);
  const task3=restore(()=>new Promise(r=>{next=r}));
  mod.destroy();
  next(backup);
  await task3;
  assert.match(n.pointsTitle.textContent,/0/);
});
