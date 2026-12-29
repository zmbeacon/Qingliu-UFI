/* 澄流 · 流量账本。仅使用宿主已有读数、明确授权的只读查询和自选文件。 */
import { mountTrafficExtras, trExtraMarkup } from './traffic-views.mjs';
import { clockPlan, clockStep, trafficPreferences, localDay, normalDay, datePreset } from './traffic-ledger.mjs';
import { clearAnonymous, copyAnonymous } from './traffic-copy.mjs';
import { limitMarkup, mountTrafficLimits } from './traffic-limits.mjs';
const trKiB = 1024;
const trGiB = 1024 ** 3;
const trCsvMax = 2 * 1024 * 1024;
const trJsonMax = 128 * 1024;
const trPointLimit = 120;
const trPageSize = 16;
const trField = ['monthly', 'daily', 'cycle'];
const trNames = { monthly: '本月', daily: '今日', cycle: '账期' };
const trMarker = ['名称', 'MAC', 'IP', '周期上行(B)', '周期下行(B)', '周期合计(B)', '今日上行(B)', '今日下行(B)', '今日合计(B)'];
const trFieldsCsv = ['up', 'down', 'dayUp', 'dayDown'];
const trPad = n => String(n).padStart(2, '0');
const trTime = t => {
  const d = new Date(t);
  return trPad(d.getHours()) + ':' + trPad(d.getMinutes()) + ':' + trPad(d.getSeconds());
};
const trStamp = t => {
  const d = new Date(t);
  return d.getFullYear() + '-' + trPad(d.getMonth() + 1) + '-' + trPad(d.getDate()) + ' ' + trTime(t);
};
const trValid = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
const trRead = v => trValid(v) ? v : null;
const trCounter = v => Number.isSafeInteger(v) && v >= 0 ? v : null;
const trSum = (a, b) => trValid(a) && trValid(b) && trValid(a + b) ? a + b : null;

export function trFormat(value, rate = false) {
  if (!trValid(value)) return '—';
  const labels = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let size = value;
  let level = 0;
  while (size >= trKiB && level < labels.length - 1) { size /= trKiB; level++; }
  return Number(size.toFixed(level === 0 ? 0 : size < 10 ? 2 : 1)) + ' ' + labels[level] + (rate ? '/s' : '');
}

export function trBudget(value) {
  const raw = String(value ?? '').trim();
  if (!/^\d{1,7}(?:\.\d{1,3})?$/.test(raw) || Number(raw) > 1e6) {
    throw new Error('请填 0 至 1,000,000 之间的数值，最多三位小数。');
  }
  return Number(raw);
}

function trCycleDate(v) {
  // 只接收明确的年月日。日期或边界缺失时不推测账期。
  if (typeof v !== 'string') return '';
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(v.trim());
  if (!match) return '';
  const year = +match[1], month = +match[2], day = +match[3];
  const d = new Date(year, month - 1, day);
  if (year !== d.getFullYear() || month !== d.getMonth() + 1 || day !== d.getDate()) return '';
  return year + '-' + trPad(month) + '-' + trPad(day);
}

export function trPoint(model) {
  const d = model?.status === 'ok' ? model.data || {} : {};
  const reported = trCounter(d.monthly);
  const monthlyRx = trCounter(d.monthlyRx), monthlyTx = trCounter(d.monthlyTx);
  const monthly = reported ?? trSum(monthlyRx, monthlyTx);
  const left = trCycleDate(d.cycleStart);
  const right = trCycleDate(d.cycleEnd);
  const cycleId = left && right && left <= right ? left + ' ~ ' + right : '';
  const t = trValid(model?.now) && model.now <= 8640000000000000 ? model.now : null;
  return {
    time: t, daily: trCounter(d.daily), cycle: trCounter(d.cycle), cycleId, monthly,
    origin: reported != null ? '月总量' : monthly != null ? '月上下行之和' : '未提供',
    monthlyRx, monthlyTx,
    rx: trRead(d.rx), tx: trRead(d.tx), clients: Number.isSafeInteger(d.clients) ? trRead(d.clients) : null
  };
}

// 旧宿主在统计权限不足时可能给出 0。保留原始数字，绝不拿分项替换冲突的月总量。
export function trMonthStatus(p) {
  if (p?.monthly == null) return 'missing';
  if (p.monthly !== 0) return 'reported';
  return [p.monthlyRx,p.monthlyTx,p.daily].some(v => trCounter(v) != null && v > 0) ? 'conflict' : 'zero';
}
const trMonthAlert = {
  conflict:'月用量读数冲突。月总量为 0 B，但月上传、月下载或今日用量已有正数。可能缺少统计权限。已保留原值，暂停预算估算与按本月归档。请核对宿主统计权限和运营商账单。',
  zero:'月用量报告为 0 B。可能确实没有用量，也可能是宿主缺少统计权限。暂不估算剩余预算，请核对运营商账单。'
};
const trConflictReason = '月用量读数冲突，不能按本月归档。可手动选择可信的其他口径。';
function monthLabel(point) {
  const state = trMonthStatus(point);
  return state === 'conflict' ? '（冲突）' : state === 'zero' ? '（待核实）' : '';
}

export function trDiff(a, b, field) {
  if (!trField.includes(field) || !a || !b || !trValid(a.time) || !trValid(b.time)) return { reason: '请先记录两次整机读数。' };
  if (b.time <= a.time) return { reason: '结束时间需晚于起点。' };
  if (!trValid(a[field]) || !trValid(b[field])) return { reason: '至少一个端点缺少' + trNames[field] + '读数。' };
  const fromDay = trStamp(a.time).slice(0, 10);
  const toDay = trStamp(b.time).slice(0, 10);
  if (field === 'daily' && fromDay !== toDay) return { reason: '已跨自然日，无法按今日读数相减。' };
  if (field === 'monthly') {
    if (trMonthStatus(a) === 'conflict' || trMonthStatus(b) === 'conflict') return { reason: trConflictReason };
    if (a.origin !== b.origin) return { reason: '两次月总量的来源不同。' };
    if (fromDay.slice(0, 7) !== toDay.slice(0, 7)) return { reason: '已跨月，无法按月读数相减。' };
    if (a.origin === '月上下行之和' && (b.monthlyRx < a.monthlyRx || b.monthlyTx < a.monthlyTx)) {
      return { reason: '分项计数器回落，可能已重置或切换网络。' };
    }
  }
  if (field === 'cycle' && (!a.cycleId || a.cycleId !== b.cycleId || !trVerifyRange(a.cycleId))) return { reason: '缺少一致的账期起止日期。' };
  if (field === 'cycle') {
    const [start, end] = a.cycleId.split(' ~ ');
    if (fromDay < start || toDay > end) return { reason: '记录时间不在该账期内，请核对账期和时区。' };
  }
  if (b[field] < a[field]) return { reason: '计数器回落，可能已重置或切换网络。' };
  return { bytes: b[field] - a[field], from: a.time, to: b.time, field };
}

// 本地档案只允许整机累计值、计量口径和时间。速率、台数、备注、旧表均不在档案内。
const trArchiveVersion = 1;
const trArchiveType = 'qingliu.traffic';
const trPointKeys = ['time','monthly','daily','cycle','cycleRange','origin','monthlyRx','monthlyTx'];
const trIntervalKeys = ['from','to','field','bytes'];
const trRootKeys = ['type','version','points','archived'];
function trHasKeys(obj, keys) {
  return obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).length === keys.length &&
    keys.every(k => Object.prototype.hasOwnProperty.call(obj,k));
}
function trValidTime(t, now) {
  return Number.isSafeInteger(t) && t >= Date.UTC(2000,0,1) && t <= now + 300000;
}
function trVerifyRange(value) {
  if (value === '') return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2} ~ \d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [a,b] = value.split(' ~ ');
  return trCycleDate(a) === a && trCycleDate(b) === b && a <= b;
}

export function trRestoreArchive(input, now = Date.now()) {
  if (typeof input !== 'string' || !input.trim()) throw new Error('未读取到整机档案。');
  if (input.length > trJsonMax || new TextEncoder().encode(input).length > trJsonMax) throw new Error('档案应在 128 KiB 以内。');
  let parsed;
  try { parsed = JSON.parse(input.replace(/^\uFEFF/,'')); }
  catch { throw new Error('请使用澄流导出的 JSON 档案。CSV 仅供查阅。'); }
  if (!trHasKeys(parsed,trRootKeys) || parsed.type !== trArchiveType || parsed.version !== trArchiveVersion) {
    throw new Error('文件格式不符，仅支持澄流整机档案 v1。');
  }
  if (!Array.isArray(parsed.points) || !Array.isArray(parsed.archived) ||
      parsed.points.length > trPointLimit || parsed.archived.length > trPointLimit ||
      !parsed.points.length && !parsed.archived.length) {
    throw new Error('档案为空或条数超限。快照和归档各最多 120 条。');
  }
  // v1 每一项都是平面记录，所有合法字符串都不含冒号。拒绝重复键被静默覆盖。
  if (/:\s*(?:-|\d+[.eE])/.test(input)) throw new Error('档案时间和字节数仅支持非负十进制整数。');
  const fields = trRootKeys.length + trPointKeys.length * parsed.points.length + trIntervalKeys.length * parsed.archived.length;
  if ((input.match(/:/g) || []).length !== fields) throw new Error('档案包含重复或异常字段。');
  const points = [], archived = [], index = new Map(), ids = new Set();
  for (const point of parsed.points) {
    if (!trHasKeys(point,trPointKeys) || !trValidTime(point.time,now) ||
        points.length && point.time <= points[points.length - 1].time) {
      throw new Error('快照字段或时间无效，时间必须从早到晚且不能重复。');
    }
    if (![point.daily,point.monthly,point.cycle,point.monthlyRx,point.monthlyTx].every(n => n === null || trCounter(n) != null) ||
        !trField.some(k => point[k] != null) || !trVerifyRange(point.cycleRange)) {
      throw new Error('快照缺少用量，或字节数与账期日期不合法。');
    }
    const parts = trSum(point.monthlyRx, point.monthlyTx);
    if (point.monthly == null ? point.origin !== '未提供' || parts != null :
        point.origin !== '月总量' && !(point.origin === '月上下行之和' && parts === point.monthly)) {
      throw new Error('快照的月用量与计算口径不一致。');
    }
    const { time, daily, monthly, monthlyRx, monthlyTx, cycle, cycleRange:cycleId, origin } = point;
    index.set(time,points.length);
    points.push({ time, daily, monthly, monthlyRx, monthlyTx, cycle, cycleId, origin });
  }
  for (const slot of parsed.archived) {
    if (!trHasKeys(slot,trIntervalKeys) || !trValidTime(slot.from,now) || !trValidTime(slot.to,now) ||
        slot.from >= slot.to || !trField.includes(slot.field) || trCounter(slot.bytes) == null) {
      throw new Error('归档区间的字段、时间、口径或字节数无效。');
    }
    const {from,to,field,bytes} = slot;
    const id = from + '/' + to + '/' + field;
    if (ids.has(id)) throw new Error('档案包含重复的归档区间。');
    ids.add(id);
    const fromDay = trStamp(from).slice(0,10), toDay = trStamp(to).slice(0,10);
    if (field === 'daily' && fromDay !== toDay || field === 'monthly' && fromDay.slice(0,7) !== toDay.slice(0,7)) {
      throw new Error('归档区间跨过当前时区的统计边界。请核对时区。');
    }
    if (field === 'monthly' && points.some(p => p.time >= from && p.time <= to && trMonthStatus(p) === 'conflict')) {
      throw new Error('归档中有按冲突月读数计算的区间，请核实原档案。');
    }
    // 清空快照后区间可单独存在。若端点仍在，复核差值和区间内所有采样。
    if (index.has(from) && index.has(to)) {
      const i = index.get(from), j = index.get(to);
      if (trDiff(points[i],points[j],field).bytes !== bytes ||
          points.slice(i,j).some((a,n) => trDiff(a,points[i+n+1],field).reason)) {
        throw new Error('归档数据与已有快照无法对应。');
      }
    }
    archived.push({ from, to, field, bytes });
  }
  return {points,archived};
}

