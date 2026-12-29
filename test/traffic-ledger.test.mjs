import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeTraffic, fakeTrafficPrefs } from '../src/traffic-demo.mjs';
import {
  calendarDays, normalDay, localDay, datePreset, parseStations, parseUsage, parseLegacy, engineBreakdown,
  rankFrame, rankDays, filterSnapshots, dayTrend, compareGroup, emptyEdits, editGroups, stationCsv,
  daysCsv, groupsCsv, HOST_SOURCES, LEGACY_LIMIT, LedgerError, sampledMetric, orderGroups,
  clockPlan, clockStep, nextClock, snapshotTrend, snapshotCsv, rollupSnapshots, rollupCsv,
  parseCompanion, applyAliases, suggestGroups, trafficPreferences
} from '../src/traffic-ledger.mjs';

const A = '02:1A:23:34:45:56', B = '02:00:00:00:00:02', C = '02:00:00:00:00:03';
const now = new Date(2026, 7, 31, 12).valueOf();
const sample = { up: 10, down: 20 };
const dayKey = '2026-8-1';
const summary = { sysDeltaBytes: 234, devDeltaBytes: 100, ctLocalDeltaTxBytes: 12, ctLocalDeltaRxBytes: 30 };
const engine = {
  ts: now / 1000, summary, devices: {
    [A]: { txBytes: 100, rxBytes: 200, txRateBps: '12.5', rxRateBps: 0, wUp: '1', wDn: 3, cntTcp: 5, online: true, ip6s: ['2001:db8::1'] },
    [B]: { txBytes: 2, rxBytes: 5, online: 0 },
    [C]: { txBytes: 9, rxBytes: 12, wUp: 10, wDn: 2 }
  }
};
const parse = (o, ...args) => parseLegacy(JSON.stringify(o), ...args);
const reject = value => assert.throws(() => typeof value === 'string' ? parseLegacy(value) : parse(value), LedgerError);

test('按本地自然日计算，不把纯日期解释成带时区的时间戳', () => {
  assert.equal(localDay(new Date(2025, 0, 2, 0, 5)), '2025-01-02');
  assert.equal(normalDay('2024-2-29'), '2024-02-29');
  assert.deepEqual(calendarDays('2024-02-28', '2024-03-01'), ['2024-02-28','2024-02-29','2024-03-01']);
  assert.deepEqual(calendarDays('2026-03-07', '2026-03-09'), ['2026-03-07','2026-03-08','2026-03-09']);
  assert.deepEqual(datePreset('week', '2025-01-01'), { start:'2024-12-30', end:'2025-01-01' });
  assert.deepEqual(datePreset('previous', '2024-03-09'), { start:'2024-02-01', end:'2024-02-29' });
  assert.deepEqual(datePreset('7', '2026-01-02'), { start:'2025-12-27', end:'2026-01-02' });
  assert.equal(calendarDays('2026-01-01', '2026-03-31').length, 90);
  assert.throws(() => calendarDays('2026-01-01', '2026-04-01'));
  assert.throws(() => calendarDays('2026-03-01', '2026-02-01'));
  for (const bad of ['2023-2-29','2026-00-02','2026-13-01','1','<x>','2024-05-31Z',null,0]) assert.throws(() => normalDay(bad));
});

