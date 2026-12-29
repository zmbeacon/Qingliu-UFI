/* 澄流 2 · 只解释白名单格式。输入数据不进入 HTML、下载文件名或宿主调用。
 * 来源与字段口径见 docs/流量说明.md。全部为独立实现。
 */
export const LEGACY_LIMIT = 1024 * 1024;
export const SOURCE_TITLES = Object.freeze({
  engine: '引擎快照', daily: '逐台日账', snapshots: '历史归档', stats: '设备统计', supplement: '补账底稿'
});
export const HOST_SOURCES = Object.freeze(['engine', 'daily', 'snapshots', 'stats']);
export const LIMIT_LABELS = Object.freeze(['KB/s','MB/s','Kbps','Mbps']);
export const LIMIT_MAX_KB = Math.floor(Number.MAX_SAFE_INTEGER / 8);
const deviceLimit = 1000;
const pad = n => String(n).padStart(2, '0');
const valid = n => Number.isSafeInteger(n) && n >= 0;
const record = z => !!z && typeof z === 'object' && !Array.isArray(z);
const has = (z, key) => Object.prototype.hasOwnProperty.call(z, key);
const dateError = '日期不正确。请按年、月、日重新选择。';
export class LedgerError extends Error {}
function fail(message) { throw new LedgerError(message); }
function need(ok, message = '格式与所选报表不符。请核对旧版文件。') { if (!ok) fail(message); }
function bytes(input, optional = false) {
  if (optional && input == null) return null;
  const n = typeof input === 'string' && /^\d{1,16}$/.test(input) ? Number(input) : input;
  need(valid(n), '缺少字节数或计数。仅接受非负安全整数。');
  return n;
}
function rate(input) {
  if (input == null) return null;
  const n = typeof input === 'string' && /^\d{1,16}(?:\.\d{1,12})?$/.test(input) ? Number(input) : input;
  need(typeof n === 'number' && n >= 0 && n <= Number.MAX_SAFE_INTEGER, '速率无效。');
  return n;
}
function add(a, b) {
  need(valid(a) && valid(b) && valid(a + b), '字节总数超出安全统计范围。');
  return a + b;
}
function flag(input) {
  if (input === true || input === 1 || input === '1') return true;
  if (input === false || input === 0 || input === '0') return false;
  return null;
}
function stamp(v, unixSeconds = false) {
  const n = bytes(v) * (unixSeconds ? 1000 : 1);
  need(n >= 946684800000 && n < 7258118400000, '时间戳无效。引擎 ts 使用秒，归档时间使用毫秒。');
  return n;
}
function clean(v, cap = 96) {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\uFEFF]/g, '').trim().slice(0, cap);
}
function hardwareAddress(v) {
  const s = typeof v === 'string' && v.length <= 64 ? v.trim().toUpperCase() : '';
  if (!/^(?:[0-9A-F]{2}([:-]))(?:[0-9A-F]{2}\1){4}[0-9A-F]{2}$/.test(s) && !/^[0-9A-F]{12}$/.test(s)) return '';
  const flat = s.replace(/[:-]/g, '');
  return /^(?:0{12}|F{12})$/.test(flat) ? '' : flat.match(/../g).join(':');
}
function networkAddresses(...values) {
  const all = values.flatMap(v => Array.isArray(v) ? v.slice(0, 12) : [v])
    .map(v => clean(v, 64)).filter(v => /^[a-fA-F0-9:.]{2,64}$/.test(v));
  return [...new Set(all)].slice(0, 12);
}
export function displayId(id) {
  return '设备 ' + pad(id);
}
export function localDay(now = Date.now()) {
  const d = new Date(now);
  need(Number.isFinite(d.valueOf()), dateError);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
export function normalDay(input) {
  const parts = typeof input === 'string' && /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input);
  need(parts && +parts[1] >= 2000 && +parts[1] <= 2199, dateError);
  const d = new Date(+parts[1], +parts[2] - 1, +parts[3], 12);
  need(d.getFullYear() === +parts[1] && d.getMonth() === +parts[2] - 1 && d.getDate() === +parts[3], dateError);
  return localDay(d);
}
function atNoon(input) {
  const [y, m, d] = normalDay(input).split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
function offset(input, n) {
  const d = atNoon(input);
  d.setDate(d.getDate() + n);
  return localDay(d);
}
export function calendarDays(start, end, maximum = 90) {
  const a = normalDay(start), b = normalDay(end);
  need(a <= b, '开始日期不能晚于结束日期。');
  const list = [];
  for (let date = a; date <= b; date = offset(date, 1)) {
    need(list.length < maximum, '一次最多选择 ' + maximum + ' 天。');
    list.push(date);
  }
  return list;
}
export function datePreset(key, anchor = localDay()) {
  let end = normalDay(anchor), start = end;
  const first = end.slice(0, 7) + '-01';
  if (key === 'week') start = offset(end, -((atNoon(end).getDay() + 6) % 7));
  if (key === 'month') start = first;
  if (key === 'previous') {
    end = offset(first, -1);
    start = end.slice(0, 7) + '-01';
  }
  if (key === '7' || key === '30' || key === '90') start = offset(end, 1 - Number(key));
  if (start < '2000-01-01') start = '2000-01-01';
  if (end < start) end = start;
  return { start, end };
}

function monthTarget(y, m, day, hour, minute) {
  const last = new Date(y, m + 1, 0, 12).getDate();
  return new Date(y, m, Math.min(last, day), hour, minute).valueOf();
}
export function nextClock(after, clock, monthDay = 0) {
  const match = typeof clock === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
  need(valid(after) && new Date(after).getFullYear() >= 2000 && match && valid(monthDay) && monthDay <= 31,
    '请核对本地时间和每月日期。');
  const d = new Date(after), y = d.getFullYear(), m = d.getMonth(), h = +match[1], min = +match[2];
  if (monthDay) {
    const first = monthTarget(y, m, monthDay, h, min);
    return first > after ? first : monthTarget(y, m + 1, monthDay, h, min);
  }
  const today = new Date(y, m, d.getDate(), h, min).valueOf();
  return today > after ? today : new Date(y, m, d.getDate() + 1, h, min).valueOf();
}
export function clockPlan(now, mode, dailyClock, monthlyClock, monthDay) {
  need(['daily','monthly','both'].includes(mode), '请选择每日或每月记录。');
  const out = [];
  if (mode !== 'monthly') out.push({ clock:dailyClock, day:0, next:nextClock(now, dailyClock) });
  if (mode !== 'daily') {
    need(valid(monthDay) && monthDay > 0 && monthDay <= 31, '每月日期应为 1 至 31。');
    out.push({ clock:monthlyClock, day:monthDay, next:nextClock(now, monthlyClock, monthDay) });
  }
  return out;
}
// 每个日期最多留一个相同时间点。暂停跨过整天时不把新一天的读数回填到旧日期。
export function clockStep(plans, now) {
  let due = 0, missed = 0;
  const next = plans.map(plan => {
    if (now < plan.next) return plan;
    const today = new Date(now);
    const lastMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).valueOf() - 1;
    const todayTarget = nextClock(lastMidnight, plan.clock, plan.day);
    if (todayTarget <= now && localDay(todayTarget) === localDay(now)) due++;
    if (localDay(plan.next) !== localDay(now)) missed++;
    return { ...plan, next:nextClock(now, plan.clock, plan.day) };
  });
  return { next, due, missed };
}