export function trArchiveJson(points, archived, now = Date.now()) {
  const clean = {
    type:trArchiveType, version:trArchiveVersion,
    points:points.map(({ time,monthly,daily,cycle,cycleId,origin,monthlyRx,monthlyTx }) =>
      ({ time, monthly, daily, cycle, cycleRange:cycleId, origin, monthlyRx, monthlyTx })),
    archived:archived.map(({from,to,field,bytes}) => ({from,to,field,bytes}))
  };
  const output = JSON.stringify(clean,null,2);
  trRestoreArchive(output,now);
  return output;
}

export function trVisibleArchives(items,filter) {
  return items.filter(row => filter === 'all' || filter === row.field)
    .sort((a,b) => b.to - a.to || b.from - a.from);
}

export function trHistorySlice(points, archived, field, start = '', end = '') {
  const from = start ? normalDay(start) : '', to = end ? normalDay(end) : '';
  if (from && to && from > to) throw new Error('请选择正确的起止日期。');
  function covered(time) {
    const d = localDay(time);
    return (!from || d >= from) && (!to || d <= to);
  }
  return {
    points:points.filter(p => covered(p.time)),
    archived:trVisibleArchives(archived,field).filter(a => covered(a.to))
  };
}

// 从旧版导出中读取九列明细。该读取器独立实现，不执行输入，不保留姓名或网络地址。
function trSplitCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false, afterQuote = false;
  function col() {
    if (row.length >= 40) throw new Error('列数超出旧报表范围。');
    row.push(cell);
    cell = '';
    afterQuote = false;
  }
  function line() {
    col();
    if (rows.length >= 4096) throw new Error('报表超过 4096 行。');
    rows.push(row);
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; afterQuote = true; }
      } else cell += ch;
    } else if (ch === ',') col();
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      line();
    } else if (afterQuote) {
      if (ch !== ' ' && ch !== '\t') throw new Error('CSV 引号后的文字不符合格式。');
    } else if (ch === '"') {
      if (cell.length) throw new Error('CSV 列中的引号不完整。');
      quoted = true;
    } else cell += ch;
    if (cell.length > 8192) throw new Error('CSV 单元格过长。');
  }
  if (quoted) throw new Error('CSV 双引号未闭合。');
  if (row.length || cell || afterQuote) line();
  return rows;
}

export function trParseReport(input) {
  if (typeof input !== 'string' || !input.trim()) throw new Error('请先选择文件或粘贴 CSV 内容。');
  if (input.length > trCsvMax || new TextEncoder().encode(input).length > trCsvMax) throw new Error('文件不能超过 2 MiB。');
  if (/[\0\uFFFD]/.test(input)) throw new Error('请使用 UTF-8 编码的文本文件。');
  const rows = trSplitCsv(input.replace(/^\uFEFF/, ''));
  const header = rows.findIndex((row, i) => i < 20 && row.length === trMarker.length && trMarker.every((k,j) => row[j].trim() === k));
  if (header < 0) throw new Error('未找到旧版设备明细的九列表头，请用原插件的 CSV 导出，不要选诊断包。');
  const devs = [];
  let current = 0, day = 0;
  for (let n = header + 1; n < rows.length; n++) {
    const row = rows[n];
    if (row.length === 1 && row[0].trim() === '== 汇总 ==') break;
    if (row.every(x => !x.trim())) continue;
    if (devs.length >= 1000) throw new Error('一次最多分析 1000 条设备记录。');
    const bad = () => new Error('第 ' + (devs.length + 1) + ' 条明细有误。请检查字节数、列数和合计。');
    if (row.length !== 9) throw bad();
    const values = row.slice(3).map(x => {
      const value = x.trim();
      if (!/^\d{1,16}$/.test(value) || !Number.isSafeInteger(Number(value))) throw bad();
      return Number(value);
    });
    const [up, down, total, dayUp, dayDown, dayTotal] = values;
    if (trSum(up,down) !== total || trSum(dayUp,dayDown) !== dayTotal) throw bad();
    current += total;
    day += dayTotal;
    if (!trValid(current) || !trValid(day)) throw new Error('合计超出安全统计范围。');
    const id = devs.length + 1;
    devs.push({ id, ids: [id], up, down, dayUp, dayDown, note: '' });
  }
  if (!devs.length) throw new Error('没有可用于分析的设备明细。');
  return devs;
}

export function trCombine(devs, selected) {
  const chosen = devs.filter(d => selected.has(d.id));
  if (chosen.length < 2) throw new Error('请至少勾选两台设备。');
  const merged = { id: chosen[0].id, ids: [], up: 0, down: 0, dayUp: 0, dayDown: 0, note: '' };
  for (const item of chosen) {
    merged.ids.push(...item.ids);
    for (const k of trFieldsCsv) {
      merged[k] = trSum(merged[k], item[k]);
      if (merged[k] == null) throw new Error('合计超出安全统计范围。');
    }
  }
  return [merged, ...devs.filter(d => !selected.has(d.id))];
}

export function trRank(devs, day) {
  const up = day ? 'dayUp' : 'up';
  const down = day ? 'dayDown' : 'down';
  const records = devs.map(d => ({ item: d, up: d[up], down: d[down], total: d[up] + d[down] }));
  const total = records.reduce((sum, r) => sum + r.total, 0);
  records.sort((a,b) => b.total - a.total || a.item.id - b.item.id);
  return { records, total };
}

export function trCsvView(devs, day, filter, search, order) {
  const query = String(search || '').trim().toLowerCase();
  const items = devs.filter(row => {
    const used = day ? row.dayUp + row.dayDown : row.up + row.down;
    if (filter === 'zero' && used || filter === 'used' && !used || filter === 'merged' && row.ids.length <= 1) return false;
    return !query || (row.ids.map(trPad).join(' ') + ' ' + row.note).toLowerCase().includes(query);
  });
  const result = trRank(items, day);
  if (order === 'up' || order === 'down') result.records.sort((a,b) => b[order] - a[order] || a.item.id - b.item.id);
  else if (order === 'id') result.records.sort((a,b) => a.item.id - b.item.id);
  return result;
}

function trNum(v) {
  return trValid(v) ? String(v) : '';
}

export function trAnonymousCsv(devs) {
  const rows = ['匿名组,合并行数,周期上行(B),周期下行(B),周期合计(B),当日上行(B),当日下行(B),当日合计(B)'];
  const sorted = trRank(devs, false).records;
  sorted.forEach(({ item: d }, i) => rows.push(['组' + (i + 1), d.ids.length, ...[
    d.up, d.down, trSum(d.up, d.down), d.dayUp, d.dayDown, trSum(d.dayUp, d.dayDown)
  ].map(trNum)].join(',')));
  return '\uFEFF' + rows.join('\r\n') + '\r\n';
}

export function trLogCsv(points, archived) {
  const rows = ['类别,开始时间,结束时间,本月(B),今日(B),账期(B),月数据来源,区间口径,区间(B)'];
  for (const p of points) {
    rows.push(['快照',trStamp(p.time),'',trNum(p.monthly),trNum(p.daily),trNum(p.cycle),
      (p.origin === '月总量' ? '月总量' : p.origin === '月上下行之和' ? '月上下行之和' : '未提供') + monthLabel(p),'',''].join(','));
  }
  for (const a of archived) {
    rows.push(['归档',trStamp(a.from),trStamp(a.to),'','','','', trField.includes(a.field) ? trNames[a.field] : '',trNum(a.bytes)].join(','));
  }
  return '\uFEFF' + rows.join('\r\n') + '\r\n';
}