test('日月定时快照按浏览器时区计算，闰年、短月、同刻去重和跳过未观测日期', () => {
  const start = new Date(2024,1,29,21,0).valueOf();
  const target = new Date(2024,1,29,23,55).valueOf();
  const plan = clockPlan(start,'both','23:55','23:55',31);
  assert.deepEqual(plan.map(p => p.next),[target,target]);
  assert.equal(clockStep(plan,target-1).due,0);
  const hit = clockStep(plan,target+5000);
  assert.equal(hit.due,2);
  assert.equal(hit.next[0].next,new Date(2024,2,1,23,55).valueOf());
  assert.equal(hit.next[1].next,new Date(2024,2,31,23,55).valueOf());
  assert.equal(clockStep(hit.next,target+6000).due,0);
  const skipped = clockStep(plan,new Date(2024,2,2,12).valueOf());
  assert.equal(skipped.due,0);
  assert.equal(skipped.missed,2);
  assert.equal(clockStep(plan,new Date(2024,2,2,23,58).valueOf()).due,1);
  assert.equal(nextClock(new Date(2026,11,31,23,59).valueOf(),'00:00',1),new Date(2027,0,1).valueOf());
  assert.equal(nextClock(new Date(2025,1,28,12).valueOf(),'22:35',31),new Date(2025,1,28,22,35).valueOf());
  for (const clock of ['-1:20','00:60','24:00','12:3','not-a-date']) assert.throws(()=>nextClock(start,clock));
  for (const day of [0,32,NaN,-1,1.3]) assert.throws(()=>clockPlan(start,'monthly','23:55','20:00',day));
});

test('整机日账保留未知和零的差异，按已报告天数算日均', () => {
  const result = parseUsage([{ date:'2025-01-03', usage:'10' }, { date:'2025-01-01', usage:'0' }], '2025-01-01', '2025-01-03');
  assert.equal(result.count, 2);
  assert.equal(result.average, 5);
  assert.equal(result.sum, 10);
  assert.equal(result.peak.date, '2025-01-03');
  assert.deepEqual(result.days.map(x => x.usage), [0,null,10]);
  assert.match(daysCsv(result.days), /2025-01-02,,缺失/);
  assert.equal(parseUsage([], '2026-1-1','2026-1-1').sum, null);
  for (const arr of [
    [{ date:'2026-01-03',usage:1 }], [{ date:'2026-01-02',usage:-1 }], [{ date:'2026-01-01',usage:null }],
    [{ date:'2026-01-02',usage:1 },{ date:'2026-1-2',usage:'2' }],
    [{ date:'2026-01-02',usage:Number.MAX_SAFE_INTEGER },{ date:'2026-01-01',usage:'1' }]
  ]) assert.throws(() => parseUsage(arr, '2026-01-01', '2026-01-02'));
});

test('接入清单按有效地址去重，备注表不充当在线设备，未知地址独立保留', () => {
  const first = parseStations({
    station_list: [{mac_addr:A,hostname:'host'}, {mac_addr:B}, {hostname:'unknown'}, {hostname:'unknown'}],
    lan_station_list: [{mac_addr:A.toLowerCase().replaceAll(':','-'),ip_addr:'192.0.2.7'}],
    devices:[{mac:A,hostname:'edited'},{mac:C,hostname:'unrelated'}]
  });
  assert.equal(first.count,4);
  assert.equal(first.unidentified,2);
  assert.equal(first.rows[0].name,'edited');
  assert.deepEqual(first.rows[0].links,['wifi','lan']);
  first.rows[0].note = 'private';
  const second = parseStations({ station_list:[{mac_addr:A},{mac_addr:C}], lan_station_list:[] },first);
  assert.equal(second.count,2);
  assert.equal(second.added,1);
  assert.equal(second.left,1);
  assert.equal(second.rows[0].note,'private');
  assert.deepEqual(second.rows.map(r => r.change),['kept','new','left']);
  const partial = parseStations({station_list:[]}, second);
  assert.equal(partial.left,0);
  assert.equal(partial.compared,false);
  assert.doesNotMatch(stationCsv(first.rows), /edited|host|192\.0|private|02:1A/);
  for (const bad of [{},{station_list:[{}]},{station_list:[null]},{station_list:'hello'},{lan_station_list:Array(1001).fill({mac_addr:A})}])
    assert.throws(() => parseStations(bad));
});

test('演示的每种报表均可离线解析，类型不匹配时拒绝', () => {
  for (const kind of HOST_SOURCES) {
    const { text, mtime } = fakeTraffic(kind);
    const result = parseLegacy(text, kind, mtime);
    assert.equal(result.identities,6);
    assert.equal(result.kind,kind);
    assert.equal(result.changed,mtime);
    assert.throws(() => parseLegacy(text,'wrong',mtime), LedgerError);
  }
  assert.throws(() => fakeTraffic('invalid'));
});