export function usageSummary(days) {
  let sum = 0, count = 0, peak = null;
  for (const item of days) {
    if (item.usage == null) continue;
    count++;
    sum = add(sum, item.usage);
    if (!peak || peak.usage < item.usage) peak = item;
  }
  return { days, count, sum: count ? sum : null, peak, average: count ? Math.round(sum / count) : null };
}

export function parseUsage(input, start, end) {
  const days = calendarDays(start, end);
  need(Array.isArray(input) && input.length <= days.length, '收到的日账条数与查询范围不符。');
  const byDay = new Map();
  for (const item of input) {
    need(record(item));
    const date = normalDay(item.date);
    need(date >= days[0] && date <= days[days.length - 1] && !byDay.has(date), '日账包含范围以外或重复的日期。');
    byDay.set(date, bytes(item.usage));
  }
  return usageSummary(days.map(date => ({ date, usage: byDay.get(date) ?? null })));
}

export function parseStations(input, last = null) {
  const bad = '接入清单不完整或过长，请核对宿主版本和登录状态。';
  need(record(input), bad);
  const { station_list: wifi, lan_station_list: lan, devices } = input;
  for (const list of [wifi, lan, devices]) need(list == null || Array.isArray(list) && list.length <= deviceLimit, bad);
  need((wifi || lan) && (wifi?.length || 0) + (lan?.length || 0) <= deviceLimit, bad);
  const aliases = new Map();
  for (const name of devices || []) {
    need(record(name), bad);
    const k = hardwareAddress(name.mac);
    if (k && clean(name.hostname)) aliases.set(k, clean(name.hostname));
  }
  const past = new Map((last?.rows || []).filter(r => r.mac && r.change !== 'left').map(r => [r.mac, r]));
  const complete = !!wifi && !!lan;
  const compared = !!(complete && last?.complete);
  let next = last?.next || 1;
  const rows = [], now = new Map();
  for (const [list, link] of [[wifi, 'wifi'], [lan, 'lan']]) {
    for (const v of list || []) {
      need(record(v), bad);
      const mac = hardwareAddress(v.mac_addr);
      const name = aliases.get(mac) || clean(v.hostname);
      const addresses = networkAddresses(v.ip_addr);
      need(mac || name || addresses.length, bad);
      let row = now.get(mac);
      if (!row) {
        const prev = past.get(mac);
        const change = !mac || !compared ? 'unknown' : prev ? 'kept' : 'new';
        row = { id: prev?.id || next++, mac, name, addresses: [], links: [], change, note: prev?.note || '' };
        if (mac) now.set(mac, row);
        rows.push(row);
      }
      if (!row.name) row.name = name;
      if (!row.links.includes(link)) row.links.push(link);
      row.addresses = networkAddresses(row.addresses, addresses);
    }
  }
  const count = rows.length;
  if (compared) {
    for (const [mac, prev] of past) if (!now.has(mac)) rows.push({ ...prev, change: 'left' });
  }
  return {
    rows, next, compared, complete, count,
    added: rows.filter(r => r.change === 'new').length,
    left: rows.length - count, unidentified: rows.filter(r => !r.mac).length
  };
}