const trMarkup = `
<div class="tr-wrap stack">
  <div class="tr-tabs only-easy" role="group" aria-label="流量分区">
    <button type="button" data-tr-view="overview">整机流量</button>
    <button type="button" data-tr-view="stations">接入设备</button>
    <button type="button" data-tr-view="usage">整机日账</button>
    <button type="button" data-tr-view="legacy">逐台分析</button>
    <button type="button" data-tr-view="history">快照与归档</button>
    <button type="button" data-tr-view="report">CSV 排行</button>
    <button type="button" data-tr-view="scope" title="旧限速核对、网速换算和本地日志">支持范围</button>
  </div>
  <div class="only-pro">
    <div class="classic tr-classic">
      <button type="button" data-tr-view="overview">流量总览 / 监控设置</button>
      <button type="button" data-tr-view="stations">接入设备 / 变动</button>
      <button type="button" data-tr-view="usage">蜂窝日账 / 区间</button>
      <button type="button" data-tr-view="legacy">引擎快照 / 设备明细 / 日账</button>
      <button type="button" data-tr-view="report">旧 CSV / 合并 / 排行</button>
      <button type="button" data-tr-view="history">历史记录 / 区间归档</button>
      <button type="button" data-tr-view="scope">限速 / 引擎 / 诊断</button>
    </div>
  </div>
  <div class="stack" data-tr-screen="overview">
    <div class="tr-heading between">
      <span class="muted" data-tr="readState"></span>
      <button type="button" data-tr="capture">记录一次用量</button>
    </div>
    <div data-tr="monthWarning" class="hint ql-warn tr2-counter-warning" role="status" hidden></div>
    <div class="tr-dash">
      <div class="panel tr-chart-panel">
        <div class="between"><span class="title">当前网速</span><span class="chip" data-tr="clients">Wi-Fi 台数未知</span></div>
        <div class="tr-speed">
          <div><span class="tr-key">下载</span><strong data-tr="rx">—</strong></div>
          <div><span class="tr-key tr-tx">上传</span><strong data-tr="tx">—</strong></div>
        </div>
        <div class="tr-graphic">
          <div class="tr-y" data-tr="peak"></div>
          <svg viewBox="0 0 440 125" preserveAspectRatio="none" role="img" aria-label="整机网速，实线下载，虚线上传">
            <path class="tr-grid" d="M0 6H440 M0 35H440 M0 64H440 M0 93H440 M0 122H440"></path>
            <path data-tr="area" class="tr-area"></path>
            <path data-tr="curveRx" class="tr-trace"></path>
            <path data-tr="curveTx" class="tr-trace tr-up"></path>
          </svg>
          <div class="tr-empty" data-tr="waiting">等待连续读数</div>
        </div>
        <div class="tr-times between"><span data-tr="firstTime"></span><span data-tr="count"></span><span data-tr="lastTime"></span></div>
        <p class="muted">按宿主读数顺序显示，最多 60 点。仅显示已收到的数据，不主动测速。</p>
      </div>
      <div class="panel tr-usage">
        <div class="between"><div class="title">本月已用</div><span class="muted" data-tr="origin"></span></div>
        <div class="tr-meter">
          <div class="tr-circle">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="42" class="tr-track"></circle>
              <circle cx="50" cy="50" r="42" data-tr="ring" class="tr-fill" pathLength="100" stroke-dasharray="0 100"></circle>
            </svg>
            <strong data-tr="percent">未设置</strong>
          </div>
          <div><strong data-tr="month">—</strong><div data-tr="budgetState" class="muted"></div></div>
        </div>
        <label class="tr-small" for="tr-budget">每月预算（GiB）</label>
        <div class="tr-set">
          <input type="text" id="tr-budget" data-tr="budget" maxlength="16" inputmode="decimal" autocomplete="off" placeholder="例如 100">
          <button type="button" data-tr="apply" class="primary">保存预算</button>
        </div>
        <p class="muted">填 0 取消。只在本页提示，不会断网或修改套餐。</p>
      </div>
    </div>
    <div class="panel tr-kpis">
      <div><span>今日整机</span><strong data-tr="daily">—</strong></div>
      <div><span>账期用量</span><strong data-tr="cycle">—</strong><small data-tr="cycleId"></small></div>
      <div><span>本月下载</span><strong data-tr="monthRx">—</strong></div>
      <div><span>本月上传</span><strong data-tr="monthTx">—</strong></div>
    </div>
    <div class="hint">用量来自当前后台，可能与运营商账单不同。仅在月总量缺失且月上下行齐全时，才用分项之和。缺项显示“—”。零读数可能由统计权限不足造成。</div>
  </div>
  ${trExtraMarkup}
  <div class="stack" data-tr-screen="history" hidden>
    <div class="panel tr-box">
      <div class="between">
        <div class="title">快照与归档</div>
        <div class="row">
          <button type="button" data-tr="captureHistory" class="primary">保存快照</button>
          <button type="button" data-tr="exportLog">导出记录 CSV</button>
        </div>
      </div>
      <p class="muted">本页可记录快照与区间各 120 条。想下次继续，关页前请备份 JSON。CSV 仅供查阅。</p>
      <div data-tr="historyMonthWarning" class="hint ql-warn tr2-counter-warning" role="status" hidden></div>
      <div data-tr="counterState" class="tr-small"></div>
      <div class="tr-range">
        <label>起点<select data-tr="from"></select></label>
        <label>终点<select data-tr="to"></select></label>
        <label>计算依据<select data-tr="field"><option value="monthly">本月</option><option value="daily">今日</option><option value="cycle">账期</option></select></label>
      </div>
      <div class="tr-summary between">
        <div><div class="tr-small">两次记录之间的用量</div><strong data-tr="difference"></strong></div>
        <button type="button" data-tr="archive">归档区间</button>
      </div>
      <p class="muted">仅比较同一设备、同一张卡且未重置的计数器。切卡、换机或中途清零可能无法识别。归档保留差值，不扣减设备用量。</p>
    </div>
    <div class="panel tr-box">
      <div class="between"><span class="title">本页自动归档</span><span class="chip" data-tr="autoStatus">默认关闭</span></div>
      <div class="tr2-controls">
        <label>记录方式<select data-tr="autoMode"><option value="period">按间隔归档用量差</option><option value="daily">每日定时快照</option><option value="monthly">每月定时快照</option><option value="both">每日和每月快照</option></select></label>
        <label data-tr="intervalBox">记录间隔<select data-tr="autoInterval"><option value="5">每 5 分钟</option><option value="1">每 1 分钟</option><option value="15">每 15 分钟</option><option value="60">每 60 分钟</option></select></label>
        <label data-tr="autoFieldBox">计算依据<select data-tr="autoField"><option value="monthly">本月</option><option value="daily">今日</option><option value="cycle">账期</option></select></label>
        <label data-tr="dayClockBox" hidden>每天几点<input type="time" data-tr="dayClock" value="23:55"></label>
        <label data-tr="monthDateBox" hidden>每月几号（31 表示月末）<input type="number" inputmode="numeric" data-tr="monthDate" value="31" min="1" max="31" step="1"></label>
        <label data-tr="monthClockBox" hidden>当日几点<input type="time" data-tr="monthClock" value="23:55"></label>
        <button type="button" data-tr="autoToggle">开始自动归档</button>
      </div>
      <p data-tr="autoNotice" class="tr-small" role="status"></p>
      <p class="muted" data-tr="autoHelp"></p>
      <p class="muted">只在网页打开、插件可见且持续采样期间工作。隐藏网页、收起插件或进入日志助手后停止。不会读取逐台文件、在设备上添加任务或修改原始流量。</p>
    </div>
    <div class="panel tr-box">
      <div class="between">
        <div class="title">本地整机档案</div>
        <div class="row">
          <button type="button" data-tr="exportJson">备份 JSON</button>
          <button type="button" data-tr="chooseJson">从 JSON 恢复</button>
          <input type="file" accept=".json" data-tr="jsonFile" hidden>
        </div>
      </div>
      <p class="muted">仅包含整机快照、区间、时间和计算口径，不含设备身份、备注、旧表和预算。档案仅放在你选择的位置，下次需手动恢复。请选择澄流 JSON v1，文件不超过 128 KiB。</p>
      <p class="tr-small" data-tr="jsonMsg" role="status" hidden></p>
      <details class="tr2-help" data-tr="historyOptions">
        <summary>按日期查找记录或单独导出</summary>
        <div class="tr-box">
          <div class="tr2-controls">
            <label>按最近一条记录选择<select data-tr="historyPreset">
              <option value="all">全部日期</option><option value="today">记录末日</option>
              <option value="7">最后 7 天</option><option value="30">最后 30 天</option><option value="90">最后 90 天</option>
              <option value="month">末日所在月</option><option value="previous">上一个月</option><option value="custom">自选日期</option>
            </select></label>
            <label>开始日期<input type="date" data-tr="historyStart"></label>
            <label>结束日期<input type="date" data-tr="historyEnd"></label>
          </div>
          <p>快照按记录日，区间按结束日。下方“归档口径”只筛选区间。日期范围固定，新增记录后可重新选择。完整备份、上方导出和计算起止点不受筛选影响。</p>
          <div class="row">
            <button type="button" data-tr="historyExport">导出筛选结果 CSV</button>
            <button type="button" data-tr="historyReset">清除记录筛选</button>
          </div>
          <p class="tr-small" data-tr="historyMessage" role="status"></p>
        </div>
      </details>
    </div>
    <div class="panel tr-box">
      <div class="between"><span class="title" data-tr="pointsTitle"></span><button type="button" class="danger plain" data-tr="clearPoints">清空快照</button></div>
      <div data-tr="points" class="tr-table"></div>
    </div>
    <div class="panel tr-box">
      <div class="between">
        <span class="title" data-tr="archivesTitle"></span>
        <div class="row">
          <select data-tr="archiveFilter" aria-label="按归档口径筛选">
            <option value="all">全部口径</option>
            <option value="monthly">按本月</option>
            <option value="daily">按今日</option>
            <option value="cycle">按账期</option>
          </select>
          <button type="button" class="danger plain" data-tr="clearArchives">清空归档</button>
        </div>
      </div>
      <div class="tr-box" data-tr="chartBox" hidden>
        <p class="muted">显示筛选后最近结束的 5 个区间。横条只比较各段用量，区间可能重叠，不作相加。完整备份不受筛选影响。</p>
        <div data-tr="archiveBars" class="tr-archive-bars"></div>
      </div>
      <div data-tr="archives" class="tr-table"></div>
    </div>
  </div>
  <div class="stack" data-tr-screen="report" hidden>
    <div class="panel tr-box">
      <div class="between"><span class="title">从旧版报表看设备用量</span><span class="chip">历史数据</span></div>
      <p class="muted">选择旧流量监控插件导出的九列 CSV，或粘贴文字。本页分析，不上传。原名和地址不进入排名，设备号对应明细行序号。粘贴时原文可见，建议用脱敏副本。</p>
      <div class="row">
        <button type="button" class="primary" data-tr="choose">选择旧报表</button>
        <input type="file" accept=".csv,.txt" data-tr="file" hidden>
        <button type="button" data-tr="pasteToggle" aria-expanded="false">粘贴 CSV</button>
        <span class="muted">UTF-8 · 2 MiB 以内 · 最多 1,000 行设备</span>
      </div>
      <p data-tr="draftHint" class="hint" hidden>已收起输入框，重新展开可查看未提交草稿。</p>
      <div data-tr="paster" hidden>
        <textarea data-tr="paste" aria-label="粘贴旧版流量 CSV" maxlength="2097153" spellcheck="false" autocomplete="off" placeholder="只粘贴设备明细 CSV，勿粘贴诊断包或账户信息"></textarea>
        <div class="row"><button type="button" data-tr="parse" class="primary">分析并清空输入</button><button type="button" data-tr="discardPaste">清空输入</button></div>
      </div>
      <p class="tr-small" data-tr="importMsg" role="status"></p>
    </div>
    <div class="panel tr-box" data-tr="ranking" hidden>
      <div class="between">
        <span class="title">设备明细与排行</span>
        <select aria-label="报表统计范围" data-tr="scope"><option value="period">报表周期</option><option value="day">导出当日</option></select>
      </div>
      <div class="tr2-controls">
        <label>排序方式<select data-tr="csvOrder"><option value="total">用量最多</option><option value="up">上传最多</option><option value="down">下载最多</option><option value="id">编号顺序</option></select></label>
        <label>筛选设备<select data-tr="csvFilter"><option value="">全部设备</option><option value="used">用量大于零</option><option value="zero">用量为零</option><option value="merged">已合并的组</option></select></label>
        <label>查找<input data-tr="csvSearch" type="search" autocomplete="off" spellcheck="false" maxlength="64" placeholder="输入行号或本页备注"></label>
      </div>
      <div class="tr-summary between"><div><div class="tr-small" data-tr="rankCount"></div><strong data-tr="rankTotal"></strong></div><div class="tr-small" data-tr="rankTop"></div></div>
      <p class="muted">合计与占比只统计筛选结果，不含路由器自身和未归属量。合并与排除同时影响报表周期和导出当日。最多撤销 20 步分组操作，不撤销备注或筛选。重开即清除。</p>
      <div class="row">
        <button type="button" data-tr="csvSelect">勾选全部筛选结果</button>
        <button type="button" data-tr="merge">合并已选</button>
        <button type="button" data-tr="csvExclude">排除已选</button>
        <button type="button" data-tr="csvRestore" hidden>恢复已排除</button>
        <button type="button" data-tr="uncheck" class="plain" hidden>取消勾选</button>
        <button type="button" data-tr="undo">撤销合并</button>
        <button type="button" data-tr="exportRank">匿名导出 CSV</button>
        <button type="button" data-tr="copyRank">复制匿名 CSV</button>
        <button type="button" data-tr="clearRank" class="plain danger">移除报表</button>
      </div>
      <div class="tr-box" data-tr="rankText" hidden></div>
      <div class="between tr-pages" data-tr="pages" hidden>
        <span class="tr-small" data-tr="pageStatus" role="status"></span>
        <div class="row"><button type="button" data-tr="previous">上一页</button><button type="button" data-tr="next">下一页</button></div>
      </div>
      <div data-tr="rankRows" class="tr-rankRows"></div>
    </div>
    <div data-tr="rankHint" class="hint">这里读取旧 CSV。已有引擎文件或 JSON，请到“逐台分析”。没有旧表时，可用“快照与归档”记录整机用量。</div>
  </div>
  <div class="panel tr-help" data-tr-screen="scope" hidden>
    <h3 class="title">免 Root 功能范围</h3>
    ${limitMarkup}
    <dl>
      <dt>整机监控、概览与刷新</dt><dd>随宿主提供的网速、台数和累计量显示。采样间隔在插件设置中调整。未登录、字段缺失或宿主暂停刷新时，无法保证数据新鲜。</dd>
      <dt>接入设备与整机日账</dt><dd>确认后单次查询 UFI 已有接入清单或整机蜂窝日账。名称和地址默认隐藏，差异依赖稳定的硬件地址。整机日账不能推算每台流量。</dd>
      <dt>逐台分析、归属、排行与趋势</dt><dd>支持旧 CSV 和已有 JSON。引擎文件中的速率、连接数和地址只代表采样时刻。同包文件须经明确授权，以普通应用权限读取，结果可能被 UFI 记录。建议用本地副本。缺少旧引擎产物时，逐台计量和单台无线信号暂不支持。备注、合并和排除仅影响本页。</dd>
      <dt>历史归档、清除流量与数据文件</dt><dd>支持整机手动和本页自动归档、口径筛选、JSON 备份与恢复。导出的 CSV 仅供查阅。不改旧服务与设备计数，不做后台归档、回填、跨设备同步或区间扣除。</dd>
      <dt>限速与诊断</dt><dd>上方工具只核对旧值和模拟耗时。预算只提醒。设备限速、IPv6 限速和规则诊断依赖系统权限，暂不支持。可在终端应用内设置自身下载限速。</dd>
      <dt>查看旧版本机偏好</dt>
      <dd>核对旧版在这个浏览器、这个站点保存的刷新间隔、保留天数、归档时刻与 IPv6 偏好。旧值可能与设备实际状态不同。只读展示，不会沿用或开启任何任务。
        <div class="row"><button type="button" data-tr="readOldPrefs">查看旧版本机偏好</button>
          <button type="button" class="plain" data-tr="hideOldPrefs" hidden>收起偏好</button>
        </div>
        <p class="tr-small" data-tr="oldPrefsState" role="status"></p>
        <div class="tr-table" data-tr="oldPrefsRows" hidden></div>
      </dd>
      <dt>旧 09 日志</dt><dd>在本插件的日志助手中分析已有日志。请勿打开含完整设备信息的诊断包。<div class="row"><button type="button" data-tr="localLogs">查看本地日志</button></div></dd>
      <dt>引擎、日志、诊断包与卸载</dt><dd>不接管旧进程。引擎安装、启停、权限修复、守护、自启、版本检查、日志及诊断包采集和旧插件卸载均不提供。移除本页不会停用旧引擎。</dd>
    </dl>
  </div>
</div>`;