test('按来源分离引擎窗口、累计和速率。部分窗口或缺失在线状态不会混入累计', () => {
  const book = parse(engine,'engine',now,now);
  assert.equal(book.frames.length,2);
  assert.equal(book.frames[0].total,16);
  assert.equal(book.frames[1].total,328);
  assert.equal(book.frames[0].rows[0].speedDown,0);
  assert.equal(book.frames[0].rows[0].speedUp,12.5);
  assert.equal(book.frames[0].rows[0].tcp,5);
  assert.equal(book.frames[0].rows[0].udp,null);
  assert.equal(book.frames[0].rows[0].online,true);
  assert.equal(book.frames[0].rows[1].online,null);
  assert.equal(book.frames[1].rows[1].online,false);
  assert.equal(book.frames[0].rows[0].addresses[0],'2001:db8::1');
  assert.ok(book.warnings.some(x => x.includes('部分设备')));
  assert.equal(book.summary.gap,92);
  assert.equal(book.summary.degraded,false);
  const partial = parse({ devices:{ [A]:{ wUp:1, txBytes:3, rxBytes:4 } } });
  assert.equal(partial.frames.length,1);
  assert.equal(partial.frames[0].category,'累计读数');
  assert.ok(partial.warnings.some(s=>s.includes('单一方向')));
  reject({ devices:{ [A]:{ wUp:1 } } });
  reject({ devices:{ [A]:{ txBytes:3, rxBytes:4, txRateBps:-1 } } });
  assert.throws(() => rankDays(book,'2026-08-01','2026-08-07'));
});

test('引擎摘要不填补缺项，时间过期、时钟偏差、降级和负差额有提示', () => {
  assert.equal(engineBreakdown({summary:{ sysDeltaBytes:50, devDeltaBytes:6, ctLocalDeltaTxBytes:7 }}).gap,null);
  assert.equal(engineBreakdown({summary:{ sysDeltaTxBytes:1,sysDeltaRxBytes:4 }}).wan,5);
  const degraded = parse({ ...engine, acct:'0', summary:{...summary, sysDeltaBytes:3} },'engine',now + 400000, now + 150000);
  assert.equal(degraded.summary.gap,-139);
  assert.equal(degraded.summary.degraded,true);
  for (const tag of ['偏差','2 分钟','受限','冲突']) assert.ok(degraded.warnings.some(s => s.includes(tag)));
  assert.throws(() => parse(engine,'engine',1));
  reject({ ...engine, ts:now });
  reject({ ...engine, summary:{sysDeltaTxBytes:1,sysDeltaRxBytes:2,sysDeltaBytes:4} });
});

test('引擎采样排序，合并组只有全部成员具备可比字段才合计，缺项排在最后', () => {
  const frame = parse(engine).frames[1];
  const groups = rankFrame(frame);
  assert.deepEqual(orderGroups(groups,'up').map(x=>x.id),[1,3,2]);
  assert.deepEqual(orderGroups(groups,'tcp').map(x=>x.id),[1,2,3]);
  assert.deepEqual(orderGroups(groups,'id').map(x=>x.id),[1,2,3]);
  const group = rankFrame(frame,editGroups(emptyEdits(),[1,2],'merge'))[0];
  assert.equal(sampledMetric(group,'tcp'),null);
  assert.equal(sampledMetric({members:[{tcp:1},{tcp:3}]},'tcp'),4);
  assert.equal(sampledMetric({members:[{speedUp:1.5},{speedUp:0.2}]},'speedUp'),1.7);
  assert.equal(sampledMetric({members:[{speedUp:5000},{}]},'speedUp'),null);
});