// 先解析，再核对 JSON 中字符串以外的冒号数量与对象键数，拒绝重复键。
// 不使用递归 reviver，不接受文件提供的原型、路径或执行语义。
function parseStrict(input) {
  need(typeof input === 'string' && input.trim(), '未读到旧版 JSON。');
  need(input.length <= LEGACY_LIMIT && new TextEncoder().encode(input).length <= LEGACY_LIMIT, '旧版 JSON 仅支持 1 MiB 以内。');
  need(!/[\u0000\uFFFD]/.test(input), '请选择 UTF-8 编码的完整 JSON。');
  let root;
  try { root = JSON.parse(input.replace(/^\uFEFF/, '')); }
  catch { fail('旧版 JSON 内容不完整或格式错误。请勿选择 CSV、诊断包或澄流整机档案。'); }
  let colons = 0, string = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (string && c === '\\') i++;
    else if (c === '"') string = !string;
    else if (!string && c === ':') colons++;
    else if (!string && (c === '-' || c >= '0' && c <= '9')) {
      const start = i;
      while (i + 1 < input.length && /[\d.+eE-]/.test(input[i + 1])) i++;
      const token = input.slice(start, i + 1), value = Number(token);
      need(token.length <= 48 && !Object.is(value, -0), '数值编码异常。');
      // JSON.parse 会把极小数或过长的小数静默舍入整数。计数器不能接受这种舍入。
      if (Number.isSafeInteger(value) && /[.eE]/.test(token)) {
        const [mantissa, exponent = '0'] = token.replace(/^-/, '').split(/[eE]/);
        const [whole, tail = ''] = mantissa.split('.');
        const shift = Number(exponent) - tail.length;
        need(shift >= 0 || !/[1-9]/.test((whole + tail).slice(shift)), '数值精度不足，无法精确读取计数。');
      }
    }
  }
  let nodes = 0;
  const excess = 'JSON 内容过深、过长或记录过多。';
  function check(value, depth) {
    need(depth <= 12 && ++nodes <= 120000, excess);
    if (Array.isArray(value)) {
      need(value.length <= 2048, excess);
      for (const v of value) check(v, depth + 1);
    } else if (record(value)) {
      const keys = Object.keys(value);
      need(keys.length <= 1500, excess);
      colons -= keys.length;
      for (const key of keys) {
        need(key.length <= 128 && !['__proto__', 'prototype', 'constructor'].includes(key), 'JSON 包含不支持的键。');
        check(value[key], depth + 1);
      }
    } else if (typeof value === 'string') need(value.length <= 2048, excess);
    else if (typeof value === 'number') need(Math.abs(value) <= Number.MAX_SAFE_INTEGER, '数值超过安全统计范围。');
  }
  check(root, 0);
  need(!colons, 'JSON 包含重复字段，请使用原始报表。');
  return root;
}

function totalUpDown(x, up = 'up', down = 'down') {
  const a = bytes(x[up]), b = bytes(x[down]);
  const total = add(a, b);
  if (up === 'up' && x.total != null) need(bytes(x.total) === total, '上传、下载与合计不一致。');
  return { up: a, down: b, total };
}

// 旧 09 限速文件只在此处接触原始硬件地址。返回值只保留行号、整数和枚举。
// 单位是当时选择的输入单位，up 与 down 已是旧版整数 KB/s，不能二次乘系数。
export function parseLimitBackup(input) {
  const raw = parseStrict(input);
  need(record(raw), '请选择旧限速文件 traffic_device_limits 的 JSON 副本。');
  const entries = Object.entries(raw);
  need(entries.length > 0 && entries.length <= deviceLimit, '限速副本应有 1 至 1,000 条记录。空表不能说明设备是否限速。');
  const seen = new Set(), rows = [];
  let missingUnits = 0;
  for (const [key,item] of entries) {
    const mac = hardwareAddress(key);
    need(mac && !seen.has(mac), '限速表中的设备地址无效或重复。');
    seen.add(mac);
    need(record(item) && has(item,'up') && has(item,'down') &&
      Object.keys(item).every(k => ['up','down','upUnit','downUnit'].includes(k)),
      '只接受旧限速表的两个方向和单位。请勿选择诊断包、流量明细或设置文件。');
    const row = { id:rows.length + 1 };
    for (const direction of ['up','down']) {
      const unitKey = direction + 'Unit';
      let value;
      try { value = bytes(item[direction]); }
      catch { fail('旧限速保存值必须是非负整数 KB/s，请检查原文件。'); }
      need(value <= LIMIT_MAX_KB, '限速值过大，无法精确换算为比特速率。');
      const unit = has(item,unitKey) ? item[unitKey] : 'KB/s';
      need(LIMIT_LABELS.includes(unit), '发现无法识别的旧限速单位。请核对原件。');
      if (!has(item,unitKey)) missingUnits++;
      row[direction] = value;
      row[unitKey] = unit;
    }
    rows.push(row);
  }
  return { rows, missingUnits };
}