export function trSeries(history) {
  const items = Array.isArray(history) ? history.slice(-60) : [];
  const top = Math.max(0, ...items.map(p => Math.max(trRead(p?.rx) || 0, trRead(p?.tx) || 0)));
  const max = top || 1;
  let longest = 0;
  function draw(field) {
    let stroke = '', fill = '', first = 0, last = 0, len = 0;
    function finish() {
      if (len) fill += 'L' + last + ' 122L' + first + ' 122Z';
      len = 0;
    }
    items.forEach((p, index) => {
      if (!trValid(p?.[field])) { finish(); return; }
      const x = (440 * index / Math.max(1,items.length - 1)).toFixed(2);
      const y = (122 - p[field] / max * 115).toFixed(2);
      if (!len) first = x;
      last = x;
      const line = (len++ ? 'L' : 'M') + x + ' ' + y;
      longest = Math.max(longest, len);
      stroke += line;
      fill += line;
    });
    finish();
    return { stroke, fill };
  }
  const rx = draw('rx'), tx = draw('tx');
  return { rx, tx, top, ready: longest >= 2, count: items.length,
    start: trRead(items[0]?.time), end: trRead(items[items.length - 1]?.time) };
}

function trTable(container, labels, rows, empty) {
  if (!rows.length) { container.textContent = empty; return; }
  const table = document.createElement('table');
  const header = table.createTHead().insertRow();
  for (const label of labels) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    header.append(th);
  }
  const body = table.createTBody();
  rows.forEach(row => {
    const tr = body.insertRow();
    row.forEach(text => { tr.insertCell().textContent = text; });
  });
  container.replaceChildren(table);
}