test('逐台日账排除整机特殊项。空白日期、缺设备与零值均可区分', () => {
  const book = parse({
    [dayKey]: { [A]:sample, [B]:{up:20,down:25}, __wan__:{up:60,down:90} },
    '2026-08-03':{ [A]:{up:0,down:0}, __wan__:{up:0,down:0} },
    '2026-08-04':{ [C]:sample }
  });
  const stats = rankDays(book,'2026-08-01','2026-08-04');
  assert.equal(book.identities,3);
  assert.equal(stats.wan.sum,150);
  assert.equal(stats.wan.count,2);
  assert.equal(dayTrend(stats.days).sum,105);
  assert.deepEqual(stats.ranked.map(g=>g.total),[45,30,30]);
  assert.deepEqual(dayTrend(stats.days,1).days.map(d=>d.usage),[30,null,0,null]);
  assert.equal(stats.ranked[1].coverage,2);
  const edited = editGroups(emptyEdits(),[1,2],'merge');
  const merged = rankDays(book,'2026-08-01','2026-08-03',edited);
  assert.equal(merged.ranked[0].members.length,2);
  assert.equal(dayTrend(merged.days,1).sum,75);
  assert.equal(merged.ranked[0].coverage,2);
  assert.equal(merged.wan.sum,150);
  const excluded = editGroups(edited,[1],'exclude');
  const visible = rankDays(book,'2026-08-01','2026-08-04',excluded);
  assert.equal(visible.ranked.length,1);
  assert.equal(dayTrend(visible.days).sum,30);
  assert.equal(visible.wan.sum,150);
});

test('历史归档按来源、日期、类型和重计标志筛选。只比较成员相同的组', () => {
  const item = {time:now,fromDay:'2026-8-1',toDay:'2026-8-3',by:'私人姓名',reset:false,devices:{[A]:sample,[B]:sample}};
  const book = parse([item,{...item,time:now - 86400000,by:'另一来源',full:true,devices:{[A]:{up:1,down:2}}}]);
  assert.equal(book.kind,'snapshots');
  assert.equal(filterSnapshots(book,{category:'完整归档'}).length,1);
  assert.equal(filterSnapshots(book,{author:'1',reset:'false'}).length,1);
  assert.equal(filterSnapshots(book,{start:'2026-08-31'}).length,1);
  assert.equal(filterSnapshots(book,{end:'2026-08-29'}).length,0);
  assert.throws(() => filterSnapshots(book,{start:'2026-08-30',end:'2026-07-30'}));
  assert.equal(compareGroup(rankFrame(book.frames[0])[0],rankFrame(book.frames[1])[0]),27);
  const grouped = editGroups(emptyEdits(),[1,2],'merge');
  assert.equal(compareGroup(rankFrame(book.frames[0],grouped)[0],rankFrame(book.frames[1],grouped)[0]),null);
  reject([{...item,fromDay:'2026-08-09'}]);
  reject([{...item,time:now/1000}]);
});

test('逐份归档趋势只按次列示，筛选保留天数、整机和逐台隔离，不输出合计或身份', () => {
  const item = {time:now,label:'8月月报',by:'private',full:true,merged:true,devices:{[A]:sample,[B]:sample}};
  const book = parse([item,{...item, time:now-86400000,label:'8/30 日报',sysDelta:{total:123},devices:{[A]:{up:1,down:2}}}]);
  assert.equal(book.frames[0].category,'月报');
  assert.equal(book.frames[0].merged,true);
  assert.equal(filterSnapshots(book,{age:'older',keepDays:1})[0].category,'日报');
  assert.equal(filterSnapshots(book,{age:'recent',keepDays:1}).length,1);
  assert.throws(()=>filterSnapshots(book,{age:'older',keepDays:0}));
  assert.throws(()=>filterSnapshots(book,{age:'recent',keepDays:3651}));
  const trend = snapshotTrend(book.frames);
  assert.deepEqual(trend.days.map(d=>d.usage),[3,60]);
  assert.equal(trend.sum,undefined);
  const joined = editGroups(emptyEdits(),[1,2],'merge');
  assert.deepEqual(snapshotTrend(book.frames,joined,'1').days.map(d=>d.usage),[3,60]);
  assert.deepEqual(snapshotTrend(book.frames,emptyEdits(),'2').days.map(d=>d.usage),[null,30]);
  assert.deepEqual(snapshotTrend(book.frames,joined,'wan').days.map(d=>d.usage),[123,null]);
  assert.doesNotMatch(snapshotCsv(trend.days),/private|8月|02:1A/);
});