// 只取旧浏览器副本的已知开关和数字，不把原始对象或任意文本返回到界面。
export function trafficPreferences(settings, ipv6) {
  let invalid = false;
  const rows = [];
  function read(raw) {
    if (raw == null) return {};
    try {
      if (typeof raw !== 'string' || raw.length > 16384) throw new LedgerError();
      const item = parseStrict(raw);
      need(record(item));
      return item;
    } catch { invalid = true; return {}; }
  }
  const schedule = read(settings), network = read(ipv6);
  function bit(key, label, source = schedule) {
    if (!has(source,key)) return;
    if (typeof source[key] === 'boolean') rows.push([label, source[key] ? '选中' : '未选中']);
    else invalid = true;
  }
  function int(key, maximum, minimum = 0) {
    if (!has(schedule,key)) return null;
    const value = schedule[key];
    if (valid(value) && value >= minimum && value <= maximum) return value;
    invalid = true;
    return null;
  }
  if (has(schedule,'refreshSeconds')) {
    const period = schedule.refreshSeconds;
    if (typeof period === 'number' && period >= 2 && period <= 5 && Number.isInteger(period * 2))
      rows.push(['旧刷新间隔',period + ' 秒']);
    else invalid = true;
  }
  const logs = int('logRetentionDays',90), snapshots = int('snapshotRetentionDays',3650);
  if (logs != null) rows.push(['旧日志保留',logs ? logs + ' 天' : '不按天清理']);
  if (snapshots != null) rows.push(['旧归档保留',snapshots ? snapshots + ' 天' : '不按天清理']);
  bit('dailyEnabled','每日归档偏好');
  const hour = int('dailyHour',23), minute = int('dailyMinute',59);
  if (hour != null && minute != null) rows.push(['每日时刻',pad(hour) + ':' + pad(minute)]);
  bit('monthlyEnabled','每月归档偏好');
  const day = int('monthlyDay',28,1), cutoff = int('monthlyHour',23);
  if (day != null && cutoff != null) rows.push(['每月时刻',day + ' 日 ' + pad(cutoff) + ':00']);
  bit('resetAfterArchive','归档后重计偏好');
  bit('enabled','IPv6 统计偏好',network);
  return { rows, invalid };
}
function optionalPair(x, up, down) {
  if (x[up] == null && x[down] == null) return null;
  return totalUpDown(x, up, down);
}
function eitherTotal(x, all, a, b) {
  const total = bytes(x[all], true);
  const up = bytes(x[a], true), down = bytes(x[b], true);
  if (up === null || down === null) return total;
  const sum = add(up, down);
  need(total == null || total === sum, '报表的上下行与总量不符。');
  return sum;
}
function activity(x, engine) {
  return {
    speedUp: rate(engine ? x.txRateBps : x.speedUp), speedDown: rate(engine ? x.rxRateBps : x.speedDown),
    tcp: bytes(engine ? x.cntTcp : x.connTcp, true), udp: bytes(engine ? x.cntUdp : x.connUdp, true),
    other: bytes(engine ? x.cntOther : x.connOther, true)
  };
}
export function engineBreakdown(input) {
  const x = input.summary || {};
  need(record(x));
  const wan = eitherTotal(x, 'sysDeltaBytes', 'sysDeltaTxBytes', 'sysDeltaRxBytes');
  const devices = eitherTotal(x, 'devDeltaBytes', 'devDeltaTxBytes', 'devDeltaRxBytes');
  const localUp = bytes(x.ctLocalDeltaTxBytes, true), localDown = bytes(x.ctLocalDeltaRxBytes, true);
  const local = localUp != null && localDown != null ? add(localUp, localDown) : null;
  const gap = [wan, devices, local].every(valid) ? wan - add(devices, local) : null;
  return { wan, devices, local, gap,
    degraded: flag(input.acct) === false || flag(input.conntrack) === false || flag(x.degraded) === true };
}
function hostRelation(raw) {
  const t = clean(raw).toLowerCase();
  if (['wifi', 'wi-fi', 'wlan', '无线'].includes(t)) return 'Wi-Fi';
  if (['lan', 'wired', 'ethernet', '有线'].includes(t)) return '有线';
  return '';
}
function kindOf(raw) {
  if (Array.isArray(raw)) return 'snapshots';
  need(record(raw));
  if (record(raw.devices)) return 'engine';
  const firstKey = Object.keys(raw)[0];
  need(firstKey && record(raw[firstKey]));
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(firstKey)) return 'daily';
  if (hardwareAddress(firstKey)) {
    const item = raw[firstKey];
    return item.totalUp != null || item.totalDown != null ? 'stats' : 'supplement';
  }
  fail('不是受支持的旧流量 JSON。澄流备份请到“快照与归档”恢复。');
}

