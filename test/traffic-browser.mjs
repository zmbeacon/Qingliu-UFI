// Independent offline browser acceptance for the new traffic module only.
// Every bridge is a synthetic in-memory function. No device scripts or shell bridges are imported.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');
const dir = fileURLToPath(new URL('../', import.meta.url));
const executablePath = process.env.CHROME_PATH || undefined;
const style = ['main.css','traffic.css'].map(f => readFileSync(dir + 'src/' + f, 'utf8')).join('\n');
const source = `
import {mountTraffic} from './src/traffic.mjs';
import {fakeTraffic,fakeTrafficPrefs} from './src/traffic-demo.mjs';
import {calendarDays} from './src/traffic-ledger.mjs';
const shadow = document.querySelector('#fixture').attachShadow({mode:'open'});
const style = document.createElement('style');
style.textContent = window.mockStyle;
const panel = document.createElement('div');
panel.className = 'ql';
panel.dataset.mode = 'easy';
panel.style.padding = '16px';
const root = document.createElement('div');
panel.append(root);
shadow.append(style, panel);
const T = window.T = {
  auth:true, allow:true, delay:'', downloads:[], prompts:[], calls:[], alerts:[], prefs:{budget:0}, panel, root, cancelled:0,
  clock:Date.now()-1000000, roster:0, good:true, fail:false, fakeTraffic,
  roll(delta = 5000, monthly = 1024) {
    T.clock += delta;
    T.mod.update({status:T.auth ? 'ok' : 'locked', now:T.clock, history:[], data:{monthly, daily:monthly, clients:2, tx:3, rx:100}});
  },
  mode(value) {
    T.mod.conceal('mode');
    panel.dataset.mode = value;
    T.mod.mode(value === 'pro');
  }
};
async function wait(type) {
  if (T.delay === type) await new Promise(resolve => { T.resume = () => { T.delay = ''; T.resume = null; resolve(); }; });
}
const station = i => ({mac_addr:'02:00:00:00:00:' + String(i).padStart(2,'0'), ip_addr:'192.0.2.' + i, hostname:'Personal-' + i});
T.copies = []; T.clipReady = false; T.prefReads = []; T.prefWrites = [];
Object.defineProperty(navigator,'clipboard',{configurable:true, value:{
  async writeText(text) { if (!T.clipReady) throw Error('denied'); T.copies.push(text); },
  async readText() { throw Error('No read is permitted'); }
}});
Object.defineProperty(window,'localStorage',{configurable:true,value:{
  getItem(key) {
    T.prefReads.push(key);
    if (key === 'kano_traffic_settings') return JSON.stringify({dailyHour:9,dailyMinute:22,clientName:'private-name'});
    if (key === 'kano_traffic_ipv6_settings') return '{"enabled":true}';
    throw Error('Unexpected key');
  },
  setItem(k){T.prefWrites.push(k);}
}});
const kit = T.kit = {
  trafficPrefsDemo:fakeTrafficPrefs(),
  simulation:true, isLoggedIn:() => T.auth && !T.panel.hidden, cancel:()=>T.cancelled++, prefs:() => T.prefs, save:v => { Object.assign(T.prefs,v); },
  toast:(msg,kind) => T.alerts.push([msg,kind]), download:(name,body,mime) => { if (T.good) T.downloads.push({name,body,mime}); return T.good; },
  confirm:async (title,message,label) => { T.prompts.push({title,message,label}); await wait('confirm'); return T.allow; },
  openLogs:() => { T.logs = true; },
  readStations:async () => {
    T.calls.push('stations'); await wait('stations');
    const first = !T.roster++;
    return { station_list:[station(1), station(first ? 2 : 3)], lan_station_list:[station(1)],
      devices:[{mac:station(1).mac_addr, hostname:'Personal-<img src=x onerror=alert(1)>'}] };
  },
  readUsage:async (start,end) => {
    T.calls.push('usage'); await wait('usage');
    return calendarDays(start,end).map((date,i)=>({date,usage:String(i * 1048576)})).slice(1);
  },
  readTrafficFile:async kind => {
    T.calls.push(kind); await wait('legacy');
    if (T.fail) throw Error('unsafe-personal-device-data');
    return fakeTraffic(kind);
  }
};
T.mod = mountTraffic(root,kit);
T.roll();
`;
const js = buildSync({stdin:{contents:source,resolveDir:dir},format:'iife',bundle:true,write:false}).outputFiles[0].text;
const browser = await chromium.launch({executablePath,headless:true,args:[
  '--disable-background-networking','--disable-component-update','--disable-sync','--disable-extensions',
  '--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND'
]});
const violations = [], errors = [];
let count = 0;
function pass(message) { count++; console.log('PASS', message); }
try {
  const context = await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:1080,height:1050},acceptDownloads:false});
  await context.route('**/*', r => { violations.push('network'); return r.abort(); });
  const p = await context.newPage();
  p.setDefaultTimeout(4000);
  p.on('pageerror', err => { errors.push(err.message); console.error('browser error',err.message); });
  p.on('websocket', () => violations.push('websocket'));
  await p.setContent(`<!doctype html><html lang="zh"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'">
    <body style="margin:0"><div id="fixture"></div></body></html>`);
  await p.evaluate(css => { window.mockStyle = css; }, style);
  await p.addScriptTag({content:js});
  const old = key => p.locator('[data-tr="'+key+'"]');
  const q = key => p.locator('[data-trx="'+key+'"]');
  const go = key => p.locator('[data-tr-view="'+key+'"]:visible').click();
  const text = el => el.textContent();
  const calls = () => p.evaluate(() => window.T.calls);
  const click = key => q(key).click();
  const set = (key, value) => p.evaluate(([k,v]) => { window.T[k] = v; },[key,value]);
  const upload = (name, data) => q('legacyFile').setInputFiles({ name, mimeType:'application/json', buffer:Buffer.from(data) });
  const read = async kind => { await q('legacyKind').selectOption(kind); await click('legacyRead'); };
  const idle = () => p.waitForFunction(() => !window.T.root.querySelector('[data-trx=legacyChoose]').disabled);
  const rows = () => q('legacyRows').locator('input[type=checkbox]');
  const changeMode = mode => p.evaluate(value => window.T.mode(value), mode);
  assert.deepEqual(await calls(),[]);
  await go('legacy');
  await go('stations');
  await go('usage');
  await go('history');
  assert.deepEqual(await calls(),[]);
  pass('默认打开和切换均不主动读取');

  await old('autoInterval').selectOption('1');
  await old('autoToggle').click();
  assert.match(await text(old('autoStatus')),/已开启/);
  await p.evaluate(() => window.T.roll(59000,4096));
  assert.match(await text(old('archivesTitle')),/0/);
  await go('overview');
  await changeMode('pro');
  await p.evaluate(() => window.T.roll(1000,8192));
  await go('history');
  assert.match(await text(old('archivesTitle')),/1/);
  assert.match(await text(old('pointsTitle')),/2/);
  await p.evaluate(() => window.T.roll(5000,1));
  assert.match(await text(old('autoNotice')),/回落/);
  await p.evaluate(() => window.T.roll(5000,2));
  await old('autoToggle').click();
  await p.evaluate(() => window.T.mod.conceal());
  assert.match(await text(old('autoStatus')),/已关闭/);
  await p.evaluate(() => window.T.roll(60000,5));
  assert.match(await text(old('archivesTitle')),/1/);
  assert.deepEqual(await calls(),[]);
  await changeMode('easy');
  pass('自动归档只用整机采样，保留跨模式记录，计数回落与隐藏均停止');
  const scheduled = await p.evaluate(() => {
    const next = new Date(window.T.clock + 60000);
    return { day:String(next.getDate()), time:[next.getHours(),next.getMinutes()].map(x=>String(x).padStart(2,'0')).join(':') };
  });
  await old('autoMode').selectOption('both');
  await old('dayClock').fill(scheduled.time);
  await old('monthClock').fill(scheduled.time);
  await old('monthDate').fill(scheduled.day);
  await old('autoToggle').click();
  assert.match(await text(old('autoStatus')),/定时快照/);
  const saved = Number((await text(old('pointsTitle'))).match(/\d+/)[0]);
  await p.evaluate(() => window.T.roll(60000,100));
  assert.match(await text(old('autoNotice')),/两个计划共用/);
  assert.equal(Number((await text(old('pointsTitle'))).match(/\d+/)[0]),saved + 1);
  await p.evaluate(() => window.T.roll(60000,150));
  assert.equal(Number((await text(old('pointsTitle'))).match(/\d+/)[0]),saved + 1);
  await old('autoToggle').click();
  await old('autoMode').selectOption('period');
  assert.deepEqual(await calls(),[]);
  pass('每日与每月计划同刻只追加一份真实读数，不发出额外请求');
  await old('historyOptions').locator('summary').click();
  await old('historyPreset').selectOption('7');
  await old('historyExport').click();
  assert.equal(await p.evaluate(()=>window.T.downloads.at(-1).name),'traffic-filtered.csv');
  await old('historyStart').fill('2099-11-24');
  await old('historyStart').blur();
  assert.match(await text(old('historyMessage')),/日期范围无效/);
  assert.ok(await old('historyExport').isDisabled());
  await old('historyReset').click();
  assert.equal(await old('historyStart').inputValue(),'');
  assert.ok(await old('exportJson').isEnabled());
  pass('整机档案可按日期单独导出，坏区间不改原备份');

  await go('stations');
  await set('allow',false);
  await p.evaluate(() => {
    window.T.panel.hidden = true;
    window.T.mod.conceal();
    window.T.panel.hidden = false;
    window.T.roll();
  });
  assert.ok(await q('stationsRead').isEnabled());
  await click('stationsRead');
  assert.deepEqual(await calls(),[]);
  await set('allow',true);
  await click('stationsRead');
  assert.equal(await q('stationsRows').locator('.tr-device').count(),2);
  assert.doesNotMatch(await text(q('stationsRows')),/Personal|192\.0|02:00/);
  await q('stationsRows').locator('input').first().fill('个人备注');
  await click('stationsRead');
  await q('stationsChange').selectOption('all');
  assert.match(await text(q('stationsRows')),/本次新增/);
  assert.match(await text(q('stationsRows')),/本次未见/);
  assert.match(await text(q('stationsRows')),/两次均见/);
  assert.equal(await q('stationsRows').locator('input').first().inputValue(),'个人备注');
  await click('stationsReveal');
  assert.match(await text(q('stationsRows')),/Personal-<img/);
  assert.equal(await q('stationsRows').locator('img').count(),0);
  await q('stationsSearch').fill('Personal-3');
  assert.equal(await q('stationsRows').locator('.tr-device').count(),1);
  await changeMode('pro');
  assert.equal(await q('stationsSearch').inputValue(),'');
  assert.doesNotMatch(await text(q('stationsRows')),/Personal|192\.0|02:00/);
  await click('stationsExport');
  const stationExport = await p.evaluate(() => window.T.downloads.at(-1).body);
  assert.doesNotMatch(stationExport,/Personal|个人备注|192\.0|02:00/);
  await q('stationsLink').selectOption('lan');
  assert.equal(await q('stationsRows').locator('.tr-device').count(),1);
  await click('stationsClear');
  assert.ok(await q('stationsOut').isHidden());
  pass('接入清单去重、变化、备注、显示自动收起、匿名导出和清除');

  await go('usage');
  await q('usagePreset').selectOption('30');
  await click('usageRead');
  assert.match(await text(q('usageCaveat')),/1 天缺少记录/);
  assert.equal(await q('usageChart').locator('.tr2-day').count(),30);
  await q('usageStyle').selectOption('line');
  assert.equal(await q('usageChart').locator('svg path').count(),1);
  await q('usageStyle').selectOption('bar');
  const before = await calls();
  await q('usageStart').fill('2001-01-01');
  await click('usageRead');
  assert.match(await text(q('usageState')),/90 天/);
  assert.deepEqual(await calls(),before);
  await click('usageExport');
  assert.match(await p.evaluate(() => window.T.downloads.at(-1).body),/缺失/);
  await click('usageClear');
  assert.ok(await q('usageOut').isHidden());
  pass('整机日账缺日、上限、趋势、导出和移除');

  await go('legacy');
  await set('allow',false);
  const noRead = await calls();
  await read('engine');
  assert.deepEqual(await calls(),noRead);
  const authorization = await p.evaluate(() => window.T.prompts.at(-1).message);
  assert.match(authorization,/UFI 可能记录完整原始内容，包括名称、MAC、IP 和用量。默认建议使用本地副本/);
  await set('allow',true);
  await set('delay','confirm');
  await read('engine');
  await changeMode('easy');
  await p.evaluate(() => window.T.resume());
  assert.deepEqual(await calls(),noRead);
  await set('delay','legacy');
  const cancellations = await p.evaluate(() => window.T.cancelled);
  await read('engine');
  await go('history');
  assert.ok(await p.evaluate(() => window.T.cancelled) > cancellations);
  await p.evaluate(() => window.T.resume());
  await go('legacy');
  assert.ok(await q('legacyOut').isHidden());
  await read('engine');
  await idle();
  assert.match(await text(q('legacyTitle')),/引擎快照/);
  assert.equal(await rows().count(),6);
  assert.match(await text(q('legacyState')),/UFI 可能记录完整原始内容/);
  assert.doesNotMatch(await text(q('legacyState')),/只留在本页|不上传/);
  assert.doesNotMatch(await text(q('legacyRows')),/示例|192\.0|02:00/);
  await q('companions').locator('summary').click();
  const loadHelper = async body => {
    await q('companionFile').setInputFiles({name:'paired',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(body))});
    await idle();
  };
  await loadHelper({'02:00:00:00:00:01':'private-nickname','02:00:00:00:00:02':'private-nickname'});
  assert.match(await text(q('companionState')),/匹配 2 条/);
  assert.doesNotMatch(await text(q('legacyRows')),/private-nickname/);
  await click('similar');
  assert.match(await text(q('similarState')),/1 组/);
  await click('similarMerge');
  assert.equal(await rows().count(),5);
  await click('legacyUndo');
  assert.equal(await rows().count(),6);
  await q('companionKind').selectOption('aliases');
  await loadHelper({'02:00:00:00:00:02':'02:00:00:00:00:03'});
  assert.equal(await rows().count(),5);
  await click('legacyUndo');
  await loadHelper({'02:00:00:00:00:02':'02:00:00:00:00:03','02:00:00:00:00:03':'02:00:00:00:00:02'});
  assert.match(await text(q('companionState')),/循环/);
  assert.equal(await rows().count(),6);
  await click('legacyReveal');
  assert.match(await text(q('legacyRows')),/示例/);
  assert.match(await text(q('legacyRows')),/private-nickname/);
  await q('legacySearch').fill('192.0.2.10');
  assert.equal(await rows().count(),1);
  await p.evaluate(() => window.T.mod.conceal('dialog'));
  assert.doesNotMatch(await text(q('legacyRows')),/示例|192\.0|02:00/);
  assert.equal(await rows().count(),6);
  assert.equal(await q('legacySearch').inputValue(),'');
  await click('legacyCopy');
  const fallback = q('legacyText').locator('textarea');
  assert.ok(await fallback.isVisible());
  assert.ok(await fallback.evaluate(el => el.readOnly && el.selectionStart === 0 && el.selectionEnd === el.value.length));
  assert.doesNotMatch(await fallback.inputValue(),/private-nickname|示例|192\.0|02:00/);
  await changeMode('pro');
  assert.ok(await q('legacyText').isHidden());
  await set('clipReady',true);
  await click('legacyCopy');
  assert.equal(await p.evaluate(()=>window.T.copies.length),1);
  assert.doesNotMatch(await p.evaluate(()=>window.T.copies[0]),/private-nickname|示例|192\.0|02:00/);
  await click('companionClear');
  await changeMode('easy');
  pass('名称、归并和相似设备线索只经确认生效，匿名复制与无权限文本回退');
  await q('legacyFilter').selectOption('online');
  assert.equal(await rows().count(),4);
  await q('legacyFilter').selectOption('lan');
  assert.equal(await rows().count(),1);
  await q('legacyFilter').selectOption('');
  await q('legacyOrder').selectOption('tcp');
  assert.match(await text(q('legacyRows')),/TCP 连接数 25/);
  await q('legacyOrder').selectOption('speedDown');
  assert.match(await text(q('legacyRows')),/采样下载速率/);
  await q('legacyOrder').selectOption('total');
  const totals = await text(q('legacyTotal'));
  await q('frame').selectOption('2');
  assert.notEqual(await text(q('legacyTotal')),totals);
  await q('frame').selectOption('1');
  assert.equal(await text(q('legacyTotal')),totals);
  await rows().nth(0).check();
  await rows().nth(1).check();
  await click('legacyMerge');
  assert.equal(await rows().count(),5);
  assert.equal(await text(q('legacyTotal')),totals);
  await q('legacyRows').locator('.tr-note').first().fill('hidden-note');
  await click('legacySelect');
  await click('legacyExclude');
  assert.equal(await rows().count(),0);
  await click('legacyUndo');
  assert.equal(await rows().count(),5);
  assert.equal(await q('legacyRows').locator('.tr-note').first().inputValue(),'hidden-note');
  await click('legacyResetEdits');
  assert.equal(await rows().count(),6);
  await click('legacyExport');
  assert.doesNotMatch(await p.evaluate(() => window.T.downloads.at(-1).body),/示例|hidden-note|02:00|192\.0/);
  await set('good',false);
  await click('legacyExport');
  assert.match(await text(q('legacyState')),/未能发起/);
  await set('good',true);
  pass('同包文件授权、切走取消、按窗口筛选、合并、排除、撤销、脱敏和下载失败');

  await set('fail',true);
  await read('daily');
  assert.doesNotMatch(await text(q('legacyState')),/unsafe-personal/);
  assert.match(await text(q('legacyTitle')),/引擎快照/);
  await set('fail',false);
  await read('daily');
  assert.match(await text(q('legacyTitle')),/逐台日账/);
  assert.equal(await q('dailyChart').locator('.tr2-day').count(),7);
  await q('dailyPreset').selectOption('30');
  assert.equal(await q('dailyChart').locator('.tr2-day').count(),30);
  await q('dailyWho').selectOption('wan');
  const wan = await text(q('dailyChart'));
  await q('dailyWho').selectOption('1');
  assert.notEqual(await text(q('dailyChart')),wan);
  await q('dailyStyle').selectOption('line');
  assert.ok(await q('dailyChart').locator('svg path').getAttribute('d'));
  await q('dailyStyle').selectOption('bar');
  await click('dailyExport');
  await q('dailyStart').fill('2000-01-01');
  await click('dailyApply');
  assert.match(await text(q('dailyRange')),/366 天/);
  await q('dailyPreset').selectOption('7');
  await read('snapshots');
  assert.match(await text(q('legacyTitle')),/历史归档/);
  assert.equal(await q('frame').locator('option').count(),8);
  await q('snapWho').selectOption('wan');
  const wanTrend = await text(q('snapChart'));
  await q('snapWho').selectOption('1');
  assert.notEqual(await text(q('snapChart')),wanTrend);
  await q('snapStyle').selectOption('line');
  assert.ok(await q('snapChart').locator('svg path').getAttribute('d'));
  await click('snapExport');
  assert.doesNotMatch(await p.evaluate(() => window.T.downloads.at(-1).body),/示例|manual|auto|02:00|192\.0/);
  await q('snapBrowse').locator(':scope > summary').click();
  await q('snapMonths').locator('details').evaluateAll(groups => groups.forEach(g=>{g.open=true;}));
  await q('snapMonths').locator('input[data-snap-id="2"]').check();
  await q('snapMonths').locator('input[data-snap-id="6"]').check();
  assert.match(await text(q('rollupState')),/共 2 个区间/);
  await click('rollupExport');
  assert.doesNotMatch(await p.evaluate(() => window.T.downloads.at(-1).body),/示例|manual|auto|02:00|192\.0/);
  await click('snapMarkAll');
  assert.ok(await q('rollupExport').isDisabled());
  await click('snapUnmark');
  await q('snapMonths').locator('input[type=checkbox]').first().check();
  await click('snapHideMarked');
  assert.equal(await q('frame').locator('option').count(),7);
  await q('snapActions').locator('summary').click();
  await click('snapRestore');
  assert.equal(await q('frame').locator('option').count(),8);
  await q('snapAge').locator('xpath=ancestor::details').locator('summary').click();
  await q('snapKeep').fill('1');
  await q('snapAge').selectOption('recent');
  assert.equal(await q('frame').locator('option').count(),1);
  await click('snapResetFilters');
  assert.equal(await q('frame').locator('option').count(),8);
  pass('按设备与整机看单份趋势，按月勾选、排除恢复和保留天数筛选');
  await q('compare').selectOption('2');
  assert.match(await text(q('legacyRows')),/对照/);
  await q('snapAuthor').selectOption('1');
  assert.equal(await q('frame').locator('option').count(),4);
  await click('snapHideOne');
  assert.equal(await q('frame').locator('option').count(),3);
  await click('snapHideAll');
  assert.equal(await q('frame').locator('option').count(),0);
  await click('snapRestore');
  assert.equal(await q('frame').locator('option').count(),4);
  await q('snapReset').selectOption('true');
  assert.equal(await rows().count(),0);
  await click('snapResetFilters');
  assert.equal(await rows().count(),6);
  await read('stats');
  assert.match(await text(q('legacyTitle')),/设备统计/);
  assert.match(await text(q('legacyRows')),/首见/);
  pass('逐台日账和整机分离、对照归档、来源和重计标志筛选、统计底稿');

  await set('auth',false);
  await p.evaluate(() => window.T.roll());
  assert.ok(await q('legacyRead').isDisabled());
  assert.ok(await q('legacyReveal').isDisabled());
  await upload('invalid.json','{"bad":1}');
  await idle();
  assert.match(await text(q('legacyTitle')),/设备统计/);
  const local = JSON.stringify({'02:11:22:33:44:55':{up:20,down:25}});
  await set('allow',false);
  await upload('traffic_engine_stats',local);
  await idle();
  assert.match(await text(q('legacyTitle')),/设备统计/);
  await set('allow',true);
  await upload('traffic_engine_stats',local);
  await idle();
  assert.match(await text(q('legacyTitle')),/补账底稿/);
  assert.match(await text(q('legacyState')),/本地文件仅在本页分析/);
  assert.equal(await text(q('legacyTotal')),'45 B');
  await click('legacyClear');
  assert.ok(await q('legacyOut').isHidden());
  await set('auth',true);
  await p.evaluate(() => window.T.roll());
  pass('退出登录禁用宿主，仍支持本地导入。坏文件和取消替换保留原分析');
  await click('legacyCsv');
  const marker = '名称,MAC,IP,周期上行(B),周期下行(B),周期合计(B),今日上行(B),今日下行(B),今日合计(B)';
  const lines = Array.from({length:20}, (_,i) => 'private,mac,ip,' + i + ',0,' + i + ',1,1,2');
  await old('file').setInputFiles({name:'local.csv',mimeType:'text/csv',buffer:Buffer.from([marker,...lines].join('\n'))});
  await old('csvFilter').selectOption('used');
  await old('csvSelect').click();
  await old('csvExclude').click();
  assert.match(await text(old('csvRestore')),/19/);
  assert.ok(await old('exportRank').isDisabled());
  await old('csvRestore').click();
  assert.match(await text(old('rankCount')),/19 组/);
  await old('undo').click();
  assert.match(await text(old('csvRestore')),/19/);
  await old('undo').click();
  assert.match(await text(old('rankCount')),/19 组/);
  await old('csvSearch').fill('02');
  await old('exportRank').click();
  const csv = await p.evaluate(() => window.T.downloads.at(-1).body);
  assert.equal(csv.trim().split('\n').length,2);
  assert.doesNotMatch(csv,/private|mac|ip/i);
  await set('allow',false);
  await old('copyRank').click();
  assert.equal(await p.evaluate(()=>window.T.copies.length),1);
  await set('allow',true);
  await old('copyRank').click();
  assert.equal(await p.evaluate(()=>window.T.copies[1]),csv.replace(/^\uFEFF/,''));
  await old('clearRank').click();
  pass('旧 CSV 跨页筛选、排除、还原、多步回退和按结果导出');
  await go('overview');
  await old('budget').fill('10');
  await old('apply').click();
  await p.evaluate(() => window.T.roll(5000,512));
  await go('history');
  await old('autoMode').selectOption('period');
  await old('autoField').selectOption('monthly');
  await old('autoToggle').click();
  const archiveCount = await text(old('archivesTitle'));
  const monthlyZero = async fields => p.evaluate(fields => {
    const t = window.T;
    t.clock += 60000;
    t.mod.update({status:'ok',now:t.clock,history:[],data:{monthly:0,monthlyRx:0,monthlyTx:0,daily:0,...fields}});
  },fields);
  await monthlyZero({monthlyRx:600,daily:550});
  assert.match(await text(old('autoNotice')),/冲突/);
  assert.match(await text(old('autoStatus')),/已关闭/);
  assert.equal(await text(old('archivesTitle')),archiveCount);
  assert.ok(await old('autoToggle').isDisabled());
  await old('captureHistory').click();
  assert.equal(await old('field').inputValue(),'monthly');
  assert.match(await text(old('historyMonthWarning')),/冲突/);
  assert.match(await text(old('difference')),/冲突/);
  assert.ok(await old('archive').isDisabled());
  assert.match(await text(old('points')),/0 B（冲突）/);
  await go('overview');
  assert.equal(await text(old('month')),'0 B');
  assert.equal(await text(old('monthRx')),'600 B');
  assert.equal(await text(old('percent')),'冲突');
  assert.doesNotMatch(await text(old('budgetState')),/剩余|0%/);
  assert.ok(await old('monthWarning').isVisible());
  await monthlyZero({daily:4});
  assert.match(await text(old('monthWarning')),/冲突/);
  await monthlyZero({});
  assert.match(await text(old('monthWarning')),/权限/);
  assert.equal(await text(old('percent')),'待核实');
  assert.doesNotMatch(await text(old('budgetState')),/剩余|0%/);
  await p.evaluate(() => window.T.roll(5000,5000));
  assert.ok(await old('monthWarning').isHidden());
  assert.match(await text(old('budgetState')),/剩余/);
  pass('月报告零但分项或今日为正时暂停预算和归档，全零说明统计权限风险');

  await go('report');
  await old('pasteToggle').click();
  await old('paste').fill('unsubmitted-local');
  const snapshots = await text(old('pointsTitle'));
  await go('stations');
  await click('stationsRead');
  await q('stationsRows').locator('input').first().fill('private-station');
  await go('usage');
  await q('usagePreset').selectOption('7');
  await click('usageRead');
  await go('legacy');
  await read('engine');
  await q('legacyRows').locator('.tr-note').first().fill('private-note');
  await click('legacyReveal');
  assert.match(await text(q('legacyRows')),/示例/);
  await p.evaluate(()=>{window.T.auth=false;window.T.mod.logout();});
  for (const key of ['stationsOut','usageOut','legacyOut']) assert.ok(await q(key).isHidden());
  assert.equal(await text(q('stationsRows')),'');
  assert.equal(await text(q('usageChart')),'');
  assert.equal(await text(q('legacyRows')),'');
  assert.match(await text(q('legacyState')),/会话已失效/);
  assert.equal(await old('paste').inputValue(),'unsubmitted-local');
  assert.equal(await old('budget').inputValue(),'10');
  assert.equal(await text(old('pointsTitle')),snapshots);
  await upload('traffic_engine_stats',local);
  await idle();
  await q('legacyRows').locator('.tr-note').first().fill('local-note');
  await p.evaluate(()=>{const t=window.T;t.auth=true;t.roll();t.auth=false;t.mod.logout();});
  assert.ok(await q('legacyOut').isVisible());
  assert.match(await text(q('legacyTitle')),/补账底稿/);
  assert.equal(await q('legacyRows').locator('.tr-note').first().inputValue(),'local-note');
  await p.evaluate(()=>{window.T.auth=true;window.T.roll();});
  pass('会话失效清除宿主资料和授权，保留独立本地报表、草稿、预算与快照');
  await go('legacy');

  await read('daily');
  for (const mode of ['easy','pro']) {
    await changeMode(mode);
    for (const width of [320,390,740,1152]) {
      await p.setViewportSize({width,height:860});
      for (const tab of ['overview','stations','usage','history','report','legacy','scope']) {
        await go(tab);
        const dimensions = await p.evaluate(() => {
          const doc = window.T.root;
          const right = doc.getBoundingClientRect().right;
          const outside = [...doc.querySelectorAll('button,input,select')].filter(el =>
            el.getBoundingClientRect().width && el.getBoundingClientRect().right - right > 2
          ).map(el => Object.values(el.dataset).join(',') || el.textContent).slice(0,5);
          return { delta: doc.scrollWidth - doc.clientWidth, outside };
        });
        assert.ok(dimensions.delta < 3 && !dimensions.outside.length,JSON.stringify({mode,width,tab,...dimensions}));
      }
    }
  }
  pass('两种模式 320/390/740/1152 像素下七个分区均无横向溢出');
  await go('scope');
  await old('readOldPrefs').click();
  assert.match(await text(old('oldPrefsRows')),/01:15/);
  assert.deepEqual(await p.evaluate(()=>window.T.prefReads),[]);
  await old('hideOldPrefs').click();
  await p.evaluate(()=>{window.T.kit.simulation=false;window.T.allow=false;});
  await old('readOldPrefs').click();
  assert.deepEqual(await p.evaluate(()=>window.T.prefReads),[]);
  await set('allow',true);
  await old('readOldPrefs').click();
  assert.deepEqual(await p.evaluate(()=>window.T.prefReads),['kano_traffic_settings','kano_traffic_ipv6_settings']);
  assert.deepEqual(await p.evaluate(()=>window.T.prefWrites),[]);
  assert.match(await text(old('oldPrefsRows')),/09:22/);
  assert.doesNotMatch(await text(old('oldPrefsRows')),/private-name/);
  await p.evaluate(()=>{window.T.kit.simulation=true;});
  pass('模拟偏好与本机读取隔离，确认才访问固定两键，只读白名单');

  const c = name => p.locator('[data-trc="' + name + '"]');
  const beforeLimits = await calls();
  const beforeStorage = await p.evaluate(()=>window.T.prefReads.slice());
  const loadLimits = async (value,name='traffic_device_limits') => {
    await c('file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(value)});
    await p.waitForFunction(()=>!window.T.root.querySelector('[data-trc=pick]').disabled);
  };
  const fixtureLimits = JSON.stringify(Object.fromEntries(Array.from({length:12},(_,i)=>[
    '02:DE:AD:BE:EF:' + String(i+1).padStart(2,'0'),
    i===0 ? {up:128,down:1024,upUnit:'Mbps',downUnit:'MB/s'} :
    i===1 ? {up:0,down:0} : {up:0,down:i*64,upUnit:'KB/s',downUnit:'Kbps'}
  ])));
  const replacementLimits = '{"02:00:00:00:00:12":{"up":300,"down":600}}';
  await c('calc').locator(':scope > summary').click();
  assert.match(await text(c('upTime')),/13 分 20 秒/);
  assert.match(await text(c('downTime')),/1 分 40 秒/);
  await c('upUnit').selectOption('Kbps');
  assert.match(await text(c('upSaved')),/四舍五入为 0 KB\/s/);
  assert.match(await text(c('upValues')),/0\.125/);
  assert.match(await text(c('upTime')),/无法估时/);
  await c('size').fill('0');
  assert.match(await text(c('downTime')),/空文件/);
  await c('size').fill('1');
  await c('sizeUnit').selectOption('GiB');
  await c('down').fill('1');
  await c('downUnit').selectOption('MB/s');
  await c('up').fill('-1');
  assert.equal(await c('up').getAttribute('aria-invalid'),'true');
  assert.match(await text(c('downTime')),/17 分 4 秒/);
  await c('up').fill('0.5');
  await c('upUnit').selectOption('KB/s');
  assert.match(await text(c('upSaved')),/四舍五入为 1 KB\/s/);
  await changeMode('easy');
  assert.equal(await c('up').inputValue(),'0.5');
  assert.equal(await c('downUnit').inputValue(),'MB/s');
  await c('defaults').click();
  assert.equal(await c('size').inputValue(),'100');
  pass('独立上下行换算、四舍五入、零值与预计时间，无需限速副本');

  await loadLimits(fixtureLimits);
  assert.ok(await c('result').isVisible());
  assert.equal(await c('file').inputValue(),'');
  assert.match(await text(c('unitHint')),/2 个方向/);
  assert.match(await p.evaluate(()=>window.T.prompts.at(-1).message),/补账底稿/);
  assert.doesNotMatch(await text(c('box')),/02:DE:AD/i);
  assert.equal(await c('rows').locator('.trc-entry').count(),10);
  await c('next').click();
  assert.equal(await c('rows').locator('.trc-entry').count(),2);
  await c('prev').click();
  await c('rows').locator('[data-trc-row="1"]').click();
  assert.equal(await c('up').inputValue(),'128');
  assert.equal(await c('down').inputValue(),'1024');
  assert.equal(await c('downUnit').inputValue(),'KB/s');
  assert.match(await text(c('downTime')),/1 分 40 秒/);
  await c('filter').selectOption('none');
  assert.match(await text(c('rows')),/设备 02/);
  await c('export').click();
  const anonymousLimits = await p.evaluate(()=>window.T.downloads.at(-1));
  assert.equal(anonymousLimits.name,'traffic-limits-anonymous.csv');
  assert.match(anonymousLimits.body,/设备 01,0,KB\/s,0,KB\/s,双向未设/);
  assert.doesNotMatch(anonymousLimits.body,/02:DE:AD|设备 02/i);
  await set('good',false);
  await c('export').click();
  assert.match(await text(c('notice')),/下载未能发起/);
  await set('good',true);
  pass('旧限速核对分页、按方向筛选、带入保存值和匿名导出，下载失败保留记录');

  await loadLimits('{"diagnostic":"not-a-limit-file"}');
  assert.match(await text(c('notice')),/上次限速副本仍在/);
  await loadLimits(replacementLimits,'traffic_engine_stats.json');
  assert.match(await text(c('notice')),/补账底稿/);
  await set('allow',false);
  await loadLimits(replacementLimits);
  await c('clear').click();
  assert.match(await text(c('rows')),/设备 02/);
  await set('allow',true);
  await set('delay','confirm');
  await c('file').setInputFiles({name:'limits.json',mimeType:'application/json',buffer:Buffer.from(replacementLimits)});
  await p.waitForFunction(()=>typeof window.T.resume === 'function');
  await changeMode('pro');
  await p.evaluate(()=>window.T.resume());
  assert.match(await text(c('rows')),/设备 02/);
  assert.equal(await c('down').inputValue(),'1024');
  await c('filter').selectOption('');
  for (const mode of ['easy','pro']) {
    await changeMode(mode);
    for (const width of [320,390,740,1152]) {
      await p.setViewportSize({width,height:860});
      const overflow = await c('box').evaluate(box => {
        const right = box.getBoundingClientRect().right;
        return [...box.querySelectorAll('button,input,select')].some(e=>e.getBoundingClientRect().right > right+2) ||
          box.scrollWidth > box.clientWidth+2;
      });
      assert.equal(overflow,false,'limit tool overflow at '+mode+' '+width);
    }
  }
  await c('clear').click();
  assert.ok(await c('result').isHidden());
  assert.equal(await text(c('rows')),'');
  assert.equal(await c('up').inputValue(),'1');
  assert.deepEqual(await calls(),beforeLimits);
  assert.deepEqual(await p.evaluate(()=>window.T.prefReads),beforeStorage);
  assert.deepEqual(await p.evaluate(()=>window.T.prefWrites),[]);
  pass('旧限速坏文件、取消、切换、双模式窄屏和清除均不触碰宿主');

  await old('localLogs').click();
  assert.ok(await p.evaluate(() => window.T.logs));
  await p.evaluate(() => window.T.mod.focusBudget());
  assert.ok(await old('budget').isVisible());
  assert.ok(await old('budget').evaluate(el => el.getRootNode().activeElement === el));
  await go('legacy');
  await set('delay','legacy');
  await read('engine');
  await p.evaluate(() => { window.T.mod.destroy(); window.T.resume(); });
  assert.ok(await p.evaluate(() => !window.T.root.children.length));
  pass('日志入口与销毁时丢弃迟到的文件结果');

  assert.deepEqual(errors,[]);
  assert.deepEqual(violations,[]);
  console.log('Traffic browser simulation passed', count, 'checks. 0 network attempts.');
} finally { await browser.close(); }
