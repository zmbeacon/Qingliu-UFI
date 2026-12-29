/* 澄流 · 整机与旧报表。只消费宿主采样和用户自选文件。 */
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

export function trDiff(a, b, field) {
  if (!trField.includes(field) || !a || !b || !trValid(a.time) || !trValid(b.time)) return { reason: '请先记录两次整机读数。' };
  if (b.time <= a.time) return { reason: '结束时间需晚于起点。' };
  if (!trValid(a[field]) || !trValid(b[field])) return { reason: '至少一个端点缺少' + trNames[field] + '读数。' };
  const fromDay = trStamp(a.time).slice(0, 10);
  const toDay = trStamp(b.time).slice(0, 10);
  if (field === 'daily' && fromDay !== toDay) return { reason: '已跨自然日，无法按今日读数相减。' };
  if (field === 'monthly') {
    if (a.origin !== b.origin) return { reason: '两次月总量的来源不同。' };
    if (fromDay.slice(0, 7) !== toDay.slice(0, 7)) return { reason: '已跨月，无法按月读数相减。' };
    if (a.origin === '月上下行之和' && (b.monthlyRx < a.monthlyRx || b.monthlyTx < a.monthlyTx)) {
      return { reason: '分项计数器回落，可能已重置或切换网络。' };
    }
  }
  if (field === 'cycle' && (!a.cycleId || a.cycleId !== b.cycleId)) return { reason: '缺少一致的账期起止日期。' };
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
  if (header < 0) throw new Error('未找到设备明细的九列表头，请使用原始的九列 CSV 报表。');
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

export function trRecordCsv(points, archived) {
  const rows = ['类别,开始时间,结束时间,本月(B),今日(B),账期(B),月数据来源,区间口径,区间(B)'];
  for (const p of points) {
    rows.push(['快照',trStamp(p.time),'',trNum(p.monthly),trNum(p.daily),trNum(p.cycle),
      p.origin === '月总量' ? '月总量' : p.origin === '月上下行之和' ? '月上下行之和' : '未提供','',''].join(','));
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
    <button type="button" data-tr-view="history">快照与归档</button>
    <button type="button" data-tr-view="report">旧表排行</button>
    <button type="button" data-tr-view="scope">支持范围</button>
  </div>
  <div class="only-pro">
    <div class="classic tr-classic">
      <button type="button" data-tr-view="overview">流量总览 / 监控设置</button>
      <button type="button" data-tr-view="report">设备明细 / 合并 / 排行</button>
      <button type="button" data-tr-view="history">历史记录 / 区间归档</button>
      <button type="button" data-tr-view="scope">统计口径与限制</button>
    </div>
  </div>
  <div class="stack" data-tr-screen="overview">
    <div class="tr-heading between">
      <span class="muted" data-tr="readState"></span>
      <button type="button" data-tr="capture">记录一次用量</button>
    </div>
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
    <div class="hint">用量来自当前后台，可能与运营商账单不同。总量优先使用后台月总量，缺失时才用月下载与月上传之和。缺项显示“—”，不按零计算。</div>
  </div>
  <div class="stack" data-tr-screen="history" hidden>
    <div class="panel tr-box">
      <div class="between">
        <div class="title">快照与归档</div>
        <div class="row">
          <button type="button" data-tr="captureHistory" class="primary">保存快照</button>
          <button type="button" data-tr="exportRecords">导出记录 CSV</button>
        </div>
      </div>
      <p class="muted">本页可记录快照与区间各 120 条。想下次继续，关页前请备份 JSON。CSV 仅供查阅。</p>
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
        <p class="muted">显示所选口径最近结束的 5 个区间。横条只比较各段用量，区间可能重叠，不作相加。筛选不影响备份和导出范围。</p>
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
        <textarea data-tr="paste" aria-label="粘贴旧版流量 CSV" maxlength="2097153" spellcheck="false" autocomplete="off" placeholder="只粘贴九列设备明细 CSV，优先使用脱敏副本"></textarea>
        <div class="row"><button type="button" data-tr="parse" class="primary">分析并清空输入</button><button type="button" data-tr="discardPaste">清空输入</button></div>
      </div>
      <p class="tr-small" data-tr="importMsg" role="status"></p>
    </div>
    <div class="panel tr-box" data-tr="ranking" hidden>
      <div class="between">
        <span class="title">设备明细与排行</span>
        <select aria-label="报表统计范围" data-tr="scope"><option value="period">报表周期</option><option value="day">导出当日</option></select>
      </div>
      <div class="tr-summary between"><div><div class="tr-small" data-tr="rankCount"></div><strong data-tr="rankTotal"></strong></div><div class="tr-small" data-tr="rankTop"></div></div>
      <p class="muted">排名按设备上下行之和计算，不含路由器自身和未归属量。勾选多行可把同一台终端合并。撤销只针对合并，最多 20 步。备注和合并只留在本页，重开即清除。</p>
      <div class="row">
        <button type="button" data-tr="merge">合并已选</button>
        <button type="button" data-tr="uncheck" class="plain" hidden>取消勾选</button>
        <button type="button" data-tr="undo">撤销合并</button>
        <button type="button" data-tr="exportRank">匿名导出 CSV</button>
        <button type="button" data-tr="clearRank" class="plain danger">移除报表</button>
      </div>
      <div class="between tr-pages" data-tr="pages" hidden>
        <span class="tr-small" data-tr="pageStatus" role="status"></span>
        <div class="row"><button type="button" data-tr="previous">上一页</button><button type="button" data-tr="next">下一页</button></div>
      </div>
      <div data-tr="rankRows" class="tr-rankRows"></div>
    </div>
    <div data-tr="rankHint" class="hint">暂不支持逐台实时计量。已有旧表可在此查看排行、做备注和合并。没有旧表时，使用“快照与归档”记录整机用量。</div>
  </div>
  <div class="panel tr-help" data-tr-screen="scope" hidden>
    <h3 class="title">免 Root 功能范围</h3>
    <dl>
      <dt>整机监控、概览与刷新</dt><dd>随宿主提供的网速、台数和累计量显示。采样间隔在插件设置中调整。未登录、字段缺失或宿主暂停刷新时，无法保证数据新鲜。</dd>
      <dt>设备列表、备注、合并、排行与趋势</dt><dd>已有报表可按设备排行。用两次整机快照可比较区间用量。无法根据 Wi-Fi 台数推断各台的实时用量、在线状态、信号或具体身份。</dd>
      <dt>历史归档、清除流量与数据文件</dt><dd>支持手动快照、归档、口径筛选、整机 JSON 备份与恢复。CSV 仅供查阅。不改旧服务与设备计数，不做日月后台归档、回填或区间扣除。</dd>
      <dt>预算与限速</dt><dd>预算只在本页提醒，不会限制网络。可在支持限速的终端应用内另行设置。</dd>
      <dt>本地记录</dt><dd>刷新或关闭本页会丢失未导出的记录。下次继续比较前，先恢复整机 JSON 并核对设备与统计起点。</dd>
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
  let points = [], archived = [], devs = [], undo = [];
  let page = 0;
  const selected = new Set();
  const nodes = Object.fromEntries([...root.querySelectorAll('[data-tr]')].map(el => [el.dataset.tr,el]));
  const put = (key, value) => {
    const text = String(value);
    if (nodes[key].textContent !== text) nodes[key].textContent = text;
  };
  const viewButtons = [...root.querySelectorAll('[data-tr-view]')];
  const screens = [...root.querySelectorAll('[data-tr-screen]')];
  function showPaster(open) {
    nodes.paster.hidden = !open;
    nodes.draftHint.hidden = open || !nodes.paste.value;
    nodes.pasteToggle.setAttribute('aria-expanded', String(open));
    put('pasteToggle', open ? '收起输入框' : nodes.paste.value ? '展开草稿' : '粘贴 CSV');
  }
  function conceal() {
    revision++;
    pending = false;
    if (reading === 'csv') importMsg('已取消未完成的文件读取。如需分析，请重新选择文件。');
    if (reading === 'json') jsonMsg('已取消未完成的恢复，本页记录未变。');
    reading = '';
    showPaster(false);
  }
  function view(name) {
    if (name !== activeView) conceal();
    activeView = name;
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
    const limit = trRead(kit.prefs().budget) || 0;
    const ratio = limit && amount != null ? amount / (limit * trGiB) : null;
    const budget = limit + ' GiB';
    let percent, detail;
    if (!limit) { percent = '未设置'; detail = '按月设个提醒，随时看余量。'; }
    else if (amount == null) { percent = '—'; detail = '预算 ' + budget + ' · 等待月用量'; }
    else {
      percent = ratio > 9.99 ? '>999%' : (ratio < 1 ? Math.floor(ratio * 100) : Math.round(ratio * 100)) + '%';
      detail = '预算 ' + budget + ' · ' + (ratio === 1 ? '已达预算' : ratio > 1 ?
        '超出 ' + trFormat(amount - limit * trGiB) :
        (ratio >= 0.8 ? '已用八成以上，剩余 ' : '剩余 ') + trFormat(limit * trGiB - amount));
    }
    put('percent', percent);
    put('budgetState', detail);
    nodes.ring.setAttribute('stroke-dasharray', Math.min(100, (ratio || 0) * 100) + ' 100');
    nodes.ring.classList.toggle('tr-warn', ratio != null && ratio >= 0.8);
    nodes.budgetState.classList.toggle('tr-warn', ratio != null && ratio >= 0.8);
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
    put('difference', result.reason || trFormat(result.bytes));
    put('archive', duplicate ? '已归档' : archived.length >= trPointLimit ? '归档已满' : '归档区间');
    nodes.archive.disabled = !!result.reason || duplicate || archived.length >= trPointLimit;
  }
  function paintArchives() {
    if (!archived.length) nodes.archiveFilter.value = 'all';
    const filter = nodes.archiveFilter.value || 'all';
    const visible = trVisibleArchives(archived,filter);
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
    put('archivesTitle', '已归档 · ' + archived.length);
    trTable(nodes.archives, ['起点', '终点', '口径', '用量'],
      visible.map(r => [trStamp(r.from), trStamp(r.to), trNames[r.field], trFormat(r.bytes)]),
      archived.length ? '这个口径没有区间，请切回“全部口径”。' : '选好两次快照，就能保存它们的用量差值。');
  }
  nodes.archiveFilter.addEventListener('change',paintArchives);
  function archiveUI() {
    paintArchives();
    nodes.clearArchives.disabled = !archived.length;
    nodes.exportRecords.disabled = !points.length && !archived.length;
    nodes.exportJson.disabled = nodes.exportRecords.disabled;
    intervalUI();
  }
  function pointsUI() {
    put('pointsTitle', '整机快照 · ' + points.length);
    trTable(nodes.points, ['记录时间', '本月', '今日', '账期'],
      [...points].reverse().map(p => [trStamp(p.time), trFormat(p.monthly), trFormat(p.daily), trFormat(p.cycle)]),
      '尚无记录。保存两次不同时间的用量，就能计算区间。');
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
    if (points.length > 1 && getInterval().reason) {
      const a = points[points.length - 2], b = points[points.length - 1];
      const alternative = trField.find(field => !trDiff(a,b,field).reason);
      if (alternative) nodes.field.value = alternative;
    }
    archiveUI();
    captureUI();
  }
  function captureUI() {
    const possible = latest.time != null && trField.some(k => latest[k] != null);
    const same = points.length && latest.time <= points[points.length - 1].time;
    const full = points.length >= trPointLimit;
    const msg = full ? '快照已满，请先导出再清空。' : !possible ? '等待整机累计读数。缺少今日、本月和账期用量，暂时无法记录。' :
      same ? '已记录这次采样，等待新的时间点。' :
      '将记录 ' + trTime(latest.time) + ' 的累计读数。';
    nodes.capture.disabled = nodes.captureHistory.disabled = !!(full || !possible || same);
    nodes.capture.title = msg;
    put('counterState', msg);
    put('capture', full ? '快照已满' : !possible ? '等待累计读数' : same ? '本次已记录' : '记录一次用量');
  }
  function capture() {
    if (nodes.capture.disabled) return;
    points.push({ ...latest });
    pointsUI();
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
    if (nodes.archiveFilter.value !== r.field) nodes.archiveFilter.value = 'all';
    archiveUI();
    kit.toast('已在本页归档区间，不影响原计数。', 'ok');
  });
  action('clearPoints', async () => {
    if (!await confirm('清空本页快照？', '删除本页 ' + points.length + ' 条快照，不可撤销。已归档的区间仍保留。', '清空快照')) return;
    points = [];
    pointsUI();
  });
  action('clearArchives', async () => {
    if (!await confirm('清空本页全部归档？', '删除本页 ' + archived.length + ' 个区间，含筛选隐藏的区间，不可撤销。整机快照仍保留。', '清空归档')) return;
    archived = [];
    archiveUI();
  });
  action('exportRecords', () => download('traffic-snapshots.csv', '包含本地采样时间、整机累计字节和各归档区间。', trRecordCsv(points,archived)));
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
        '档案无设备标识。请确认来源与卡号一致。预算和旧表分析不会更改。', '确认恢复');
      if (!alive || mark !== revision) return;
      if (!approved) { jsonMsg('已取消恢复，本页记录未变。'); return; }
      points = data.points;
      archived = data.archived;
      nodes.archiveFilter.value = 'all';
      pointsUI();
      jsonMsg('已恢复至本页，未写入设备。刷新或关闭页面会清除记录。');
    } catch { if (alive && mark === revision) jsonMsg('档案读取失败，请核对文件并重试。',true); }
    finally { if (mark === revision) { pending = false; reading = ''; } }
  });

  function selectionUI() {
    put('merge', selected.size ? '合并已选 (' + selected.size + ')' : '合并已选');
    nodes.merge.disabled = selected.size < 2;
    nodes.uncheck.hidden = !selected.size;
    nodes.undo.disabled = !undo.length;
  }
  function rankUI(nextPage = 0) {
    nodes.ranking.hidden = !devs.length;
    nodes.rankHint.hidden = !!devs.length;
    const day = nodes.scope.value === 'day';
    const { records, total } = trRank(devs,day);
    put('rankCount', (day ? '导出当日' : '报表周期') + ' · ' + records.length + ' 组设备合计');
    put('rankTotal', trFormat(total));
    put('rankTop', total ? '首位占比 ' + (records[0].total * 100 / total).toFixed(1) + '%' : '无流量');
    const pageCount = Math.ceil(records.length / trPageSize);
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
      rank.textContent = '第 ' + (start + idx + 1) + ' 名';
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
    nodes.rankRows.scrollTop = 0;
    selectionUI();
  }
  nodes.scope.addEventListener('change',() => rankUI());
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
      importMsg(err.message + (devs.length ? ' 原报表未更改。' : ''),true);
      return;
    }
    if (devs.length && !await confirm('替换本页报表？', '现有的设备排名、合并和备注将被清除，原文件不受影响。', '替换本页数据')) {
      if (alive && revision === mark) importMsg('已取消替换，原报表仍在。');
      return;
    }
    if (!alive || mark !== revision) return;
    devs = next;
    undo = [];
    selected.clear();
    nodes.scope.value = 'period';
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
  action('merge', async () => {
    if (selected.size < 2) return;
    const limit = undo.length >= 20 ? ' 将移除最早的一步撤销记录。' : '';
    if (!await confirm('合并本页已选的设备？', '将 ' + selected.size + ' 行按同一设备合计。新组备注为空，最多可撤销 20 步。' + limit, '合并')) return;
    const next = trCombine(devs,selected);
    undo.push(devs);
    if (undo.length > 20) undo.shift();
    devs = next;
    selected.clear();
    rankUI();
    importMsg('已合并，仅影响本页排行。');
  });
  action('undo', async () => {
    if (!undo.length || !await confirm('撤销上次合并？', '还原合并前的设备及其备注。合并组新填写的备注将丢失。', '撤销合并')) return;
    devs = undo.pop();
    selected.clear();
    rankUI();
    importMsg('已撤销一次合并。');
  });
  action('clearRank', async () => {
    if (!await confirm('从本页移除报表？', '清空设备明细、备注和合并记录，不可撤销。不会改变原文件。', '移除报表')) return;
    devs = [];
    undo = [];
    selected.clear();
    rankUI();
    importMsg('报表已移除。');
  });
  action('exportRank', () => download('traffic-anonymous.csv', '包含合并行数、周期与导出当日的字节数。重新编号，不含备注、原始行号、名称、IP 或 MAC。', trAnonymousCsv(devs)));
  function update(model) {
    if (!alive) return;
    latest = trPoint(model);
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
  }
  view('overview');
  pointsUI();
  update(null);
  return {
    update, conceal,
    reset() { nodes.budget.value = String(kit.prefs().budget || 0); repaintBudget(); },
    destroy() {
      revision++;
      alive = false;
      points = [];
      archived = [];
      devs = [];
      undo = [];
      selected.clear();
      nodes.paste.value = '';
      nodes.file.value = '';
      nodes.jsonFile.value = '';
      nodes.rankRows.replaceChildren();
      root.replaceChildren();
    }
  };
}