/** 一份导入只代表一个来源。日账是唯一允许跨条合计的来源。 */
export function parseLegacy(input, expected = '', mtime = null, now = Date.now()) {
  const raw = parseStrict(input);
  const kind = kindOf(raw);
  need(!expected || expected === kind, '文件内容与所选类别不符，原分析未替换。');
  const frames = [], identities = new Map(), submitters = new Map();
  const book = { kind, frames, changed: mtime == null ? null : stamp(mtime), sampled: null, warnings: [] };
  let entries = 0;
  function readMap(obj, fn, allowWan = false) {
    need(record(obj));
    const seen = new Set();
    let wan = null;
    for (const [key, value] of Object.entries(obj)) {
      need(record(value));
      if (key === '__wan__' && allowWan) {
        wan = totalUpDown(value).total;
        continue;
      }
      const mac = hardwareAddress(key);
      need(mac && !seen.has(mac), '设备地址无效，或同一份明细中有重复地址。');
      seen.add(mac);
      if (!identities.has(mac)) identities.set(mac, identities.size + 1);
      need(identities.size <= deviceLimit && ++entries <= 15000, '最多支持 1,000 台设备、15,000 条设备记录。');
      const row = {
        id: identities.get(mac), mac, name: clean(value.hostname) || clean(value.name),
        addresses: networkAddresses(value.ip, value.ip6s, value.ip6),
        link: hostRelation(value.connType), online: null
      };
      fn(row, value);
    }
    return wan;
  }
  function frame(rows, extra) {
    const total = rows.reduce((t, r) => add(t, r.total), 0);
    frames.push({ id: frames.length + 1, rows, total, wan: null, ...extra });
  }
  if (kind === 'engine') {
    const summary = engineBreakdown(raw);
    book.summary = summary;
    if (raw.ts != null) book.sampled = stamp(raw.ts, true);
    if (!book.sampled) book.warnings.push('缺少引擎采样时间，无法判断新鲜程度。');
    if ([book.sampled, book.changed].some(t => t != null && now - t > 120000))
      book.warnings.push('采样或写入时间已超过 2 分钟。');
    if ([book.sampled, book.changed].some(t => t != null && t > now + 300000) ||
        book.changed && book.sampled && Math.abs(book.changed - book.sampled) > 300000)
      book.warnings.push('时间戳存在较大偏差，请核对设备时钟和文件日期。');
    if (summary.degraded) book.warnings.push('文件标明采集能力受限，逐台统计可能不全。');
    if (summary.gap != null && summary.gap < 0) book.warnings.push('终端和路由器合计超过整机量，口径可能冲突。');
    const windowRows = [], cumulativeRows = [];
    let missing = 0, partial = 0;
    const pair = (x, up, down) => {
      if ((x[up] == null) === (x[down] == null)) return optionalPair(x, up, down);
      bytes(x[up] ?? x[down]);
      partial++;
      return null;
    };
    readMap(raw.devices, (person, x) => {
      const row = { ...person, ...activity(x, true), online: flag(x.online) };
      const window = pair(x, 'wUp', 'wDn');
      const cumulative = pair(x, 'txBytes', 'rxBytes');
      if (window) windowRows.push({ ...row, ...window });
      if (cumulative) cumulativeRows.push({ ...row, ...cumulative });
      if (!window && !cumulative) missing++;
    });
    if (windowRows.length) frame(windowRows, { category: '窗口用量', wan: summary.wan });
    if (cumulativeRows.length) frame(cumulativeRows, { category: '累计读数' });
    if (missing) book.warnings.push(missing + ' 行没有完整上下行计数，未参与排名。');
    if (partial) book.warnings.push(partial + ' 组计数只有单一方向，已跳过该口径。');
    if (windowRows.length && windowRows.length < identities.size)
      book.warnings.push('仅部分设备有窗口值，累计读数请另选口径查看。');
  } else if (kind === 'daily') {
    const seen = new Set();
    for (const [key, item] of Object.entries(raw)) {
      const day = normalDay(key);
      need(!seen.has(day), '逐台日账包含重复的日期。');
      seen.add(day);
      const rows = [];
      const wan = readMap(item, (person, x) => rows.push({ ...person, ...totalUpDown(x) }), true);
      frame(rows, { day, wan, category: '日账' });
    }
    frames.sort((a, b) => a.day.localeCompare(b.day));
    // 防止筛选、合并与绘图期间才发现溢出。
    frames.reduce((t, f) => add(t, f.total), 0);
    frames.reduce((t, f) => add(t, f.wan ?? 0), 0);
  } else if (kind === 'snapshots') {
    need(raw.length <= 1000, '历史归档最多支持 1,000 份。');
    for (const item of raw) {
      need(record(item));
      const time = stamp(item.time);
      const rows = [];
      readMap(item.devices, (person, x) => rows.push({ ...person, ...totalUpDown(x) }));
      const scope = item.sysDelta ?? {};
      need(record(scope));
      const wan = eitherTotal(scope, 'total', 'up', 'down');
      const by = clean(item.by);
      if (by && !submitters.has(by)) submitters.set(by, submitters.size + 1);
      let from = '', to = '';
      if (item.fromDay != null || item.toDay != null) {
        from = normalDay(item.fromDay);
        to = normalDay(item.toDay);
        need(from <= to, '归档起止日期颠倒。');
      }
      const reset = flag(item.reset), full = flag(item.full), merged = flag(item.merged);
      const unclear = item.full != null && full == null || item.merged != null && merged == null;
      const label = clean(item.label);
      const category = /日报/.test(label) || by === '每日(引擎台账)' ? '日报' :
        /月报/.test(label) ? '月报' : full ? '完整归档' : from ? '区间归档' : '常规快照';
      frame(rows, { time, day: localDay(time), from, to, wan, reset, category, label, full, merged, unclear,
        by, author: submitters.get(by) || 0, reportedUnassigned: bytes(scope.unattr, true), reportedDevices: bytes(scope.deviceTotal, true) });
    }
    frames.sort((a, b) => b.time - a.time);
  } else {
    const rows = [];
    readMap(raw, (person, x) => {
      if (kind === 'supplement') {
        need(!has(x,'upUnit') && !has(x,'downUnit'), '发现旧限速单位。请到“支持范围”核对旧限速文件，切勿作为流量相加。');
        rows.push({ ...person, ...totalUpDown(x) });
        return;
      }
      const fixed = totalUpDown(x, 'totalUp', 'totalDown');
      const current = optionalPair(x, 'curUp', 'curDown');
      const window = bytes(x.engWinUp, true) != null || bytes(x.engWinDn, true) != null;
      const up = add(fixed.up, window ? 0 : current?.up || 0);
      const down = add(fixed.down, window ? 0 : current?.down || 0);
      const first = bytes(x.firstSeen, true), last = bytes(x.lastSeen, true);
      rows.push({ ...person, ...activity(x, false), up, down, total: add(up, down),
        first: first ? stamp(first) : null, last: last ? stamp(last) : null, window });
    });
    if (rows.length) frame(rows, { category: SOURCE_TITLES[kind] });
    if (kind === 'supplement') book.warnings.push('请确认这是 traffic_engine_stats 补账底稿。没有单位的旧限速文件也可能只有 up 和 down，不能把限速数值当作用量。');
  }
  need(frames.length && frames.some(f => f.rows.length || f.wan != null), '没有可分析的上下行计数或整机日账。');
  if (kind !== 'engine' && (book.changed > now + 300000 || frames.some(f => f.time > now + 300000)))
    book.warnings.push('文件时间晚于本机时钟，请核对采样设备的日期。');
  book.identities = identities.size;
  book.entries = entries;
  return book;
}