test('只有手选、已重计、未回添且明确不重叠的区间才可累计，不加入活动窗口', () => {
  const first = { time:now, reset:true, fromDay:'2026-8-1',toDay:'2026-8-2',devices:{[A]:sample,[B]:sample} };
  const second = { ...first,fromDay:'2026-8-4',toDay:'2026-8-5',devices:{[A]:{up:1,down:2}} };
  const report = rollupSnapshots(parse([first,second]).frames);
  assert.equal(report.total,63);
  assert.equal(report.gaps,1);
  assert.equal(report.groups[0].coverage,2);
  assert.equal(report.groups[1].coverage,1);
  assert.doesNotMatch(rollupCsv(report),/02:1A|02:00/);
  assert.throws(()=>rollupSnapshots(parse([first]).frames));
  for (const bad of [
    {reset:false},{reset:null},{full:true},{merged:true},{merged:'unknown'},{fromDay:'2026-08-02'},
    {fromDay:undefined,toDay:undefined},{label:'8月月报'},{label:'8/1 日报'},{toDay:'2026-09-01'}
  ]) assert.throws(()=>rollupSnapshots(parse([first,{...second,...bad}]).frames));
});

test('同名与归并映射只生成预览。独立确认后才计算，循环、无匹配和键重复均拒绝', () => {
  const book = parse(engine);
  const names = parseCompanion(JSON.stringify({[A]:'模拟终端',[B]:'模拟终端'}),'names',book);
  assert.equal(names.matched,2);
  const groups = suggestGroups(book,emptyEdits(),names.names);
  assert.equal(groups.length,1);
  assert.deepEqual(groups[0].ids,[1,2]);
  assert.doesNotMatch(JSON.stringify(groups),/模拟终端|02:00/);
  const aliases = parseCompanion(JSON.stringify({[A]:B,[B]:C}),'aliases',book);
  const original = emptyEdits();
  const changed = applyAliases(original,aliases.groups);
  assert.equal(rankFrame(book.frames[1],changed).length,1);
  assert.equal(rankFrame(book.frames[1],original).length,3);
  assert.equal(rankFrame(book.frames[1],changed)[0].total,328);
  for (const raw of [{[A]:A},{[A]:B,[B]:A},{[A]:'unknown'},{[A]:'02:22:33:44:55:66'},{[A]:B,[A.toLowerCase()]:C}])
    assert.throws(()=>parseCompanion(JSON.stringify(raw),'aliases',book));
  assert.throws(()=>parseCompanion(JSON.stringify({[A]:B}),'names',book));
  assert.throws(()=>parseCompanion(JSON.stringify({[A]:'a'.repeat(97)}),'names',book));
  const groupV6 = parse([{time:now,devices:{[A]:{...sample,ip6:'2001:db8::7'},[B]:{...sample,ip6:'2001:db8::7'}}}]);
  assert.equal(suggestGroups(groupV6,emptyEdits()).length,1);
});

test('旧版浏览器偏好只保留合法数字与明确的布尔标记，不返回其他文本', () => {
  const demo = fakeTrafficPrefs();
  const old = trafficPreferences(demo.settings,demo.ipv6);
  assert.equal(old.rows.length,9);
  assert.equal(old.invalid,false);
  assert.match(JSON.stringify(old.rows),/01:15/);
  assert.deepEqual(trafficPreferences(null,null),{rows:[],invalid:false});
  const changes = trafficPreferences(JSON.stringify({
    clientName:'private',name:'do-not-show',password:'private',errors:['private'],refreshSeconds:2.1,
    logRetentionDays:95,snapshotRetentionDays:0,dailyEnabled:'true',dailyHour:27,dailyMinute:52,monthlyDay:31,monthlyHour:18
  }),JSON.stringify({enabled:true,clientId:'private'}));
  assert.equal(changes.invalid,true);
  assert.equal(changes.rows.length,2);
  assert.doesNotMatch(JSON.stringify(changes),/private|do-not-show|2\.1|95/);
  assert.equal(trafficPreferences('bad','{"enabled":true}').rows.length,1);
});