export function mountTraffic(root, kit) {
  root.innerHTML = trMarkup;
  let latest = trPoint(null), alive = true, pending = false;
  let revision = 0, reading = '', activeView = '';
  let points = [], archived = [], devs = [], excluded = [], csvRows = [], undo = [];
  let auto = null, autoMessage = '';
  let historyStart = '', historyEnd = '', invalidHistory = false;
  let page = 0;
  const selected = new Set();
  const nodes = Object.fromEntries([...root.querySelectorAll('[data-tr]')].map(el => [el.dataset.tr,el]));
  const put = (key, value) => {
    const text = String(value);
    if (nodes[key].textContent !== text) nodes[key].textContent = text;
  };
  const viewButtons = [...root.querySelectorAll('[data-tr-view]')];
  const screens = [...root.querySelectorAll('[data-tr-screen]')];
  const extras = mountTrafficExtras(root, kit, trFormat, trStamp, view);
  const limits = mountTrafficLimits(root,kit);
  function showPaster(open) {
    nodes.paster.hidden = !open;
    nodes.draftHint.hidden = open || !nodes.paste.value;
    nodes.pasteToggle.setAttribute('aria-expanded', String(open));
    put('pasteToggle', open ? '收起输入框' : nodes.paste.value ? '展开草稿' : '粘贴 CSV');
  }
  function conceal(reason) {
    revision++;
    pending = false;
    clearAnonymous(nodes.rankText);
    extras?.conceal();
    limits?.conceal();
    if (auto && !['mode', 'dialog', 'section'].includes(reason)) stopAuto('页面已隐藏或离开，自动归档已停止。记录仍在本页。');
    if (reading === 'csv') importMsg('已取消未完成的文件读取。如需分析，请重新选择文件。');
    if (reading === 'json') jsonMsg('已取消未完成的恢复，本页记录未变。');
    reading = '';
    showPaster(false);
  }
  function view(name) {
    if (name !== activeView) conceal('section');
    activeView = name;
    extras?.show(name);
    screens.forEach(el => { el.hidden = el.dataset.trScreen !== name; });
    viewButtons.forEach(el => el.setAttribute('aria-pressed', String(el.dataset.trView === name)));
  }
  viewButtons.forEach(el => el.addEventListener('click', () => view(el.dataset.trView)));
  function action(name, fn) {
    nodes[name].addEventListener('click', async () => {
      if (!alive || pending) return;
      const mark = revision;
      pending = true;
      try { await fn(); }
      catch { if (alive && revision === mark) kit.toast('操作没有完成，请检查浏览器的文件和存储权限。', 'warn'); }
      finally { if (revision === mark) pending = false; }
    });
  }
  action('localLogs', () => kit.openLogs());
  action('hideOldPrefs', () => {
    nodes.oldPrefsRows.replaceChildren();
    nodes.oldPrefsRows.hidden = nodes.hideOldPrefs.hidden = true;
    put('oldPrefsState','');
  });
  action('readOldPrefs', async () => {
    const demo = kit.simulation === true;
    const title = demo ? '查看演示旧偏好？' : '查看当前浏览器的旧偏好？';
    const message = demo ? '仅展示模拟器给出的虚构旧偏好，不访问真实浏览器记录。' :
      '只读取本站旧流量插件的两项本地设置，显示有效的采样、保留期限、归档和 IPv6 偏好。不读取客户端编号、姓名或错误队列，不会写回。';
    const mark = revision;
    if (!await confirm(title,message,'查看一次') || !alive || mark !== revision || activeView !== 'scope' ||
      document.hidden || root.closest('[hidden]')) return;
    let result;
    try {
      const values = demo ? kit.trafficPrefsDemo : {
        settings:window.localStorage.getItem('kano_traffic_settings'),
        ipv6:window.localStorage.getItem('kano_traffic_ipv6_settings')
      };
      result = trafficPreferences(values?.settings,values?.ipv6);
    } catch {
      put('oldPrefsState','浏览器不允许读取本站存储。未更改任何设置。' + (nodes.oldPrefsRows.hidden ? '' : '下表仍是上次读取的偏好。'));
      return;
    }
    nodes.oldPrefsRows.hidden = nodes.hideOldPrefs.hidden = !result.rows.length;
    trTable(nodes.oldPrefsRows,['旧版选项','本地偏好'],result.rows,'');
    put('oldPrefsState',(demo ? '演示数据 · ' : '') + (result.rows.length ?
      '以下仅为旧浏览器偏好，不代表当前运行状态。' : '未找到可用的旧版偏好。') + (result.invalid ? '已忽略无效设置。' : ''));
  });
  async function confirm(title, body, label) {
    const mark = revision;
    return !!(await kit.confirm(title, body, label)) && alive && revision === mark;
  }
  async function download(name, body, content) {
    if (await confirm('导出本地 CSV？', body + ' 文件仅供查阅，不能导入恢复。', '导出 CSV')) {
      const ok = kit.download(name, content, 'text/csv;charset=utf-8');
      if (ok === false) kit.toast('下载未能发起。记录仍保留在本页。', 'warn');
    }
  }
  function repaintBudget() {
    const amount = latest.monthly;
    const status = trMonthStatus(latest);
    const alert = trMonthAlert[status] || '';
    put('monthWarning',alert);
    nodes.monthWarning.hidden = !alert;
    nodes.month.classList.toggle('tr-warn',!!alert);
    const limit = trRead(kit.prefs().budget) || 0;
    const ratio = limit && status === 'reported' ? amount / (limit * trGiB) : null;
    const budget = limit + ' GiB';
    let percent, detail;
    if (alert) {
      percent = status === 'conflict' ? '冲突' : '待核实';
      detail = (limit ? '预算 ' + budget + ' · ' : '') + '月读数待核实，估算暂停。';
    }
    else if (!limit) { percent = '未设置'; detail = '按月设个提醒，随时看余量。'; }
    else if (amount == null) { percent = '—'; detail = '预算 ' + budget + ' · 等待月用量'; }
    else {
      percent = ratio > 9.99 ? '>999%' : ratio < 0.01 ? '<1%' : (ratio < 1 ? Math.floor(ratio * 100) : Math.round(ratio * 100)) + '%';
      detail = '预算 ' + budget + ' · ' + (ratio === 1 ? '已达预算' : ratio > 1 ?
        '超出 ' + trFormat(amount - limit * trGiB) :
        (ratio >= 0.8 ? '已用八成以上，剩余 ' : '剩余 ') + trFormat(limit * trGiB - amount));
    }
    put('percent', percent);
    put('budgetState', detail);
    nodes.ring.setAttribute('stroke-dasharray', Math.min(100, (ratio || 0) * 100) + ' 100');
    nodes.ring.classList.toggle('tr-warn', ratio != null && ratio >= 0.8);
    nodes.budgetState.classList.toggle('tr-warn', !!alert || ratio != null && ratio >= 0.8);
    nodes.percent.classList.toggle('tr-warn',!!alert);
  }
  nodes.budget.value = String(kit.prefs().budget || 0);
  action('apply', () => {
    let value;
    try { value = trBudget(nodes.budget.value); }
    catch (e) { kit.toast(e.message, 'warn'); nodes.budget.focus(); return; }
    kit.save({ budget: value });
    nodes.budget.value = String(value);
    repaintBudget();
    kit.toast(value ? '月预算已设置，仅在这里提醒。' : '已取消月预算提醒。', 'ok');
  });
  const getInterval = () => {
    const from = Number(nodes.from.value), to = Number(nodes.to.value), field = nodes.field.value;
    if (field === 'monthly' && (trMonthStatus(latest) === 'conflict' ||
        points.slice(from,to+1).some(p => trMonthStatus(p) === 'conflict'))) return { reason:trConflictReason };
    const result = trDiff(points[from], points[to], field);
    if (!result.reason) {
      for (let i = from + 1; i <= to; i++) {
        const step = trDiff(points[i - 1], points[i], field);
        if (step.reason) return { reason: '区间中有计数回落、缺项或口径改变。' };
      }
    }
    return result;
  };
  function intervalUI() {
    const result = getInterval();
    const duplicate = archived.some(r => r.from === result.from && r.to === result.to && r.field === result.field);
    const uncertain = result.field === 'monthly' && points.some(p =>
      p.time >= result.from && p.time <= result.to && trMonthStatus(p) === 'zero');
    put('difference', result.reason || trFormat(result.bytes) + (uncertain ? '（含零读数，需核实）' : ''));
    put('archive', duplicate ? '已归档' : archived.length >= trPointLimit ? '归档已满' : '归档区间');
    nodes.archive.disabled = !!result.reason || duplicate || archived.length >= trPointLimit;
  }
  function historySlice() {
    return trHistorySlice(points,archived,nodes.archiveFilter.value || 'all',historyStart,historyEnd);
  }
  function resetHistoryFilter() {
    historyStart = historyEnd = '';
    invalidHistory = false;
    nodes.historyStart.value = nodes.historyEnd.value = '';
    nodes.historyPreset.value = nodes.archiveFilter.value = 'all';
  }
  function paintPoints() {
    const filtered = historySlice().points;
    put('pointsTitle', '整机快照 · ' + filtered.length + (historyStart || historyEnd ? ' / ' + points.length : ''));
    trTable(nodes.points, ['记录时间', '本月', '今日', '账期'],
      filtered.reverse().map(p => [trStamp(p.time), trFormat(p.monthly) + monthLabel(p), trFormat(p.daily), trFormat(p.cycle)]),
      points.length ? '没有匹配日期，请清除记录筛选。' : '尚无记录。保存两次不同时间的用量，就能计算区间。');
  }
  function applyHistoryFilter() {
    try {
      trHistorySlice([],[], 'all',nodes.historyStart.value,nodes.historyEnd.value);
      historyStart = nodes.historyStart.value;
      historyEnd = nodes.historyEnd.value;
      invalidHistory = false;
    } catch { invalidHistory = true; }
    paintPoints();
    paintArchives();
  }
  nodes.historyPreset.addEventListener('change', () => {
    const preset = nodes.historyPreset.value;
    if (preset === 'custom') return;
    const last = Math.max(0,...points.map(p=>p.time),...archived.map(a=>a.to));
    const { start, end } = preset === 'all' ? {start:'',end:''} : datePreset(preset,localDay(last || Date.now()));
    nodes.historyStart.value = start;
    nodes.historyEnd.value = end;
    applyHistoryFilter();
  });
  for (const key of ['historyStart','historyEnd']) nodes[key].addEventListener('change', () => {
    nodes.historyPreset.value = 'custom';
    applyHistoryFilter();
  });
  action('historyReset', () => {
    resetHistoryFilter();
    paintPoints();
    paintArchives();
  });
  action('historyExport', () => {
    if (invalidHistory) return;
    const rows = historySlice();
    return download('traffic-filtered.csv', '只导出当前日期范围内 ' + rows.points.length + ' 条快照、' +
      rows.archived.length + ' 个匹配口径的区间，包含时间和用量。', trLogCsv(rows.points,rows.archived));
  });
  function paintArchives() {
    if (!archived.length) nodes.archiveFilter.value = 'all';
    const filter = nodes.archiveFilter.value || 'all';
    const result = historySlice(), visible = result.archived;
    const active = !!(historyStart || historyEnd || filter !== 'all');
    put('historyMessage', invalidHistory ? '日期范围无效，保留上次筛选。' :
      '筛选到 ' + result.points.length + ' 条快照、' + visible.length + ' 个区间。' + (active ? '' : '可按日期或下方口径筛选。'));
    nodes.historyMessage.classList.toggle('tr-warn',invalidHistory);
    nodes.historyExport.disabled = invalidHistory || !result.points.length && !visible.length;
    nodes.historyReset.disabled = !active && !invalidHistory && nodes.historyPreset.value !== 'custom';
    const bars = visible.slice(0,5);
    const peak = Math.max(1,...bars.map(a => a.bytes));
    nodes.archiveFilter.disabled = !archived.length;
    nodes.chartBox.hidden = bars.length === 0;
    nodes.archiveBars.replaceChildren();
    for (const entry of bars) {
      const bar = document.createElement('div');
      const head = document.createElement('div');
      head.className = 'between';
      const label = document.createElement('span');
      label.className = 'tr-small';
      label.textContent = trNames[entry.field] + ' · ' + trStamp(entry.from) + ' 至 ' + trStamp(entry.to);
      const value = document.createElement('strong');
      value.textContent = trFormat(entry.bytes);
      head.append(label,value);
      const track = document.createElement('div');
      track.className = 'tr-bar';
      const fill = document.createElement('div');
      fill.style.width = (entry.bytes * 100 / peak).toFixed(2) + '%';
      track.append(fill);
      bar.append(head,track);
      nodes.archiveBars.append(bar);
    }
    put('archivesTitle', '已归档 · ' + visible.length + (active ? ' / ' + archived.length : ''));
    trTable(nodes.archives, ['起点', '终点', '口径', '用量'],
      visible.map(r => [trStamp(r.from), trStamp(r.to), trNames[r.field], trFormat(r.bytes)]),
      archived.length ? '这个日期或口径没有区间，请清除记录筛选。' : '选好两次快照，就能保存它们的用量差值。');
  }
  nodes.archiveFilter.addEventListener('change',paintArchives);
  function archiveUI() {
    paintArchives();
    nodes.clearArchives.disabled = !archived.length;
    nodes.exportLog.disabled = !points.length && !archived.length;
    nodes.exportJson.disabled = nodes.exportLog.disabled;
    intervalUI();
    autoUI();
  }
  function pointsUI() {
    paintPoints();
    nodes.clearPoints.disabled = !points.length;
    for (const control of [nodes.from, nodes.to]) {
      control.replaceChildren();
      points.forEach((p,i) => {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = trStamp(p.time);
        control.append(opt);
      });
      control.disabled = points.length < 2;
    }
    nodes.from.value = String(Math.max(0,points.length - 2));
    nodes.to.value = String(points.length - 1);
    nodes.field.disabled = points.length < 2;
    archiveUI();
    captureUI();
  }
  function captureUI() {
    const conflicts = points.filter(p => trMonthStatus(p) === 'conflict').length;
    const zeros = points.filter(p => trMonthStatus(p) === 'zero').length;
    const caution = [trMonthAlert[trMonthStatus(latest)] || '',
      conflicts ? '已保留 ' + conflicts + ' 条冲突快照。含这些快照的区间不可按本月归档。' : '',
      zeros ? '有 ' + zeros + ' 条月读数为零的快照待核实，统计权限不足也会报告零值。' : ''].filter(Boolean).join(' ');
    put('historyMonthWarning',caution);
    nodes.historyMonthWarning.hidden = !caution;
    const possible = trValidTime(latest.time,Date.now()) && trField.some(k => latest[k] != null);
    const same = points.length && latest.time <= points[points.length - 1].time;
    const full = points.length >= trPointLimit;
    const msg = full ? '快照已满，请先导出再清空。' : !possible ? '请等待有效采样时间与整机累计用量。' :
      same ? '已记录这次采样，等待新的时间点。' :
      '将记录 ' + trTime(latest.time) + ' 的累计读数。';
    nodes.capture.disabled = nodes.captureHistory.disabled = !!(full || !possible || same);
    nodes.capture.title = msg;
    put('counterState', msg);
    put('capture', full ? '快照已满' : !possible ? '等待累计读数' : same ? '本次已记录' : '记录一次用量');
    autoUI();
  }
  function autoKind() { return nodes.autoMode.value || 'period'; }
  function planned(at) {
    const day = /^\d{1,2}$/.test(nodes.monthDate.value) ? Number(nodes.monthDate.value) : 0;
    return clockPlan(at, autoKind(), nodes.dayClock.value, nodes.monthClock.value, day);
  }
  function nextDue(plans) { return trStamp(Math.min(...plans.map(p => p.next))); }
  function autoReason() {
    if (autoKind() !== 'period') {
      if (points.length >= trPointLimit) return '快照已满，请先备份并清空。';
      if (!trValidTime(latest.time, Date.now()) || !trField.some(k => latest[k] != null)) return '等待有效整机累计读数。';
      if (points.length && latest.time < points[points.length - 1].time) return '请先核对采样时间和已有记录。';
      try { planned(latest.time); } catch { return '请选择有效的本地时刻和每月日期（1 到 31）。'; }
      return '';
    }
    const field = nodes.autoField.value;
    if (!trField.includes(field) || ![1,5,15,60].includes(Number(nodes.autoInterval.value))) return '请选择计算口径和间隔。';
    if (points.length > trPointLimit - 2 || archived.length >= trPointLimit) return '至少要留出两条快照和一个归档位置。请先备份。';
    if (!trValidTime(latest.time, Date.now()) || latest[field] == null) return '等待有效的' + trNames[field] + '读数。';
    if (field === 'monthly' && trMonthStatus(latest) === 'conflict') return trConflictReason;
    if (field === 'cycle') {
      if (!latest.cycleId) return '缺少账期起止日，请改用其他口径。';
      const [a,b] = latest.cycleId.split(' ~ '), now = localDay(latest.time);
      if (now < a || now > b) return '采样日期不在已报告的账期内，请核对时区或另选口径。';
    }
    if (points.length && latest.time <= points[points.length - 1].time) return '请等待新的整机采样时间。';
    return '';
  }
  function autoUI() {
    const reason = auto ? '' : autoReason();
    const mode = autoKind(), calendar = mode !== 'period';
    for (const key of ['autoMode','autoInterval','autoField','dayClock','monthDate','monthClock']) nodes[key].disabled = !!auto;
    nodes.intervalBox.hidden = nodes.autoFieldBox.hidden = calendar;
    nodes.dayClockBox.hidden = mode !== 'daily' && mode !== 'both';
    nodes.monthDateBox.hidden = nodes.monthClockBox.hidden = mode !== 'monthly' && mode !== 'both';
    put('autoHelp', calendar ?
      '按浏览器本地时间，在所选时刻后的第一份可用读数到来时保存快照。同一时间只记一次，短月自动选月末。只保留实际读数，无法补录错过的日期，也不推算整日或整月用量。' :
      '立即保存起点，随后按已有整机读数记录相邻区间。计数回落、跨过统计边界或缺少读数时停止。');
    nodes.autoToggle.disabled = !auto && !!reason;
    put('autoToggle', calendar ? auto ? '停止定时快照' : '开启定时快照' : auto ? '停止自动归档' : '开始自动归档');
    put('autoStatus', auto ? '已开启 · ' + (auto.plans ? '定时快照' : trNames[auto.field]) : '已关闭');
    put('autoNotice', auto?.plans ? '下次计划 ' + nextDue(auto.plans) + '。' + auto.notice : auto ?
      '起点 ' + trTime(auto.base.time) + '，最早在 ' + trTime(auto.base.time + auto.every) + ' 后的下一次读数归档。' :
      [autoMessage, reason].filter(Boolean).join(' '));
  }
  function stopAuto(reason) {
    auto = null;
    autoMessage = reason;
    autoUI();
  }
  function autoSample() {
    if (!auto) return;
    if (document.hidden || root.closest('[hidden]')) { stopAuto('页面已隐藏，自动归档已停止。'); return; }
    if (!trValidTime(latest.time, Date.now()) || !trField.some(k => latest[k] != null)) { stopAuto('缺少有效整机读数，已停止。'); return; }
    if (auto.field === 'monthly' && trMonthStatus(latest) === 'conflict') { stopAuto('已停止。' + trConflictReason); return; }
    if (latest.time === auto.previous.time) return;
    if (latest.time < auto.previous.time) { stopAuto('采样时钟回退，已停止。'); return; }
    if (auto.plans) {
      if (pending) return;
      auto.previous = latest;
      const step = clockStep(auto.plans, latest.time);
      auto.plans = step.next;
      if (step.missed) auto.notice = '已跳过错过的日期，不补填读数。';
      if (!step.due) return;
      if (points.length >= trPointLimit) { stopAuto('快照已满，定时快照已停止。'); return; }
      if (points.length && latest.time <= points[points.length - 1].time) return;
      points.push({ ...latest });
      auto.notice = '上次记录 ' + trStamp(latest.time) + '。' + (step.due > 1 ? '两个计划共用此次快照。' : '');
      pointsUI();
      if (points.length >= trPointLimit) stopAuto('快照已满，定时快照已停止。');
      return;
    }
    const step = trDiff(auto.previous, latest, auto.field);
    if (step.reason) { stopAuto('已停止。' + step.reason); return; }
    auto.previous = latest;
    if (pending || latest.time - auto.base.time < auto.every) return;
    if (points.length >= trPointLimit || archived.length >= trPointLimit) { stopAuto('容量已满，自动归档已停止。'); return; }
    const next = trDiff(auto.base, latest, auto.field);
    if (next.reason) { stopAuto('已停止。' + next.reason); return; }
    points.push({ ...latest });
    archived.push(next);
    auto.base = latest;
    if (nodes.archiveFilter.value !== auto.field) nodes.archiveFilter.value = 'all';
    pointsUI();
    if (points.length >= trPointLimit || archived.length >= trPointLimit) stopAuto('容量已满，自动归档已停止。');
  }
  for (const key of ['autoMode','autoField','autoInterval','dayClock','monthDate','monthClock']) {
    nodes[key].addEventListener('change',() => { if (!auto) autoMessage = ''; autoUI(); });
    nodes[key].addEventListener('input',autoUI);
  }
  action('autoToggle', async () => {
    if (auto) { stopAuto('已停止自动归档，现有记录保留。'); return; }
    if (autoReason()) return;
    if (autoKind() !== 'period') {
      const initial = planned(latest.time);
      const label = initial.map(p => (p.day ? '每月 ' + p.day + ' 日（不足时按月末）' : '每日') + ' ' + p.clock).join('、');
      if (!await confirm('开启本页定时快照？', '计划 ' + label + '。预计下次 ' + nextDue(initial) +
        '。只使用网页中可见的实际读数，不在设备后台执行。关闭或隐藏后停止。', '开始记录')) return;
      if (autoReason() || autoKind() === 'period') return;
      const plans = planned(latest.time);
      if (plans.length !== initial.length || plans.some((p,i) => p.clock !== initial[i].clock || p.day !== initial[i].day)) return;
      auto = { plans, previous:latest, notice:'' };
      autoUI();
      return;
    }
    const minutes = Number(nodes.autoInterval.value), field = nodes.autoField.value;
    if (!await confirm('开启本页自动归档？', '立即保存一次快照，此后按' + trNames[field] + '口径，每隔约 ' +
        minutes + ' 分钟保存相邻区间。仅在网页打开、插件可见且有新读数时工作。切卡或换机前请停止。', '开始记录')) return;
    if (autoReason() || field !== nodes.autoField.value || minutes !== Number(nodes.autoInterval.value)) return;
    points.push({ ...latest });
    auto = { field, every: minutes * 60000, base: latest, previous: latest };
    pointsUI();
  });
  function capture() {
    if (nodes.capture.disabled) return;
    points.push({ ...latest });
    pointsUI();
    if (auto && points.length >= trPointLimit) stopAuto('快照已满，自动归档已停止。');
    view('history');
    kit.toast('快照已记录，只保留在本页。', 'ok');
  }
  action('capture', capture);
  action('captureHistory', capture);
  for (const k of ['from','to','field']) nodes[k].addEventListener('change',intervalUI);
  action('archive', () => {
    const r = getInterval();
    if (r.reason || nodes.archive.disabled) return;
    archived.push(r);
    if (auto && !auto.plans && archived.length >= trPointLimit) stopAuto('归档已满，自动归档已停止。');
    if (nodes.archiveFilter.value !== r.field) nodes.archiveFilter.value = 'all';
    archiveUI();
    kit.toast('已在本页归档区间，不影响原计数。', 'ok');
  });
  action('clearPoints', async () => {
    if (!await confirm('清空本页快照？', '删除本页 ' + points.length + ' 条快照，含被筛选隐藏的记录，不可撤销。已归档的区间仍保留。' + (auto ? '将停止本页自动归档。' : ''), '清空快照')) return;
    if (auto) stopAuto('清空后已停止自动归档。');
    points = [];
    pointsUI();
  });
  action('clearArchives', async () => {
    if (!await confirm('清空本页全部归档？', '删除本页 ' + archived.length + ' 个区间，含筛选隐藏的区间，不可撤销。整机快照仍保留。' + (auto ? '将停止本页自动归档。' : ''), '清空归档')) return;
    if (auto) stopAuto('清空后已停止自动归档。');
    archived = [];
    archiveUI();
  });
  action('exportLog', () => download('traffic-snapshots.csv', '包含本地采样时间、整机累计字节和各归档区间。', trLogCsv(points,archived)));
  function jsonMsg(msg, bad = false) {
    nodes.jsonMsg.hidden = false;
    nodes.jsonMsg.classList.toggle('tr-warn', bad);
    put('jsonMsg',msg);
  }
  action('exportJson', async () => {
    let body;
    try { body = trArchiveJson(points,archived); }
    catch { jsonMsg('无法生成档案。请检查时间和快照口径，原记录保留。',true); return; }
    const count = points.length + ' 条快照、' + archived.length + ' 个区间';
    if (!await confirm('备份整机档案？', '共 ' + count + '。含本页采样时间和用量，请私密保管。此档案可在下次打开后手动恢复。', '下载 JSON')) return;
    const ok = kit.download('qingliu-traffic-v1.json',body,'application/json;charset=utf-8');
    if (ok === false) jsonMsg('下载未能发起，所有记录仍在本页。',true);
    else jsonMsg('请在浏览器下载记录中核对 JSON 档案。确认保存后再关页。');
  });
  action('chooseJson', () => nodes.jsonFile.click());
  nodes.jsonFile.addEventListener('change',async () => {
    const file = nodes.jsonFile.files?.[0];
    nodes.jsonFile.value = '';
    if (!file || !alive || pending || activeView !== 'history' || root.closest('[hidden]') || document.hidden) return;
    if (!/\.json$/i.test(file.name) || !file.size || file.size > trJsonMax) {
      jsonMsg('请选择 128 KiB 以内的澄流 .json 文件。CSV 不能用于恢复。',true);
      return;
    }
    const mark = revision;
    pending = true;
    reading = 'json';
    jsonMsg('正在本地校验档案…');
    try {
      const text = await file.text();
      if (!alive || mark !== revision) return;
      let data;
      try { data = trRestoreArchive(text); }
      catch (error) { jsonMsg(error.message + ' 本页记录未变。',true); return; }
      const dates = [...data.points.map(pt => pt.time), ...data.archived.flatMap(a => [a.from,a.to])];
      const summary = '将恢复 ' + data.points.length + ' 条快照、' + data.archived.length + ' 个区间，时间范围 ' +
        trStamp(Math.min(...dates)) + ' 至 ' + trStamp(Math.max(...dates)) + '。';
      const warning = points.length + archived.length > 0 ?
        '将覆盖本页 ' + points.length + ' 条快照和 ' + archived.length + ' 个区间，无法撤销。如需保留，请先取消并备份。' : '';
      const approved = await confirm('恢复整机档案到本页？', summary + warning +
        '档案无设备标识。请确认来源与卡号一致。预算和旧表分析不会更改。' + (auto ? '将停止本页自动归档。' : ''), '确认恢复');
      if (!alive || mark !== revision) return;
      if (!approved) { jsonMsg('已取消恢复，本页记录未变。'); return; }
      if (auto) stopAuto('恢复档案后已停止自动归档。');
      points = data.points;
      archived = data.archived;
      resetHistoryFilter();
      pointsUI();
      jsonMsg('已恢复至本页，未写入设备。刷新或关闭页面会清除记录。');
    } catch { if (alive && mark === revision) jsonMsg('档案读取失败，请核对文件并重试。',true); }
    finally { if (mark === revision) { pending = false; reading = ''; } }
  });

  function selectionUI() {
    put('merge', selected.size ? '合并已选 (' + selected.size + ')' : '合并已选');
    nodes.merge.disabled = selected.size < 2;
    nodes.csvSelect.disabled = !csvRows.length || selected.size === csvRows.length;
    nodes.csvExclude.disabled = !selected.size;
    nodes.csvRestore.hidden = excluded.length === 0;
    put('csvRestore', '恢复已排除 (' + excluded.length + ')');
    nodes.exportRank.disabled = !csvRows.length;
    nodes.copyRank.disabled = !csvRows.length;
    nodes.uncheck.hidden = !selected.size;
    nodes.undo.disabled = !undo.length;
    put('undo', undo.length ? '撤销' + undo[undo.length - 1].type : '撤销合并');
  }
  function rankUI(nextPage = 0) {
    clearAnonymous(nodes.rankText);
    nodes.ranking.hidden = !devs.length && !excluded.length;
    nodes.rankHint.hidden = !nodes.ranking.hidden;
    const day = nodes.scope.value === 'day';
    const order = nodes.csvOrder.value;
    const { records, total } = trCsvView(devs,day,nodes.csvFilter.value,nodes.csvSearch.value,order);
    csvRows = records.map(r => r.item);
    const validRows = new Set(csvRows.map(r => r.id));
    for (const id of selected) if (!validRows.has(id)) selected.delete(id);
    put('rankCount', (day ? '导出当日' : '报表周期') + ' · ' + records.length + ' 组设备合计');
    put('rankTotal', records.length ? trFormat(total) : '—');
    put('rankTop', total ? '最大用量占比 ' + (Math.max(...records.map(r => r.total)) * 100 / total).toFixed(1) + '%' : records.length ? '无流量' : '无匹配结果');
    const pageCount = Math.max(1,Math.ceil(records.length / trPageSize));
    page = Math.max(0, Math.min(nextPage, pageCount - 1));
    const start = page * trPageSize;
    nodes.pages.hidden = pageCount <= 1;
    nodes.previous.disabled = page === 0;
    nodes.next.disabled = page >= pageCount - 1;
    put('pageStatus', '第 ' + (page + 1) + ' / ' + pageCount + ' 页 · 勾选跨页保留');
    const frag = document.createDocumentFragment();
    records.slice(start, start + trPageSize).forEach(({ item, up, down, total: bytes }, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'tr-device';
      const checkLabel = document.createElement('label');
      checkLabel.className = 'tr-choice';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = selected.has(item.id);
      cb.addEventListener('change', () => {
        if (cb.checked) selected.add(item.id); else selected.delete(item.id);
        selectionUI();
      });
      const source = item.ids.length === 1 ? '设备 ' + trPad(item.id) : '组 ' + trPad(item.id) + ' · ' + item.ids.length + ' 行';
      checkLabel.append(cb, document.createTextNode(source));
      const name = document.createElement('input');
      name.className = 'tr-note';
      name.type = 'text';
      name.autocomplete = 'off';
      name.spellcheck = false;
      name.maxLength = 24;
      name.placeholder = '备注（本页）';
      name.setAttribute('aria-label', source + ' 备注');
      name.value = item.note;
      name.addEventListener('input', () => { item.note = name.value.slice(0,24); });
      const body = document.createElement('div');
      body.className = 'tr-dev-body';
      const bar = document.createElement('div');
      bar.className = 'tr-bar';
      const fill = document.createElement('div');
      const percent = total ? bytes * 100 / total : 0;
      fill.style.width = percent.toFixed(2) + '%';
      bar.append(fill);
      const values = document.createElement('div');
      values.className = 'between';
      const rank = document.createElement('span');
      rank.textContent = '第 ' + (start + idx + 1) + (order === 'id' ? ' 行' : ' 名');
      const usage = document.createElement('strong');
      usage.textContent = trFormat(bytes) + ' · ' + percent.toFixed(1) + '%';
      values.append(rank,usage);
      const small = document.createElement('div');
      small.className = 'tr-small';
      small.textContent = '下载 ' + trFormat(down) + ' · 上传 ' + trFormat(up);
      body.append(values,bar,small);
      if (item.ids.length > 1) {
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = '查看原表行号';
        details.append(summary,document.createTextNode(item.ids.join('、')));
        body.append(details);
      }
      wrap.append(checkLabel,body,name);
      frag.append(wrap);
    });
    nodes.rankRows.replaceChildren(frag);
    if (!records.length) nodes.rankRows.textContent = '没有筛选结果。可清除筛选或恢复已排除的设备。';
    nodes.rankRows.scrollTop = 0;
    selectionUI();
  }
  function csvFilters() {
    nodes.scope.value = 'period';
    nodes.csvFilter.value = '';
    nodes.csvOrder.value = 'total';
    nodes.csvSearch.value = '';
    selected.clear();
  }
  for (const id of ['scope','csvFilter']) nodes[id].addEventListener('change',() => { selected.clear(); rankUI(); });
  nodes.csvOrder.addEventListener('change',() => rankUI());
  nodes.csvSearch.addEventListener('input',() => { selected.clear(); rankUI(); });
  action('csvSelect', () => { csvRows.forEach(r => selected.add(r.id)); rankUI(page); });
  action('previous', () => rankUI(page - 1));
  action('next', () => rankUI(page + 1));
  action('uncheck', () => {
    selected.clear();
    nodes.rankRows.querySelectorAll('input[type="checkbox"]').forEach(box => { box.checked = false; });
    selectionUI();
  });
  function importMsg(text,error=false) {
    nodes.importMsg.classList.toggle('tr-warn',error);
    put('importMsg',text);
  }
  async function ingest(content) {
    const mark = revision;
    let next;
    try { next = trParseReport(content); }
    catch (err) {
      importMsg(err.message + (devs.length || excluded.length ? ' 原报表未更改。' : ''),true);
      return;
    }
    if ((devs.length || excluded.length) && !await confirm('替换本页报表？', '现有的设备排名、合并、排除和备注将被清除，原文件不受影响。', '替换本页数据')) {
      if (alive && revision === mark) importMsg('已取消替换，原报表仍在。');
      return;
    }
    if (!alive || mark !== revision) return;
    devs = next;
    excluded = [];
    undo = [];
    csvFilters();
    rankUI();
    importMsg('已读取 ' + devs.length + ' 条设备明细，身份字段已舍弃。');
  }
  action('choose', () => nodes.file.click());
  nodes.file.addEventListener('change', async () => {
    const file = nodes.file.files?.[0];
    nodes.file.value = '';
    if (!file || !alive || pending || root.closest('[hidden]') || document.hidden ||
        screens.some(el => el.dataset.trScreen === 'report' && el.hidden)) return;
    if (!/\.(csv|txt)$/i.test(file.name) || file.size > trCsvMax) {
      importMsg('只接受 2 MiB 以内的 .csv 或 .txt 文本。', true);
      return;
    }
    const mark = revision;
    pending = true;
    reading = 'csv';
    importMsg('正在读取本地文件…');
    try {
      const content = await file.text();
      if (alive && revision === mark) await ingest(content);
    } catch { if (alive && revision === mark) importMsg('文件读取失败，请选择 UTF-8 文本或尝试粘贴。', true); }
    finally { if (revision === mark) { pending = false; reading = ''; } }
  });
  action('pasteToggle', () => {
    showPaster(nodes.paster.hidden);
    if (!nodes.paster.hidden) nodes.paste.focus();
  });
  action('discardPaste', async () => {
    if (nodes.paste.value && await confirm('清空粘贴的文字？', '此操作只清空输入框，已分析的报表不变。', '清空输入')) {
      nodes.paste.value = '';
      importMsg('输入已清空。');
    } else if (!nodes.paste.value) importMsg('输入框已经是空的。');
  });
  action('parse', async () => {
    const mark = revision;
    const value = nodes.paste.value;
    if (value.trim() && !await confirm('分析并清空粘贴内容？', '无论格式是否正确，分析后都会清空输入框。仅在本地处理，不保留设备身份。', '分析并清空')) return;
    await ingest(value);
    if (alive && mark === revision && nodes.paste.value === value) nodes.paste.value = '';
  });
  function remember(type) {
    undo.push({type, devs, excluded});
    if (undo.length > 20) undo.shift();
  }
  action('csvExclude', async () => {
    if (!selected.size || !await confirm('从本页排行排除已选设备？', '从两个口径中排除 ' + selected.size +
      ' 组，可以恢复。原报表不会修改。' + (undo.length >= 20 ? '将移除最早一步撤销记录。' : ''), '排除')) return;
    remember('排除');
    excluded = excluded.concat(devs.filter(d => selected.has(d.id)));
    devs = devs.filter(d => !selected.has(d.id));
    selected.clear();
    rankUI();
    importMsg('已从本页排行排除。');
  });
  action('csvRestore', async () => {
    if (!excluded.length || !await confirm('恢复全部已排除的设备？', '重新计入 ' + excluded.length +
      ' 组设备，现有分组不变。' + (undo.length >= 20 ? '将移除最早一步撤销记录。' : ''), '恢复')) return;
    remember('恢复');
    devs = devs.concat(excluded).sort((a,b) => a.id - b.id);
    excluded = [];
    selected.clear();
    rankUI();
    importMsg('已恢复所有被排除的设备。');
  });
  action('merge', async () => {
    if (selected.size < 2) return;
    const limit = undo.length >= 20 ? ' 将移除最早的一步撤销记录。' : '';
    if (!await confirm('合并本页已选的设备？', '将 ' + selected.size + ' 行按同一设备合计。新组备注为空，最多可撤销 20 步。' + limit, '合并')) return;
    const next = trCombine(devs,selected);
    remember('合并');
    devs = next;
    selected.clear();
    rankUI();
    importMsg('已合并，仅影响本页排行。');
  });
  action('undo', async () => {
    if (!undo.length) return;
    const last = undo[undo.length - 1];
    if (!await confirm('撤销上次' + last.type + '？', last.type === '合并' ? '只还原上一步合并前的设备及其备注。合并组新填写的备注将丢失。' :
      '仅撤销上一步' + last.type + '，不修改原报表。', '撤销' + last.type)) return;
    undo.pop();
    devs = last.devs;
    excluded = last.excluded;
    selected.clear();
    rankUI();
    importMsg('已撤销一次' + last.type + '。');
  });
  action('clearRank', async () => {
    if (!await confirm('从本页移除报表？', '清空设备明细、备注、合并和排除记录，不可撤销。不会改变原文件。', '移除报表')) return;
    devs = [];
    excluded = [];
    undo = [];
    csvFilters();
    rankUI();
    importMsg('报表已移除。');
  });
  action('exportRank', () => download('traffic-anonymous.csv', '包含所有分页中过滤后的 ' + csvRows.length + ' 组，按周期用量重新编号。含合并行数、周期与导出当日的字节数，不含备注、原始行号、名称、IP 或 MAC。', trAnonymousCsv(csvRows)));
  action('copyRank', () => {
    const mark = revision;
    return copyAnonymous(nodes.rankText,kit,trAnonymousCsv(csvRows),
      '复制全部分页中符合筛选的 ' + csvRows.length + ' 组，按周期用量重新编号，包含周期和导出当日的读数。',
      () => alive && mark === revision && activeView === 'report' && !document.hidden && !root.closest('[hidden]'));
  });
  function update(model) {
    if (!alive) return;
    latest = trPoint(model);
    extras?.update();
    autoSample();
    const offline = model?.status !== 'ok';
    put('readState', offline ? '未收到已登录的后台读数' : latest.time == null ? '暂时没有采样时间' : '本页读取 ' + trTime(latest.time) + ' · 整机');
    put('month', trFormat(latest.monthly));
    put('origin', latest.origin);
    put('daily', trFormat(latest.daily));
    put('cycle', trFormat(latest.cycle));
    put('cycleId', latest.cycleId);
    put('monthRx', trFormat(latest.monthlyRx));
    put('monthTx', trFormat(latest.monthlyTx));
    put('rx', trFormat(latest.rx,true));
    put('tx', trFormat(latest.tx,true));
    put('clients', latest.clients == null ? 'Wi-Fi 台数未知' : 'Wi-Fi ' + latest.clients + ' 台');
    const chart = trSeries(offline ? [] : model.history);
    nodes.area.setAttribute('d',chart.rx.fill);
    nodes.curveRx.setAttribute('d',chart.rx.stroke);
    nodes.curveTx.setAttribute('d',chart.tx.stroke);
    nodes.waiting.hidden = chart.ready;
    put('peak', chart.ready ? '区间峰值 ' + trFormat(chart.top, true) : '');
    put('firstTime', chart.ready && chart.start != null ? trTime(chart.start) : '');
    put('lastTime', chart.ready && chart.end != null ? trTime(chart.end) : '');
    put('count', chart.ready ? '最近 ' + chart.count + ' 点' : '');
    repaintBudget();
    captureUI();
    intervalUI();
  }
  view('overview');
  pointsUI();
  update(null);
  return {
    update, conceal,
    logout() {
      if (!alive) return;
      extras?.logout();
      limits?.conceal();
      if (auto) stopAuto('宿主会话已失效，已停止本页自动归档。');
      showPaster(false);
      clearAnonymous(nodes.rankText);
      update(null);
    },
    mode() { extras?.conceal(); limits?.conceal(); },
    focusBudget() {
      view('overview');
      nodes.budget.scrollIntoView({block:'center',behavior:'auto'});
      nodes.budget.focus({preventScroll:true});
    },
    focusLogs() {
      view('scope');
      nodes.localLogs.scrollIntoView({block:'center',behavior:'auto'});
      nodes.localLogs.focus({preventScroll:true});
    },
    reset() {
      if (auto) stopAuto('恢复默认设置后已停止自动归档。'); else autoMessage = '';
      nodes.autoMode.value = 'period';
      nodes.dayClock.value = nodes.monthClock.value = '23:55';
      nodes.monthDate.value = '31';
      nodes.autoField.value = 'monthly';
      nodes.autoInterval.value = '5';
      resetHistoryFilter();
      paintPoints();
      nodes.budget.value = String(kit.prefs().budget || 0);
      csvFilters();
      rankUI();
      extras?.reset();
      limits?.reset();
      repaintBudget();
      archiveUI();
    },
    destroy() {
      revision++;
      alive = false;
      auto = null;
      extras?.destroy();
      limits?.destroy();
      points = [];
      archived = [];
      devs = [];
      excluded = [];
      csvRows = [];
      undo = [];
      selected.clear();
      nodes.paste.value = '';
      nodes.file.value = '';
      nodes.jsonFile.value = '';
      clearAnonymous(nodes.rankText);
      nodes.rankRows.replaceChildren();
      root.replaceChildren();
    }
  };
}