export function filterSnapshots(book, { start, end, category, author, reset, age = '', keepDays = 90 } = {}) {
  need(book.kind === 'snapshots');
  const a = start ? normalDay(start) : '', b = end ? normalDay(end) : '';
  need(!a || !b || a <= b, '归档筛选的起止日期颠倒。');
  need(!age || ['older','recent'].includes(age) && valid(keepDays) && keepDays > 0 && keepDays <= 3650,
    '保留天数须为 1 至 3,650 的整数。');
  const cutoff = age ? offset(book.frames[0].day, 1 - keepDays) : '';
  return book.frames.filter(f => (!a || f.day >= a) && (!b || f.day <= b) &&
    (!age || (age === 'older' ? f.day < cutoff : f.day >= cutoff)) &&
    (!category || f.category === category) && (!author || String(f.author) === String(author)) &&
    (!reset || String(f.reset) === reset));
}

export function emptyEdits() {
  return { links: new Map(), excluded: new Set() };
}
export function indexOfDevice(id, edits) {
  return edits.links.get(id) || id;
}
export function editGroups(edits, selected, operation) {
  const ids = [...new Set(selected)];
  need(ids.every(id => valid(id) && id > 0 && id <= deviceLimit && indexOfDevice(id, edits) === id && !edits.excluded.has(id)));
  const links = new Map(edits.links), excluded = new Set(edits.excluded);
  if (operation === 'exclude') {
    need(ids.length, '请先勾选要排除的设备。');
    for (const id of ids) excluded.add(id);
  } else {
    need(operation === 'merge' && ids.length >= 2, '合并至少需要两台设备。');
    const root = Math.min(...ids);
    const merged = new Set(ids);
    for (const [key, parent] of links) if (merged.has(parent)) links.set(key, root);
    for (const id of ids) if (id !== root) links.set(id, root);
  }
  return { links, excluded };
}
function groupRows(frame, edits) {
  const byId = new Map();
  for (const row of frame.rows) {
    const id = indexOfDevice(row.id, edits);
    if (edits.excluded.has(id)) continue;
    const group = byId.get(id) || { id, members: [], up: 0, down: 0, total: 0, coverage: 1 };
    group.members.push(row);
    group.up = add(group.up, row.up);
    group.down = add(group.down, row.down);
    group.total = add(group.up, group.down);
    byId.set(id, group);
  }
  return byId;
}
function sortGroups(groups) {
  return [...groups].sort((a, b) => b.total - a.total || a.id - b.id);
}
export function rankFrame(frame, edits = emptyEdits()) {
  return sortGroups(groupRows(frame, edits).values());
}

export function snapshotTrend(frames, edits = emptyEdits(), who = 'all') {
  const sorted = frames.slice().sort((a,b) => a.time - b.time || a.id - b.id);
  const ids = new Set();
  let wanAvailable = false, peak = null, count = 0;
  const days = sorted.map(frame => {
    const groups = groupRows(frame, edits);
    for (const id of groups.keys()) ids.add(id);
    if (frame.wan != null) wanAvailable = true;
    let usage = null;
    if (who === 'wan') usage = frame.wan;
    else if (who === 'all' && groups.size) usage = [...groups.values()].reduce((total,g) => add(total,g.total),0);
    else if (who !== 'all') usage = groups.get(Number(who))?.total ?? null;
    const item = { id:frame.id, date:frame.day, time:frame.time, usage, category:frame.category };
    if (usage != null) {
      count++;
      if (!peak || peak.usage < usage) peak = item;
    }
    return item;
  });
  // 每个点代表一次归档。没有总计字段，避免重叠窗口重复计算。
  return { days, count, peak, ids:[...ids].sort((a,b) => a - b), wanAvailable };
}