test('旧统计窗口标志防止重复累计，补账另列。重复合并扁平化并可按旧状态回退', () => {
  const entry = {totalUp:1,totalDown:2,curUp:3,curDown:4,speedUp:100,firstSeen:now,lastSeen:now};
  const book = parse({[A]:entry,[B]:{...entry,engWinUp:0},[C]:{...entry,engWinDn:4}});
  const frame = book.frames[0];
  assert.equal(frame.total,16);
  const orig = emptyEdits();
  const first = editGroups(orig,[2,3],'merge');
  const second = editGroups(first,[1,2],'merge');
  assert.deepEqual(rankFrame(frame,second).map(x=>x.total),[16]);
  assert.equal(second.links.get(3),1);
  assert.deepEqual(rankFrame(frame,first).map(x=>x.total),[10,6]);
  assert.equal(rankFrame(frame,orig).length,3);
  assert.throws(() => editGroups(second,[3],'exclude'));
  assert.equal(parse({[A]:sample}).kind,'supplement');
  reject({[A]:{...entry,curDown:null}});
});

test('报表导出只保留数字和固定文案，拒绝名称、地址、备注和公式片段', () => {
  const x = parse([{ time:now,label:'=ADD(A1)',by:'@other',devices:{[A]:{...sample,name:'-payload',ip:'192.0.2.1'}} }]);
  const rows = rankFrame(x.frames[0]);
  rows[0].note = '+cmd';
  const out = groupsCsv(rows,'=evil','@unsafe');
  assert.match(out,/设备 01,1,10,20,30/);
  assert.doesNotMatch(out,/evil|unsafe|ADD|cmd|payload|other|192\.0|02:1A/);
  assert.throws(() => groupsCsv(rows,'daily','日账','=1'));
});

test('拒绝重复键、畸形与过宽、过深或数值溢出的 JSON，不污染原型', () => {
  const raw = JSON.stringify({ [A]:sample });
  for (const item of [
    '{}', 'null', '[]', '{}\n{}', 'not-json', raw + ' '.repeat(LEGACY_LIMIT),
    raw.replace('"up":10','"up":4,"up":10'),
    raw.replace('"up":10','"\\u0075p":4,"up":10'),
    raw.replace('10','1e999'), raw.replace('10','-1'),
    raw.replace('10','1.5'), raw.replace('10','9007199254740992'),
    raw.replace('10','1e-2000'), raw.replace('10','3.00000000000000000001'), raw.replace('10','-0.0'),
    raw.replace('{','{"__proto__":{"unsafe":1},'),
    raw.replace('{','{"constructor":{"unsafe":1},'),
    { [dayKey]:{ [A]:sample }, '2026-08-01':{ [A]:sample } },
    { [dayKey]:{ [A]:sample, [A.toLowerCase()]:sample } },
    { [A]:{...sample, total:33} }, { [A]:{up:null,down:1} },
    { [A]:{up:Number.MAX_SAFE_INTEGER,down:1} },
    { [A]:{...sample,unknown:Array(2049).fill(1)} },
    { [A]:{...sample,unknown:'x'.repeat(2050)} },
    { [A]:{...sample,unknown:Array(15).fill(1).reduce(z=>[z],1)} }
  ]) reject(item);
  assert.equal(({}).unsafe,undefined);
  assert.equal(parseLegacy('\uFEFF' + raw).frames[0].total,30);
  assert.equal(parseLegacy(raw.replace('10','1.0e1')).frames[0].total,30);
});