/** 只累计显式重计且互不重叠的日期区间。没有日期、已回添或口径不明时整批拒绝。 */
export function rollupSnapshots(frames, edits = emptyEdits()) {
  need(frames.length >= 2, '至少勾选两份有明确起止日期的已重计区间。');
  for (const f of frames) {
    need(f.category === '区间归档' && f.from && f.to && f.reset === true && !f.merged && !f.full && !f.unclear && f.to <= f.day,
      '只接受有完整日期、明确重计、未标记回添的区间归档。请排除日报、月报或无确定日期的快照。');
  }
  const records = frames.slice().sort((a,b) => a.from.localeCompare(b.from));
  let previous = null, gaps = 0, total = 0;
  const map = new Map();
  for (const f of records) {
    if (previous) {
      need(f.from > previous.to, '勾选的日期存在重叠，无法安全累计。');
      if (offset(previous.to,1) !== f.from) gaps++;
    }
    previous = f;
    for (const g of groupRows(f, edits).values()) {
      const item = map.get(g.id) || { id:g.id, up:0, down:0, total:0, coverage:0 };
      item.up = add(item.up,g.up);
      item.down = add(item.down,g.down);
      item.total = add(item.up,item.down);
      item.coverage++;
      total = add(total,g.total);
      map.set(g.id,item);
    }
  }
  need(map.size, '已选区间没有可统计的设备。');
  return { records:records.map(f => ({from:f.from,to:f.to})), groups:sortGroups(map.values()), total, gaps };
}

/** 两种配套表只用于当前用户自选文件。先校验全部结构，再返回匿名预览和映射。 */
export function parseCompanion(input, kind, book, edits = emptyEdits()) {
  need(kind === 'aliases' || kind === 'names');
  const raw = parseStrict(input);
  need(record(raw) && Object.keys(raw).length > 0 && Object.keys(raw).length <= deviceLimit, '配套表应含 1 至 1,000 条映射。');
  const ids = new Map();
  for (const f of book.frames) for (const r of f.rows) ids.set(r.mac,r.id);
  const names = new Map(), aliases = new Map(), seen = new Set();
  for (const [key,value] of Object.entries(raw)) {
    const mac = hardwareAddress(key);
    need(mac && !seen.has(mac) && typeof value === 'string', '配套表必须使用不重复的硬件地址和文本值。');
    seen.add(mac);
    if (kind === 'names') {
      need(value.length <= 96 && clean(value) && !hardwareAddress(value), '名称表需使用非空名称。地址到地址的映射请选择归并表。');
      if (ids.has(mac)) names.set(ids.get(mac),clean(value));
    } else {
      const parent = hardwareAddress(value);
      need(parent && parent !== mac, '归并表含无效地址或指向自身的记录。');
      aliases.set(mac,parent);
    }
  }
  const byOwner = new Map();
  let matched = names.size;
  for (const source of aliases.keys()) {
    let owner = source;
    const chain = new Set();
    while (aliases.has(owner)) {
      need(!chain.has(owner),'归并表存在循环关系，请更换文件。');
      chain.add(owner);
      owner = aliases.get(owner);
    }
    if (!ids.has(source) || !ids.has(owner)) continue;
    const a = indexOfDevice(ids.get(source),edits), b = indexOfDevice(ids.get(owner),edits);
    if (edits.excluded.has(a) || edits.excluded.has(b) || a === b) continue;
    const group = byOwner.get(b) || new Set([b]);
    group.add(a);
    byOwner.set(b,group);
    matched++;
  }
  need(matched > 0,'没有与当前报表匹配的新映射。已排除或已经合并的组不会再次合并。');
  const groups = [...byOwner.values()].map(group => [...group].sort((a,b) => a-b));
  return { names, groups, matched, ignored:seen.size - matched };
}
export function applyAliases(edits, groups) {
  let next = edits;
  for (const members of groups) {
    const ids = new Set(members.map(id => indexOfDevice(id,next)));
    if (ids.size >= 2) next = editGroups(next, ids, 'merge');
  }
  return next;
}

export function suggestGroups(book, edits, names = new Map()) {
  const matches = new Map();
  function put(key, why, id) {
    const item = matches.get(key) || { why, ids:new Set() };
    item.ids.add(id);
    matches.set(key,item);
  }
  for (const frame of book.frames) for (const row of frame.rows) {
    const id = indexOfDevice(row.id,edits);
    if (edits.excluded.has(id)) continue;
    const name = (names.get(row.id) || row.name || '').toLowerCase().trim();
    if (name.length >= 3 && !hardwareAddress(name) && !/^(?:unknown|unnamed|android|iphone|phone|设备|未知|未命名|平板|手机|电脑)[\s_\-\d]*$/i.test(name))
      put('n.' + name,'名称相同',id);
    for (const address of row.addresses) {
      if (!/^(?:[23][0-9a-f]{3}|f[cd][0-9a-f]{2}):[0-9a-f:]+$/i.test(address) || !address.includes('::') && address.split(':').length !== 8) continue;
      put('i.' + address.toLowerCase(),'存在相同 IPv6 记录',id);
    }
  }
  const groups = new Map();
  for (const hit of matches.values()) {
    if (hit.ids.size < 2) continue;
    const ids = [...hit.ids].sort((a,b) => a-b);
    const key = ids.join('.');
    if (!groups.has(key)) groups.set(key, {ids, why:hit.why});
  }
  return [...groups.values()];
}

// 引擎快照内的成员同一时刻采样，才允许合计速率或连接数。缺项留空。
export function sampledMetric(group, field) {
  if (!['tcp','udp','speedUp','speedDown'].includes(field) || !group.members.length) return null;
  let value = 0;
  for (const row of group.members) {
    const n = row[field];
    if (typeof n !== 'number' || n < 0 || !Number.isFinite(n) || value + n > Number.MAX_SAFE_INTEGER) return null;
    value += n;
  }
  return value;
}
export function orderGroups(groups, order) {
  const items = groups.map(g => ({ g, score: ['total','up','down','id'].includes(order) ? g[order] : sampledMetric(g, order) }));
  items.sort((a,b) => {
    if (a.score == null || b.score == null) {
      if (a.score == null && b.score != null) return 1;
      if (a.score != null && b.score == null) return -1;
    }
    const difference = order === 'id' ? a.score - b.score : b.score - a.score;
    return difference || a.g.id - b.g.id;
  });
  return items.map(x => x.g);
}

/** 每天独立计算。日账中缺设备或缺日期时，该点为未知。 */
export function rankDays(book, start, end, edits = emptyEdits()) {
  need(book.kind === 'daily', '只有逐台日账可以跨日期合计。');
  const all = new Map(book.frames.map(f => [f.day, f]));
  const totals = new Map();
  const days = calendarDays(start, end, 366).map(date => {
    const item = all.get(date);
    const groups = item ? groupRows(item, edits) : new Map();
    let usage = null;
    for (const g of groups.values()) {
      usage = add(usage ?? 0, g.total);
      const t = totals.get(g.id) || { id: g.id, unique: new Map(), up: 0, down: 0, total: 0, coverage: 0 };
      for (const row of g.members) t.unique.set(row.id, row);
      t.up = add(t.up, g.up);
      t.down = add(t.down, g.down);
      t.total = add(t.up, t.down);
      t.coverage++;
      totals.set(g.id, t);
    }
    return { date, usage, groups, wan: item?.wan ?? null };
  });
  const ranked = sortGroups([...totals.values()].map(({ unique, ...data }) => ({ ...data, members: [...unique.values()] })));
  const wan = usageSummary(days.map(d => ({ date: d.date, usage: d.wan })));
  return { days, ranked, wan };
}
export function dayTrend(days, id = 0) {
  return usageSummary(days.map(d => ({ date: d.date, usage: id ? d.groups.get(id)?.total ?? null : d.usage })));
}
export function compareGroup(a, b) {
  if (!a || !b || a.id !== b.id) return null;
  const aIds = new Set(a.members.map(m => m.id));
  if (b.members.length !== aIds.size || !b.members.every(m => aIds.has(m.id))) return null;
  return a.total - b.total;
}

const csv = rows => '\uFEFF' + rows.map(a => a.join(',')).join('\r\n') + '\r\n';
const optional = n => valid(n) ? n : '';
const fixed = (n, choices) => choices.includes(n) ? n : '';
export function stationCsv(rows) {
  const out = [['匿名编号', '接入记录', '上次对比']];
  for (const r of rows) {
    out.push([displayId(out.length), r.links.length === 2 ? '有线及无线' : r.links[0] === 'lan' ? '有线' : '无线',
      r.change === 'left' ? '本次未见' : r.change === 'new' ? '本次新增' : r.change === 'kept' ? '两次均见' : '未比较']);
  }
  return csv(out);
}
export function daysCsv(days) {
  const out = [['日期', '记录字节数(B)', '记录状态']];
  for (const d of days) out.push([normalDay(d.date), optional(d.usage), valid(d.usage) ? '已报告' : '缺失']);
  return csv(out);
}
export function snapshotCsv(items) {
  const out = [['匿名编号', '存档日期', '存档时间戳(毫秒)', '归档类型', '字节数(B)', '记录状态']];
  for (const d of items) out.push(['归档 ' + out.length, normalDay(d.date), stamp(d.time),
    fixed(d.category, ['完整归档','区间归档','月报','日报','常规快照']), optional(d.usage), valid(d.usage) ? '已报告' : '缺失']);
  return csv(out);
}
export function rollupCsv(report) {
  const out = [['已选归档', '开始日期', '结束日期']];
  for (const d of report.records) out.push(['区间 ' + out.length, normalDay(d.from), normalDay(d.to)]);
  out.push([],['匿名编号','有记录的区间数','上传(B)','下载(B)','所选区间合计(B)']);
  report.groups.forEach((g,i) => out.push([displayId(i+1),optional(g.coverage),optional(g.up),optional(g.down),optional(g.total)]));
  return csv(out);
}
export function groupsCsv(groups, kind, category = '', start = '', end = '') {
  const type = has(SOURCE_TITLES, kind) ? SOURCE_TITLES[kind] : '旧表';
  const scope = fixed(category, ['窗口用量', '累计读数', '完整归档', '区间归档', '月报', '日报', '常规快照', '日账']);
  const left = start ? normalDay(start) : '', right = end ? normalDay(end) : '';
  const out = [['来源', '类别', '起始日期', '结束日期', '匿名编号', '成员数', '上传(B)', '下载(B)', '合计(B)', '有记录天数']];
  for (const g of groups) out.push([type, scope, left, right, displayId(out.length), g.members.length,
    optional(g.up), optional(g.down), optional(g.total), kind === 'daily' ? optional(g.coverage) : '']);
  return csv(out);
}
